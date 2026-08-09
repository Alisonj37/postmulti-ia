import { describe, it, expect } from "vitest";
import {
  LENGTH_TARGETS,
  buildOutlinePrompt,
  buildSectionPrompt,
  cleanSectionHtml,
  countWords,
  normalizeLength,
  parseOutline,
  parseSections,
  planSectionBudget,
} from "../../cf-shared/longForm";
import {
  MIN_SOURCE_CHARS,
  buildSourceCredit,
  buildSourceMaterial,
  citationNode,
  oembedUrl,
  parseOembed,
  parseYoutubeUrl,
  thumbnailUrl,
  watchUrl,
} from "../../cf-shared/youtubeSource";

const BRIEF = { mode: "article" as const, topic: "Como funciona a DeepMind", keyword: "deepmind" };

describe("normalizeLength", () => {
  it("aceita os quatro tamanhos e cai no padrão para o resto", () => {
    expect(normalizeLength("completo")).toBe("completo");
    expect(normalizeLength("LONGO")).toBe("longo");
    expect(normalizeLength("gigante")).toBe("padrao");
    expect(normalizeLength(undefined)).toBe("padrao");
  });
});

describe("planSectionBudget", () => {
  it("3.000 palavras viram seções que cabem numa chamada", () => {
    // O corte no meio da frase acontece quando uma seção passa de ~700
    // palavras — é isso que este teto impede.
    const b = planSectionBudget(LENGTH_TARGETS.completo);
    expect(b.wordsEach).toBeLessThanOrEqual(700);
    expect(b.count * b.wordsEach).toBeGreaterThanOrEqual(2500);
  });

  it("não estilhaça o artigo em dezenas de pedacinhos", () => {
    expect(planSectionBudget(10000).count).toBeLessThanOrEqual(10);
  });

  it("artigo curto ainda tem seções com substância", () => {
    expect(planSectionBudget(600).wordsEach).toBeGreaterThanOrEqual(250);
  });
});

const PAUTA = `TITULO: Como funciona a DeepMind
META_TITLE: Como funciona a DeepMind
META_DESCRIPTION: O que a DeepMind faz e como ela se organiza dentro do Google.
PALAVRA_CHAVE: como funciona a deepmind
SLUG: como-funciona-deepmind
TAGS: deepmind, google, ia
RESPOSTA_RAPIDA: A DeepMind é o laboratório de IA do Google, fundado em 2010 e adquirido em 2014.
PONTOS_CHAVE:
- A DeepMind foi fundada em 2010 e comprada pelo Google em 2014.
- O laboratório opera com orçamento próprio dentro da Alphabet.
IMAGEM_PROMPT: editorial photo of a research lab
IMAGEM_ALT: Laboratório de pesquisa
SECOES:
1. TITULO: O que é a DeepMind? | ANGULO: definição, fundação e posição dentro do Google
2. TITULO: Como a DeepMind se organiza? | ANGULO: times, orçamento e autonomia
3. TITULO: Quais projetos importam hoje? | ANGULO: os produtos e pesquisas em andamento
4. TITULO: Vale acompanhar a DeepMind? | ANGULO: para quem o assunto é útil na prática
FAQ:
P: A DeepMind é do Google?
R: Sim, desde 2014.
P: Onde fica a sede?
R: Em Londres.`;

describe("parseOutline", () => {
  const plan = parseOutline(PAUTA, 400);

  it("lê a pauta inteira, não só o título", () => {
    expect(plan.title).toBe("Como funciona a DeepMind");
    expect(plan.focusKeyword).toBe("como funciona a deepmind");
    expect(plan.tags).toContain("deepmind");
    expect(plan.keyTakeaways).toHaveLength(2);
    expect(plan.faq).toHaveLength(2);
  });

  it("cada seção sai com título e ângulo separados", () => {
    expect(plan.sections).toHaveLength(4);
    expect(plan.sections[0].heading).toBe("O que é a DeepMind?");
    expect(plan.sections[0].angle).toContain("fundação");
    expect(plan.sections[0].targetWords).toBe(400);
  });

  it("pauta sem seções é erro, não artigo de uma linha", () => {
    // Sem seções não há o que escrever por partes; seguir em frente produziria
    // um artigo vazio publicado como se estivesse pronto.
    expect(() => parseOutline("TITULO: Só o título", 400)).toThrow(/sem seções/i);
  });

  it("resposta vazia é erro explícito", () => {
    expect(() => parseOutline("", 400)).toThrow(/não devolveu/i);
  });
});

describe("parseSections", () => {
  it("tolera numeração com ponto ou parêntese e falta de ângulo", () => {
    const s = parseSections("SECOES:\n1) TITULO: Primeira\n2. TITULO: Segunda | ANGULO: algo\n", 300);
    expect(s.map((x) => x.heading)).toEqual(["Primeira", "Segunda"]);
    expect(s[0].angle).toBe("");
  });

  it("linha fora do formato é ignorada em vez de virar seção lixo", () => {
    const s = parseSections("SECOES:\numa linha solta\n1. TITULO: Boa\n", 300);
    expect(s).toHaveLength(1);
  });
});

describe("buildOutlinePrompt", () => {
  it("diz o alvo de palavras e de seções", () => {
    const p = buildOutlinePrompt(BRIEF, 3000, 7);
    expect(p).toContain("3000 palavras");
    expect(p).toContain("7 seções");
  });

  it("proíbe seção genérica de conclusão", () => {
    expect(buildOutlinePrompt(BRIEF, 2500, 6)).toMatch(/Conclusão/);
  });
});

describe("buildSectionPrompt", () => {
  const plan = parseOutline(PAUTA, 400);

  it("mostra a pauta inteira e marca qual seção é a da vez", () => {
    // Sem isso o modelo reintroduz o mesmo conceito em três seções.
    const p = buildSectionPrompt(BRIEF, plan, 1);
    expect(p).toContain("← ESTA");
    expect(p).toContain("Como a DeepMind se organiza?");
    expect(p).toContain("Quais projetos importam hoje?");
  });

  it("leva o ângulo e o tamanho da seção", () => {
    const p = buildSectionPrompt(BRIEF, plan, 0);
    expect(p).toContain("fundação");
    expect(p).toContain("400 palavras");
  });

  it("manda não repetir e não escrever introdução geral de novo", () => {
    expect(buildSectionPrompt(BRIEF, plan, 2)).toMatch(/não repita/i);
  });

  it("review por pesquisa continua proibido de fingir teste", () => {
    const p = buildSectionPrompt({ ...BRIEF, mode: "review", experience: "research" }, plan, 0);
    expect(p).toContain("eu testei");
  });
});

describe("cleanSectionHtml", () => {
  it("tira a cerca de bloco de código que sairia visível no artigo", () => {
    expect(cleanSectionHtml("```html\n<h2>Título</h2>\n```")).toBe("<h2>Título</h2>");
  });

  it("tira o anúncio antes da primeira tag", () => {
    expect(cleanSectionHtml("Aqui está a seção:\n<h2>T</h2><p>x</p>")).toBe("<h2>T</h2><p>x</p>");
  });

  it("não corta um artigo que começa com texto longo antes de uma tag tardia", () => {
    const longo = `${"palavra ".repeat(60)}<p>fim</p>`;
    expect(cleanSectionHtml(longo).startsWith("palavra")).toBe(true);
  });
});

describe("countWords", () => {
  it("conta o texto, não as tags", () => {
    expect(countWords("<p>uma <strong>duas</strong> três</p>")).toBe(3);
  });
});

// ─────────────────────────────────────────── YouTube

describe("parseYoutubeUrl", () => {
  it("aceita as formas de link que as pessoas colam", () => {
    expect(parseYoutubeUrl("https://www.youtube.com/watch?v=abc12345678")).toBe("abc12345678");
    expect(parseYoutubeUrl("https://youtu.be/abc12345678")).toBe("abc12345678");
  });

  it("link que não é do YouTube devolve null", () => {
    expect(parseYoutubeUrl("https://vimeo.com/123")).toBeNull();
  });
});

describe("parseOembed", () => {
  it("usa o que veio e completa a capa quando falta", () => {
    const s = parseOembed("abc12345678", { title: "Vídeo X", author_name: "Canal Y" });
    expect(s.title).toBe("Vídeo X");
    expect(s.channel).toBe("Canal Y");
    expect(s.url).toBe(watchUrl("abc12345678"));
    expect(s.thumbnailUrl).toBe(thumbnailUrl("abc12345678"));
  });

  it("sem oembed, ainda dá para creditar o vídeo", () => {
    const s = parseOembed("abc12345678", null);
    expect(s.url).toContain("abc12345678");
    expect(s.title).toBeUndefined();
  });

  it("a URL do oembed aponta para o watch, não para o encurtado", () => {
    expect(oembedUrl("abc12345678")).toContain(encodeURIComponent("watch?v=abc12345678"));
  });
});

describe("buildSourceMaterial", () => {
  const source = parseOembed("abc12345678", { title: "Vídeo X", author_name: "Canal Y" });

  it("só título e canal NÃO é material suficiente", () => {
    // Escrever assim seria inventar um artigo sobre um vídeo que ninguém leu.
    const r = buildSourceMaterial(source);
    expect(r.enough).toBe(false);
    expect(r.chars).toBe(0);
  });

  it("com descrição de verdade, libera", () => {
    const r = buildSourceMaterial({ ...source, description: "d".repeat(MIN_SOURCE_CHARS) });
    expect(r.enough).toBe(true);
    expect(r.material).toContain("FONTE PRIMÁRIA");
  });

  it("transcrição colada pela pessoa também conta", () => {
    expect(buildSourceMaterial(source, "t".repeat(MIN_SOURCE_CHARS)).enough).toBe(true);
  });

  it("manda atribuir ao canal, não a 'especialistas'", () => {
    const r = buildSourceMaterial({ ...source, description: "d".repeat(500) });
    expect(r.material).toContain("atribua ao canal Canal Y");
  });
});

describe("buildSourceCredit", () => {
  const source = parseOembed("abc12345678", { title: "Vídeo X", author_name: "Canal Y" });

  it("credita o vídeo e o canal, com link para o original", () => {
    const html = buildSourceCredit(source);
    expect(html).toContain("<h2>Fonte</h2>");
    expect(html).toContain("Vídeo X");
    expect(html).toContain("canal Canal Y");
    expect(html).toContain(watchUrl("abc12345678"));
  });

  it("sem título, ainda credita — nunca fica sem fonte", () => {
    expect(buildSourceCredit(parseOembed("abc12345678", null))).toContain("vídeo no YouTube");
  });

  it("escapa o título — vídeo com aspas não quebra o HTML", () => {
    const html = buildSourceCredit(parseOembed("abc12345678", { title: 'O "melhor" vídeo' }));
    expect(html).toContain("&quot;melhor&quot;");
  });
});

describe("citationNode", () => {
  it("declara o vídeo como obra de origem", () => {
    const n = citationNode(parseOembed("abc12345678", { title: "V", author_name: "C" }));
    expect(n["@type"]).toBe("VideoObject");
    expect(n.url).toContain("abc12345678");
  });
});
