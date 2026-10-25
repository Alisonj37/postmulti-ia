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
  writeSections,
  SECTION_CONCURRENCY,
  type ArticlePlan,
} from "../../cf-shared/longForm";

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

  it("no modo review, pede a estrutura (nota, prós/contras, veredito) na PRÓPRIA pauta", () => {
    // Sem isto, review de tamanho padrão/longo — que é o caminho default —
    // sairia sem nota nem veredito, porque só o caminho "curto" passa pelo
    // buildContentPrompt. E tem que vir na pauta, não numa chamada própria:
    // uma requisição a mais por artigo dobraria o custo à toa.
    const p = buildOutlinePrompt({ ...BRIEF, mode: "review", topic: "Fone XYZ" }, 2500, 6);
    expect(p).toContain("NOTAS:");
    expect(p).toContain("CONTRAS:");
    expect(p).toContain("VEREDITO:");
  });

  it("artigo comum não carrega a estrutura de review", () => {
    expect(buildOutlinePrompt(BRIEF, 2500, 6)).not.toContain("VEREDITO:");
  });
});

describe("parseOutline — estrutura do review no artigo longo", () => {
  const PAUTA_REVIEW = `TITULO: Fone XYZ vale a pena?
RESPOSTA_RAPIDA: Vale para quem viaja.
SECOES:
1. TITULO: O que é o Fone XYZ? | ANGULO: apresentação
2. TITULO: Vale a pena? | ANGULO: decisão
NOTAS:
- Qualidade: 8.0
- Autonomia: 9,0
PROS:
- Bateria dura 30 h
CONTRAS:
- Sem cancelamento de ruído
PARA_QUEM:
- Quem viaja muito
NAO_PARA_QUEM:
- Quem grava podcast
DICA_ESPECIALISTA: Compre a capa junto.
VEREDITO: Bom pelo preço.`;

  it("a pauta de review devolve nota, prós/contras e veredito", () => {
    const plan = parseOutline(PAUTA_REVIEW, 400);
    expect(plan.review?.overall).toBe(8.5);
    expect(plan.review?.pros).toEqual(["Bateria dura 30 h"]);
    expect(plan.review?.cons).toEqual(["Sem cancelamento de ruído"]);
    expect(plan.review?.verdict).toContain("Bom pelo preço");
  });

  it("as seções continuam sendo lidas, sem se confundir com os campos do review", () => {
    expect(parseOutline(PAUTA_REVIEW, 400).sections).toHaveLength(2);
  });

  it("pauta de artigo comum não ganha estrutura de review vazia", () => {
    expect(parseOutline(PAUTA, 400).review).toBeUndefined();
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


describe("comparativo no artigo longo", () => {
  it("a pauta do comparativo pede o bloco COMPARATIVO e inclui os dados dos produtos e a regra de pesquisa", () => {
    // Mesma armadilha do review: sem isto, comparativo de tamanho padrão (o
    // default) sairia sem tabela, porque só o caminho "curto" passa pelo
    // buildContentPrompt.
    const p = buildOutlinePrompt(
      {
        ...BRIEF,
        mode: "comparativo",
        topic: "melhor fone",
        experience: "research",
        products: [
          { name: "Fone A", notes: "Bateria 30h, ANC híbrido" },
          { name: "Fone B", notes: "Bateria 20h, mais leve" },
        ],
      },
      2500,
      6,
    );
    expect(p).toContain("Fone A: Bateria 30h, ANC híbrido");
    expect(p).toContain("ANÁLISE POR PESQUISA");
    expect(p).toContain("COMPARATIVO:");
  });

  it("buildOutlinePrompt inclui especificações e notas do produto no modo review", () => {
    const p = buildOutlinePrompt(
      {
        ...BRIEF,
        mode: "review",
        topic: "Fone Pro",
        experience: "research",
        product: { name: "Fone Pro", specs: { Bateria: "40h" }, notes: "Driver de 40mm" },
      },
      2500,
      6,
    );
    expect(p).toContain("Bateria: 40h");
    expect(p).toContain("Driver de 40mm");
    expect(p).toContain("ANÁLISE POR PESQUISA");
  });

  it("buildSectionPrompt recebe os produtos comparados e proíbe fingir teste pessoal no modo comparativo por pesquisa", () => {
    const plan = parseOutline(PAUTA, 400);
    const p = buildSectionPrompt(
      {
        ...BRIEF,
        mode: "comparativo",
        experience: "research",
        products: [
          { name: "Fone A", notes: "ANC híbrido" },
          { name: "Fone B", notes: "Custo-benefício" },
        ],
      },
      plan,
      0,
    );
    expect(p).toContain("Fone A: ANC híbrido");
    expect(p).toContain("eu testei");
  });

  it("a pauta devolve o veredito de cada produto", () => {
    const pauta = `TITULO: Melhor fone
SECOES:
1. TITULO: Qual escolher | ANGULO: decisão
2. TITULO: Como comparam | ANGULO: specs
COMPARATIVO:
- PRODUTO: Fone A | NOTA: 8.5 | MELHOR_PARA: Autonomia | DESTAQUES: 30 h
- PRODUTO: Fone B | NOTA: 7 | MELHOR_PARA: Preço | DESTAQUES: barato`;
    const plan = parseOutline(pauta, 400);
    expect(plan.comparison).toHaveLength(2);
    expect(plan.comparison![0].name).toBe("Fone A");
    expect(plan.sections).toHaveLength(2);
  });
});

describe("writeSections", () => {
  const plano = (n: number): ArticlePlan =>
    ({
      title: "t",
      sections: Array.from({ length: n }, (_, i) => ({ heading: `S${i}`, angle: "", targetWords: 300 })),
    }) as ArticlePlan;

  it("devolve as seções NA ORDEM DA PAUTA, não na ordem em que ficaram prontas", () => {
    // Quem termina primeiro não pode furar a fila do artigo: com escrita
    // paralela, a última seção costuma voltar antes da primeira.
    return (async () => {
      const r = await writeSections(
        plano(4),
        async (i) => {
          await new Promise((ok) => setTimeout(ok, (4 - i) * 10));
          return `texto ${i}`;
        },
        () => {},
      );
      expect(r).toEqual(["texto 0", "texto 1", "texto 2", "texto 3"]);
    })();
  });

  it("escreve várias ao mesmo tempo — é o que tira minutos do relógio", () => {
    // Em fila, dez seções esperando uma pela outra estouram o prazo do worker
    // e a tarefa do agente morre pendurada.
    return (async () => {
      let simultaneas = 0;
      let pico = 0;
      await writeSections(
        plano(8),
        async (i) => {
          pico = Math.max(pico, ++simultaneas);
          await new Promise((ok) => setTimeout(ok, 5));
          simultaneas--;
          return `t${i}`;
        },
        () => {},
        3,
      );
      expect(pico).toBe(3);
    })();
  });

  it("não dispara todas de uma vez — rajada em bloco vira 429", () => {
    return (async () => {
      let pico = 0;
      let simultaneas = 0;
      await writeSections(
        plano(10),
        async () => {
          pico = Math.max(pico, ++simultaneas);
          await new Promise((ok) => setTimeout(ok, 5));
          simultaneas--;
          return "t";
        },
        () => {},
      );
      expect(pico).toBeLessThanOrEqual(SECTION_CONCURRENCY);
    })();
  });

  it("uma seção que falha não derruba o artigo, mas é avisada", () => {
    return (async () => {
      const avisos: string[] = [];
      const r = await writeSections(
        plano(3),
        async (i) => {
          if (i === 1) throw new Error("sem crédito");
          return `t${i}`;
        },
        (heading, motivo) => avisos.push(`${heading}: ${motivo}`),
      );
      expect(r).toEqual(["t0", "t2"]);
      expect(avisos).toEqual(["S1: sem crédito"]);
    })();
  });

  it("todas falhando devolve lista vazia, para quem chama poder recusar o artigo", () => {
    return (async () => {
      const r = await writeSections(
        plano(3),
        async () => {
          throw new Error("x");
        },
        () => {},
      );
      expect(r).toEqual([]);
    })();
  });
});
