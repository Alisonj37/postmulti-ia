import { describe, it, expect, vi, beforeEach } from "vitest";

// INTELIGÊNCIA VIRAL DE VERDADE.
//
// Antes: a página não mandava o login (todo pedido voltava 401), vinha
// desligada por padrão, a nota era a média das notas da própria pessoa, o
// roteiro saía sempre em português e o histórico perdia os recentes depois
// de cem análises. Estes testes seguram cada um desses pontos.

import {
  CHAVE_DO_INDICE,
  PREFIXO_DO_REGISTRO,
  listarRegistros,
  pesquisarOportunidade,
  promptDoRoteiro,
  lerRoteiro,
  recalcular,
  viralLigada,
  idiomaDoPais,
  type DepsDaPesquisa,
  type ViralOpportunityRecord,
} from "../../cf-shared/viralServico";

function kvFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    get: async (k: string) => dados.get(k) ?? null,
    put: async (k: string, v: string) => void dados.set(k, v),
    delete: async (k: string) => void dados.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({
      keys: [...dados.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
    }),
  };
}

const pedido = {
  input: {
    topic: "celulares dobráveis",
    niche: "tecnologia",
    country: "Haiti",
    platform: "TikTok",
    signals: { growth: 0, competition: 0, freshness: 0, formatFit: 0, evidenceQuality: 0 },
  },
  idioma: "ht" as const,
  sourceUrls: ["https://minha.fonte/artigo"],
};

const respostaDaIa = JSON.stringify({
  resumo: "Enterè ap grandi.",
  sinais: { growth: 120, competition: 40, freshness: 80, formatFit: 90, evidenceQuality: 70 },
  porque: { growth: "Plis atik resan" },
  ideias: [
    { title: "Ide 1", hook: "Hook 1", angle: "Ang", outline: ["a", "b"], cta: "Swiv", fontes: [2, 99] },
    { title: "", hook: "sem título some" },
  ],
});

function deps(extra: Partial<DepsDaPesquisa> = {}) {
  const escrever = vi.fn(async (_p: string) => respostaDaIa);
  const d: DepsDaPesquisa = {
    buscar: vi.fn(async (_c: string, foco: "web" | "news") =>
      foco === "news"
        ? [{ title: "Notícia", url: "https://news/1", content: "texto" }]
        : [{ title: "Notícia", url: "https://news/1", content: "repetida" }, { title: "Blog", url: "https://blog/2", content: "b" }],
    ),
    extrair: vi.fn(async (url: string) => ({ title: "Minha fonte", url, content: "lida" })),
    escrever,
    novoId: () => "id-1",
    agora: () => 1000,
    ...extra,
  };
  return { d, escrever };
}

describe("pesquisar a oportunidade", () => {
  it("as fontes guardadas são as da BUSCA, sem repetição, com a página da pessoa primeiro", async () => {
    const { d } = deps();
    const r = await pesquisarOportunidade(d, pedido);
    expect(r.source).toBe("pesquisa");
    expect(r.pesquisa!.fontes.map((f) => f.url)).toEqual(["https://minha.fonte/artigo", "https://news/1", "https://blog/2"]);
  });

  it("as notas vêm da IA, presas entre 0 e 100, e a nota final é calculada com elas", async () => {
    const r = await pesquisarOportunidade(deps().d, pedido);
    expect(r.input.signals.growth).toBe(100);
    expect(r.analysis.factors[0].value).toBe(100);
    expect(r.pesquisa!.porque.growth).toBe("Plis atik resan");
  });

  it("a IA não inventa fonte: número que não existe na lista é descartado", async () => {
    const r = await pesquisarOportunidade(deps().d, pedido);
    expect(r.analysis.ideas).toHaveLength(1);
    expect(r.analysis.ideas[0].angle).toContain("Notícia");
    expect(r.analysis.ideas[0].angle).not.toContain("99");
  });

  it("o pedido à IA vai no IDIOMA DO PÚBLICO — crioulo para o Haiti", async () => {
    const { d, escrever } = deps();
    await pesquisarOportunidade(d, pedido);
    expect(escrever.mock.calls[0][0]).toContain("créole haïtien");
    expect(idiomaDoPais("Haiti")).toBe("ht");
    expect(idiomaDoPais("França")).toBe("fr");
  });

  it("sem nenhuma fonte, não gasta a IA e explica", async () => {
    const { d, escrever } = deps({ buscar: async () => { throw new Error("Tavily sem crédito"); }, extrair: undefined });
    await expect(pesquisarOportunidade(d, pedido)).rejects.toThrow("Tavily sem crédito");
    expect(escrever).not.toHaveBeenCalled();
  });

  it("resposta sem ideia utilizável vira erro claro", async () => {
    const { d } = deps({ escrever: async () => "{}" });
    await expect(pesquisarOportunidade(d, pedido)).rejects.toThrow("análise utilizável");
  });

  it("ajustar as notas refaz a conta e MANTÉM as ideias da pesquisa", async () => {
    const r = await pesquisarOportunidade(deps().d, pedido);
    const refeito = recalcular(r, { growth: 0, competition: 100, freshness: 0, formatFit: 0, evidenceQuality: 0 });
    expect(refeito.analysis.score).toBe(0);
    expect(refeito.analysis.ideas[0].title).toBe("Ide 1");
  });
});

describe("roteiro", () => {
  const base = (): ViralOpportunityRecord => ({
    id: "x",
    createdAt: 1,
    input: { ...pedido.input, country: "França" },
    analysis: { score: 80, band: "alta", confidence: 70, factors: [], recommendation: "r", ideas: [] },
    source: "pesquisa",
    sourceUrls: [],
    idioma: "fr",
    pesquisa: { resumo: "résumé", porque: {}, sinaisSugeridos: pedido.input.signals, fontes: [{ titulo: "Le Monde", url: "https://lemonde/x", trecho: "" }] },
  });

  it("sai no idioma do público e cita só as fontes encontradas", () => {
    const p = promptDoRoteiro(base());
    expect(p).toContain("em français");
    expect(p).toContain("Le Monde");
    expect(p).not.toContain("português brasileiro");
  });

  it("resposta sem roteiro vira erro, em vez de um roteiro vazio", () => {
    expect(() => lerRoteiro('{"hook":"x"}', "t")).toThrow("estrutura de roteiro");
  });
});

describe("histórico", () => {
  it("mostra os MAIS RECENTES, e registros antigos sem índice entram nele uma vez", async () => {
    const kv = kvFalso();
    // 120 registros antigos, sem índice, com ids aleatórios.
    for (let i = 0; i < 120; i++) {
      const id = `z${(i * 7919) % 1000}-${i}`;
      kv.dados.set(PREFIXO_DO_REGISTRO + id, JSON.stringify({ id, createdAt: i, input: pedido.input, analysis: {} }));
    }
    const lista = await listarRegistros(kv, 5);
    expect(lista.map((r) => r.createdAt)).toEqual([119, 118, 117, 116, 115]);
    expect(JSON.parse(kv.dados.get(CHAVE_DO_INDICE)!)).toHaveLength(100);
  });
});

describe("chave de ligar", () => {
  it("LIGADA por padrão; só 'false' desliga", () => {
    expect(viralLigada(undefined)).toBe(true);
    expect(viralLigada("true")).toBe(true);
    expect(viralLigada("false")).toBe(false);
    expect(viralLigada(" FALSE ")).toBe(false);
  });
});

describe("a página manda o login", () => {
  beforeEach(() => {
    localStorage.setItem("pmia_session", "token-da-sessao");
  });

  it("toda chamada leva o token — sem ele o servidor respondia 401 para todo mundo", async () => {
    const chamadas: Array<[string, RequestInit]> = [];
    globalThis.fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      chamadas.push([url, init]);
      return new Response(JSON.stringify({ opportunities: [], record: { id: "a" }, brief: {} }), { status: 200 });
    }) as unknown as typeof fetch;
    const servico = await import("@/services/viralIntelligence");
    const p = { topic: "abc", niche: "n", country: "Brasil", platform: "TikTok", idioma: "pt-BR" as const, sourceUrls: [] };
    await servico.listViralOpportunities();
    await servico.pesquisarOportunidade(p);
    await servico.avaliarManual(p);
    await servico.recalcularOportunidade("a", pedido.input.signals);
    await servico.generateViralScript("a");
    expect(chamadas).toHaveLength(5);
    for (const [, init] of chamadas) {
      expect(new Headers(init.headers).get("Authorization")).toBe("Bearer token-da-sessao");
    }
  });
});
