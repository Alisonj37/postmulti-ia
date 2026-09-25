import { describe, it, expect } from "vitest";
import {
  META_DESCRIPTION_MAX,
  META_TITLE_MAX,
  assembleArticleHtml,
  buildContentPrompt,
  buildFaqJsonLd,
  findFirsthandClaims,
  parseGeneratedContent,
  slugify,
  type GeneratedContent,
} from "../../cf-shared/contentStudio";

describe("buildContentPrompt", () => {
  it("modo review pede as seções de review e proíbe teste pessoal por padrão", () => {
    const p = buildContentPrompt({ mode: "review", topic: "Fone XYZ" });
    expect(p).toContain("Fone XYZ");
    expect(p).toContain("Pontos fracos");
    expect(p).toContain("ANÁLISE BASEADA EM PESQUISA");
  });

  it("modo review com produto testado libera relato de uso", () => {
    const p = buildContentPrompt({ mode: "review", topic: "Fone XYZ", experience: "hands_on" });
    expect(p).not.toContain("ANÁLISE BASEADA EM PESQUISA");
    expect(p).toContain("testado pessoalmente");
  });

  it("modo artigo não carrega seções de produto", () => {
    const p = buildContentPrompt({ mode: "article", topic: "Como economizar energia em casa" });
    expect(p).not.toContain("Pontos fracos");
    expect(p).toContain("dúvida real");
  });

  it("sempre carrega as três otimizações e a proibição de inventar dado", () => {
    const p = buildContentPrompt({ mode: "article", topic: "x" });
    expect(p).toContain("SEO");
    expect(p).toContain("AEO");
    expect(p).toContain("GEO");
    expect(p).toContain("NUNCA invente");
  });

  it("passa só as especificações fornecidas, marcando quando não há nenhuma", () => {
    const comSpecs = buildContentPrompt({
      mode: "review",
      topic: "Fone",
      product: { name: "Fone XYZ", specs: { Bateria: "30 h", Peso: "250 g" } },
    });
    expect(comSpecs).toContain("- Bateria: 30 h");

    const semSpecs = buildContentPrompt({ mode: "review", topic: "Fone", product: { name: "Fone XYZ" } });
    expect(semSpecs).toContain("nenhuma especificação verificada");
  });

  it("corta material de pesquisa gigante para o prompt não estourar", () => {
    const p = buildContentPrompt({ mode: "article", topic: "x", sourceMaterial: "a".repeat(20000) });
    expect(p.length).toBeLessThan(15000);
  });
});

describe("findFirsthandClaims", () => {
  it("pega as formas que o modelo realmente escreve", () => {
    expect(findFirsthandClaims("Eu testei o fone por duas semanas.")).toContain("testei/testamos");
    expect(findFirsthandClaims("Nos meus testes, a bateria durou menos.")).toContain("nos meus testes");
    expect(findFirsthandClaims("Comprovei que o som é limpo.")).toContain("comprovei");
    expect(findFirsthandClaims("Na minha experiência, incomoda.")).toContain("na minha experiência");
    expect(findFirsthandClaims("Depois de 10 dias de uso, soltou.")).toContain("depois de X dias de uso");
  });

  it("enxerga a frase mesmo dentro de HTML", () => {
    // O texto chega como artigo montado; sem tirar as tags, "<p>Eu testei"
    // passaria batido.
    expect(findFirsthandClaims("<p>Eu <strong>testei</strong> bastante.</p>").length).toBeGreaterThan(0);
  });

  it("não acusa análise escrita corretamente por pesquisa", () => {
    const ok = "Segundo as especificações, a bateria dura 30 h. Usuários relatam bom conforto.";
    expect(findFirsthandClaims(ok)).toEqual([]);
  });

  it("não acusa nada quando o produto foi mesmo testado", () => {
    expect(findFirsthandClaims("Eu testei por duas semanas.", "hands_on")).toEqual([]);
  });
});

const RESPOSTA = [
  "TITULO: Fone XYZ vale a pena em 2026?",
  "META_TITLE: Fone XYZ vale a pena? Análise completa",
  "META_DESCRIPTION: Ficha técnica, pontos fortes e limitações do Fone XYZ.",
  "SLUG: fone-xyz-vale-a-pena",
  "TAGS: fone, bluetooth, review, audio",
  "RESPOSTA_RAPIDA: O Fone XYZ entrega 30 horas de bateria e cancelamento de ruído.",
  "CORPO_HTML:",
  "<p>Introdução do artigo.</p>",
  "<h2>Visão geral</h2>",
  "<p>Detalhes.</p>",
  "FAQ:",
  "P: O fone tem cancelamento de ruído?",
  "R: Sim, segundo a ficha técnica.",
  "P: Quanto dura a bateria?",
  "R: A especificação indica 30 horas.",
].join("\n");

describe("parseGeneratedContent", () => {
  it("separa metadados, corpo HTML e FAQ", () => {
    const c = parseGeneratedContent(RESPOSTA);
    expect(c.title).toBe("Fone XYZ vale a pena em 2026?");
    expect(c.slug).toBe("fone-xyz-vale-a-pena");
    expect(c.tags).toEqual(["fone", "bluetooth", "review", "audio"]);
    expect(c.quickAnswer).toContain("30 horas");
    expect(c.bodyHtml).toContain("<h2>Visão geral</h2>");
    // O corpo para antes do FAQ — senão as perguntas apareceriam duas vezes.
    expect(c.bodyHtml).not.toContain("P:");
    expect(c.faq).toHaveLength(2);
    expect(c.faq[1].answer).toBe("A especificação indica 30 horas.");
  });

  it("respeita os limites de meta title e description", () => {
    const c = parseGeneratedContent(
      `TITULO: t\nMETA_TITLE: ${"a".repeat(120)}\nMETA_DESCRIPTION: ${"b".repeat(300)}\nCORPO_HTML:\n<p>x</p>`,
    );
    expect(c.metaTitle).toHaveLength(META_TITLE_MAX);
    expect(c.metaDescription).toHaveLength(META_DESCRIPTION_MAX);
  });

  it("sem SLUG, deriva do título", () => {
    const c = parseGeneratedContent("TITULO: Como economizar energia à noite\nCORPO_HTML:\n<p>x</p>");
    expect(c.slug).toBe("como-economizar-energia-a-noite");
  });

  it("erra claro quando o modelo saiu do formato", () => {
    expect(() => parseGeneratedContent("Claro! Aqui está o artigo que você pediu.")).toThrow(/título/i);
  });

  it("resposta vazia não vira artigo vazio", () => {
    expect(() => parseGeneratedContent("   ")).toThrow(/não devolveu nada/i);
  });
});

describe("slugify", () => {
  it("tira acento, pontuação e limita o tamanho", () => {
    expect(slugify("Promoção: fone à prova d'água!")).toBe("promocao-fone-a-prova-d-agua");
    expect(slugify("a".repeat(200)).length).toBeLessThanOrEqual(70);
  });
});

const CONTENT: GeneratedContent = {
  title: "Fone XYZ",
  metaTitle: "Fone XYZ",
  metaDescription: "d",
  slug: "fone-xyz",
  quickAnswer: "Resposta direta em uma frase.",
  bodyHtml: "<p>Corpo</p>",
  faq: [{ question: "Pergunta?", answer: "Resposta." }],
  tags: [],
  focusKeyword: "",
  keyTakeaways: [],
  imagePrompt: "",
  imageAlt: "",
};

describe("assembleArticleHtml", () => {
  it("monta resposta rápida, corpo, CTA e FAQ na ordem certa", () => {
    const html = assembleArticleHtml(CONTENT, { ctaUrl: "https://amzn/x?tag=a-20", ctaLabel: "Ver na Amazon" });
    expect(html.indexOf("Resposta rápida")).toBeLessThan(html.indexOf("Corpo"));
    expect(html.indexOf("Corpo")).toBeLessThan(html.indexOf("Ver na Amazon"));
    expect(html.indexOf("Ver na Amazon")).toBeLessThan(html.indexOf("Perguntas frequentes"));
  });

  it("o link pago sai com rel=sponsored nofollow", () => {
    // Link de afiliado sem esse rel é o erro que faz o Google rebaixar o site
    // inteiro, não só o artigo.
    const html = assembleArticleHtml(CONTENT, { ctaUrl: "https://amzn/x?tag=a-20" });
    expect(html).toContain('rel="sponsored nofollow noopener"');
  });

  it("não monta CTA quando o link não rastreia", () => {
    const html = assembleArticleHtml(CONTENT, { ctaUrl: "https://loja/x", ctaProblem: "sem tag" });
    expect(html).not.toContain("<a href");
  });

  it("inclui o JSON-LD de FAQ, e nenhum aggregateRating", () => {
    const html = assembleArticleHtml(CONTENT);
    expect(html).toContain('"@type":"FAQPage"');
    // aggregateRating sem avaliação real coletada é motivo de ação manual.
    expect(html).not.toContain("aggregateRating");
  });

  it("escapa HTML vindo do modelo nos campos de texto", () => {
    const perigoso = { ...CONTENT, faq: [{ question: "<script>alert(1)</script>", answer: "ok" }] };
    expect(assembleArticleHtml(perigoso)).not.toContain("<script>alert(1)</script>");
  });
});

// ── Estrutura do review: nota, prós/contras, público, dica e veredito.

const REVIEW_CONTENT: GeneratedContent = {
  ...CONTENT,
  review: {
    scores: [
      { label: "Qualidade", score: 8 },
      { label: "Custo-benefício", score: 7 },
    ],
    overall: 7.5,
    pros: ["Bateria de 30 h"],
    cons: ["Sem cancelamento de ruído"],
    forWhom: ["Quem viaja muito"],
    notForWhom: ["Quem grava podcast"],
    verdict: "Bom pelo preço.",
    expertTip: "Compre a capa junto.",
  },
};

describe("assembleArticleHtml — estrutura do review", () => {
  it("a nota vem ANTES do corpo e o resto DEPOIS, na ordem em que se decide a compra", () => {
    const html = assembleArticleHtml(REVIEW_CONTENT);
    expect(html.indexOf("7.5")).toBeLessThan(html.indexOf("Corpo"));
    expect(html.indexOf("Corpo")).toBeLessThan(html.indexOf("Bateria de 30 h"));
    expect(html.indexOf("Bateria de 30 h")).toBeLessThan(html.indexOf("Quem viaja muito"));
    expect(html.indexOf("Quem viaja muito")).toBeLessThan(html.indexOf("Compre a capa junto."));
    expect(html.indexOf("Compre a capa junto.")).toBeLessThan(html.indexOf("Bom pelo preço."));
  });

  it("artigo sem estrutura de review continua saindo igual a antes", () => {
    const html = assembleArticleHtml(CONTENT);
    expect(html).toContain("Corpo");
    expect(html).not.toContain("Prós");
    expect(html).not.toContain("Veredito");
  });

  it("emite o Review schema quando há produto nomeado e nota", () => {
    const html = assembleArticleHtml(REVIEW_CONTENT, { productName: "Fone XYZ", publisher: "Meu Site" });
    expect(html).toContain('"@type":"Review"');
    expect(html).toContain('"ratingValue":7.5');
    // Continua valendo a regra de sempre: nota agregada de terceiros, nunca.
    expect(html).not.toContain("aggregateRating");
  });

  it("sem productName não emite Review schema — não há o que declarar como avaliado", () => {
    expect(assembleArticleHtml(REVIEW_CONTENT)).not.toContain('"@type":"Review"');
  });

  it("review individual leva TRÊS chamadas para a loja: topo, pós prós/contras e final", () => {
    // Uma CTA só, no fim, é vista por uma fração de quem abre a página.
    const html = assembleArticleHtml(REVIEW_CONTENT, {
      productName: "Fone XYZ",
      productImageUrl: "https://img/fone.jpg",
      ctaUrl: "https://amzn/x?tag=a-20",
      ctaLabel: "Ver na Amazon",
    });
    // Uma no card do topo e duas soltas (depois dos prós/contras e no fim).
    expect(html).toContain("pmia-product-card");
    expect(html.match(/class="pmia-cta"/g)).toHaveLength(2);
    // 4 âncoras porque, no card, a própria foto também leva à loja.
    expect(html.match(/href="https:\/\/amzn\/x\?tag=a-20"/g)).toHaveLength(4);
  });

  it("a CTA do meio fica logo depois dos prós e contras — o ponto em que se decide", () => {
    const html = assembleArticleHtml(REVIEW_CONTENT, {
      productName: "Fone XYZ",
      ctaUrl: "https://amzn/x?tag=a-20",
      ctaLabel: "Ver na Amazon",
    });
    const prosCons = html.indexOf("Bateria de 30 h");
    const publico = html.indexOf("Quem viaja muito");
    const ctaMeio = html.indexOf('class="pmia-cta"');
    expect(prosCons).toBeLessThan(ctaMeio);
    expect(ctaMeio).toBeLessThan(publico);
  });

  it("a foto do produto entra no card do topo", () => {
    const html = assembleArticleHtml(REVIEW_CONTENT, {
      productName: "Fone XYZ",
      productImageUrl: "https://img/fone.jpg",
      ctaUrl: "https://amzn/x?tag=a-20",
    });
    expect(html).toContain("https://img/fone.jpg");
    expect(html.indexOf("https://img/fone.jpg")).toBeLessThan(html.indexOf("Corpo"));
  });

  it("link que não rastreia não gera CTA nenhuma, nem no card do topo", () => {
    const html = assembleArticleHtml(REVIEW_CONTENT, {
      productName: "Fone XYZ",
      productImageUrl: "https://img/fone.jpg",
      ctaUrl: "https://loja/x",
      ctaProblem: "sem tag",
    });
    expect(html).not.toContain("https://loja/x");
    // O card ainda sai, com a foto — só sem botão.
    expect(html).toContain("https://img/fone.jpg");
  });

  it("artigo comum não ganha card de produto", () => {
    const html = assembleArticleHtml(CONTENT, { ctaUrl: "https://amzn/x?tag=a-20" });
    expect(html).not.toContain("pmia-product-card");
  });
});

describe("parseGeneratedContent — estrutura do review", () => {
  const RAW = `TITULO: Fone XYZ vale a pena?
META_DESCRIPTION: desc
SLUG: fone-xyz
PALAVRA_CHAVE: fone xyz
RESPOSTA_RAPIDA: Vale para quem viaja.
CORPO_HTML:
<p>Corpo do artigo</p>
FAQ:
P: Tem cancelamento de ruído?
R: Não tem.
NOTAS:
- Qualidade de construção: 8.5
- Custo-benefício: 7,0
- Autonomia: 9
PROS:
- Bateria dura 30 h
- Leve, com 250 g
CONTRAS:
- Não tem cancelamento de ruído
PARA_QUEM:
- Quem viaja muito e precisa de autonomia
NAO_PARA_QUEM:
- Quem grava podcast profissional
DICA_ESPECIALISTA: Compre a capa junto, o estojo não vem incluso.
VEREDITO: Bom fone pelo preço, desde que você não precise de cancelamento.`;

  it("lê notas com ponto e com vírgula decimal", () => {
    const r = parseGeneratedContent(RAW).review!;
    expect(r.scores).toEqual([
      { label: "Qualidade de construção", score: 8.5 },
      { label: "Custo-benefício", score: 7 },
      { label: "Autonomia", score: 9 },
    ]);
  });

  it("calcula a nota geral em vez de confiar na aritmética do modelo", () => {
    expect(parseGeneratedContent(RAW).review!.overall).toBe(8.2);
  });

  it("lê prós, contras, públicos, dica e veredito", () => {
    const r = parseGeneratedContent(RAW).review!;
    expect(r.pros).toEqual(["Bateria dura 30 h", "Leve, com 250 g"]);
    expect(r.cons).toEqual(["Não tem cancelamento de ruído"]);
    expect(r.forWhom).toEqual(["Quem viaja muito e precisa de autonomia"]);
    expect(r.notForWhom).toEqual(["Quem grava podcast profissional"]);
    expect(r.expertTip).toContain("Compre a capa junto");
    expect(r.verdict).toContain("Bom fone pelo preço");
  });

  it("a FAQ continua sendo lida, mesmo com os campos do review vindo depois dela", () => {
    expect(parseGeneratedContent(RAW).faq).toEqual([
      { question: "Tem cancelamento de ruído?", answer: "Não tem." },
    ]);
  });

  it("o corpo não engole os campos do review", () => {
    const body = parseGeneratedContent(RAW).bodyHtml;
    expect(body).toContain("Corpo do artigo");
    expect(body).not.toContain("NOTAS");
    expect(body).not.toContain("VEREDITO");
  });

  it("artigo comum (sem os campos) não ganha estrutura de review vazia", () => {
    const semReview = `TITULO: Como economizar energia
CORPO_HTML:
<p>Texto</p>`;
    expect(parseGeneratedContent(semReview).review).toBeUndefined();
  });
});

describe("buildContentPrompt — estrutura e voz do review", () => {
  it("modo review pede as notas, prós/contras e veredito", () => {
    const p = buildContentPrompt({ mode: "review", topic: "Fone XYZ" });
    expect(p).toContain("NOTAS:");
    expect(p).toContain("CONTRAS:");
    expect(p).toContain("VEREDITO:");
  });

  it("proíbe contras vazio — review sem defeito nenhum é propaganda", () => {
    const p = buildContentPrompt({ mode: "review", topic: "Fone XYZ" });
    expect(p).toMatch(/PROIBIDO deixar CONTRAS vazio/i);
  });

  it("carrega a voz que evita o tom de IA", () => {
    const p = buildContentPrompt({ mode: "review", topic: "Fone XYZ" });
    expect(p).toContain("Voz do texto");
    expect(p).toContain("sem frases de transição que só anunciam o que vem depois");
  });

  it("artigo comum não carrega nada disso", () => {
    const p = buildContentPrompt({ mode: "article", topic: "Economizar energia" });
    expect(p).not.toContain("NOTAS:");
    expect(p).not.toContain("VEREDITO:");
  });
});

describe("buildFaqJsonLd", () => {
  it("sem perguntas, não emite bloco vazio", () => {
    expect(buildFaqJsonLd([])).toBe("");
  });

  it("gera JSON válido no formato do schema.org", () => {
    const raw = buildFaqJsonLd([{ question: "P?", answer: "R." }]);
    const json = JSON.parse(raw.replace(/^<script[^>]*>|<\/script>$/g, ""));
    expect(json["@type"]).toBe("FAQPage");
    expect(json.mainEntity[0].acceptedAnswer.text).toBe("R.");
  });
});

describe("modo comparativo", () => {
  const BRIEF_COMP = {
    mode: "comparativo" as const,
    topic: "melhor fone bluetooth até R$300",
    products: [{ name: "Fone A" }, { name: "Fone B" }],
  };

  it("o prompt nomeia os produtos e pede o bloco COMPARATIVO", () => {
    const p = buildContentPrompt(BRIEF_COMP);
    expect(p).toContain("Fone A");
    expect(p).toContain("Fone B");
    expect(p).toContain("COMPARATIVO:");
    expect(p).toContain("MELHOR_PARA");
  });

  it("comparativo também é conteúdo monetizado: proíbe fingir teste pessoal", () => {
    expect(buildContentPrompt(BRIEF_COMP)).toContain("ANÁLISE BASEADA EM PESQUISA");
  });

  it("lê um veredito por produto, com nota e destaques", () => {
    const raw = `TITULO: Melhor fone até R$300
CORPO_HTML:
<p>Corpo</p>
COMPARATIVO:
- PRODUTO: Fone A | NOTA: 8,5 | MELHOR_PARA: Melhor autonomia | DESTAQUES: 30 h de bateria; leve
- PRODUTO: Fone B | NOTA: 7 | MELHOR_PARA: Melhor preço | DESTAQUES: mais barato`;
    const c = parseGeneratedContent(raw);
    expect(c.comparison).toHaveLength(2);
    expect(c.comparison![0]).toMatchObject({ name: "Fone A", score: 8.5, bestFor: "Melhor autonomia" });
    expect(c.comparison![0].highlights).toEqual(["30 h de bateria", "leve"]);
    expect(c.comparison![1].score).toBe(7);
  });

  it("artigo sem o bloco não ganha comparativo vazio", () => {
    expect(parseGeneratedContent("TITULO: x\nCORPO_HTML:\n<p>y</p>").comparison).toBeUndefined();
  });

  it("monta a tabela antes do corpo, com a CTA de cada produto", () => {
    const content: GeneratedContent = {
      ...CONTENT,
      comparison: [
        { name: "Fone A", score: 8.5, bestFor: "Autonomia", highlights: ["30 h"] },
        { name: "Fone B", score: 7, bestFor: "Preço", highlights: ["barato"] },
      ],
    };
    const html = assembleArticleHtml(content, {
      comparedLinks: {
        "Fone A": { ctaUrl: "https://amzn/a?tag=t", ctaLabel: "Ver na Amazon" },
        "Fone B": { ctaUrl: "https://amzn/b?tag=t", ctaLabel: "Ver na Amazon" },
      },
    });
    expect(html).toContain("pmia-comparativo");
    expect(html).toContain("https://amzn/a?tag=t");
    expect(html).toContain("https://amzn/b?tag=t");
    expect(html.indexOf("pmia-comparativo")).toBeLessThan(html.indexOf("Corpo"));
  });

  it("um produto só não vira tabela de comparação", () => {
    const content: GeneratedContent = {
      ...CONTENT,
      comparison: [{ name: "Fone A", score: 8, highlights: [] }],
    };
    expect(assembleArticleHtml(content)).not.toContain("pmia-comparativo");
  });
});
