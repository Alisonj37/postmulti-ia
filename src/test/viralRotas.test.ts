import { describe, it, expect, vi, beforeEach } from "vitest";

// As três rotas da Inteligência Viral, com sessão de verdade e rede de mentira.

const buscar = vi.fn();
const escrever = vi.fn();
vi.mock("../../cf-shared/economiaDeScraping", () => ({
  pesquisarEconomizando: (...a: unknown[]) => buscar(...a),
  extrairEconomizando: async (_kv: unknown, url: string) => ({ title: "Página", url, content: "c" }),
}));
vi.mock("../../cf-shared/serverAi", () => ({ generateServerText: (...a: unknown[]) => escrever(...a) }));

import { onRequest as viral } from "../../functions/api/viral-intelligence";
import { onRequest as pesquisa } from "../../functions/api/viral-intelligence-pesquisa";
import { onRequest as roteiro } from "../../functions/api/viral-intelligence-script";
import { signSession } from "../../cf-shared/session";

const PASSWORD = "segredo-do-servidor";

function kvFalso(chaves: Record<string, string>) {
  const dados = new Map<string, string>([["api_keys", JSON.stringify(chaves)]]);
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

let token = "";
beforeEach(async () => {
  token = await signSession(PASSWORD, 3600);
  buscar.mockReset().mockResolvedValue({ results: [{ title: "Fonte", url: "https://fonte/1", content: "x" }], fromCache: false });
  escrever.mockReset().mockResolvedValue(
    JSON.stringify({ resumo: "ok", sinais: { growth: 80, competition: 20, freshness: 90, formatFit: 80, evidenceQuality: 70 }, ideias: [{ title: "I", hook: "H", angle: "A", outline: [], cta: "C", fontes: [1] }] }),
  );
});

function req(url: string, method: string, body?: unknown, comToken = true) {
  return new Request(`https://app/api/${url}`, {
    method,
    headers: { "content-type": "application/json", ...(comToken ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

const tema = { topic: "celulares dobráveis", niche: "tecnologia", country: "França", platform: "TikTok" };

describe("rotas da Inteligência Viral", () => {
  it("funciona SEM a variável no Cloudflare (ligada por padrão)", async () => {
    const env = { APP_PASSWORD: PASSWORD, PMIA_KV: kvFalso({}) };
    expect((await viral({ request: req("viral-intelligence", "GET"), env })).status).toBe(200);
  });

  it("sem chave de busca, recusa ANTES de gastar a IA", async () => {
    const env = { APP_PASSWORD: PASSWORD, PMIA_KV: kvFalso({ openai: "sk" }) };
    const res = await pesquisa({ request: req("viral-intelligence-pesquisa", "POST", tema), env });
    expect(res.status).toBe(400);
    expect((await res.json()).falta).toBe("busca");
    expect(escrever).not.toHaveBeenCalled();
  });

  it("pesquisa, guarda, aparece no histórico, gera o roteiro, e o roteiro fica salvo", async () => {
    const kv = kvFalso({ openai: "sk", tavily: "tv", modelo_servidor: "gpt-5.6-luna" });
    const env = { APP_PASSWORD: PASSWORD, PMIA_KV: kv };

    const res = await pesquisa({ request: req("viral-intelligence-pesquisa", "POST", tema), env });
    expect(res.status).toBe(201);
    const { record } = await res.json();
    expect(record.idioma).toBe("fr");
    expect(record.pesquisa.fontes[0].url).toBe("https://fonte/1");

    escrever.mockResolvedValueOnce(JSON.stringify({ title: "T", hook: "H", script: "S", scenes: [{ visual: "v", narration: "n" }] }));
    const r = await roteiro({ request: req("viral-intelligence-script", "POST", { opportunityId: record.id }), env });
    expect(r.status).toBe(200);
    // O modelo configurado em Configurações é o usado — antes a rota procurava um campo que não existia.
    expect((escrever.mock.calls.at(-1)![0] as { model: string }).model).toBe("gpt-5.6-luna");
    expect(escrever.mock.calls.at(-1)![1]).toContain("em français");

    const lista = await (await viral({ request: req("viral-intelligence", "GET"), env })).json();
    expect(lista.opportunities[0].id).toBe(record.id);
    expect(lista.opportunities[0].brief.title).toBe("T");

    // Ajustar as notas invalida o roteiro antigo e mantém as ideias da pesquisa.
    const p = await viral({ request: req("viral-intelligence", "PATCH", { id: record.id, signals: { growth: 0, competition: 100, freshness: 0, formatFit: 0, evidenceQuality: 0 } }), env });
    const refeito = (await p.json()).record;
    expect(refeito.analysis.score).toBe(0);
    expect(refeito.brief).toBeUndefined();
    expect(refeito.analysis.ideas[0].title).toBe("I");
  });

  it("avaliação manual continua sem IA", async () => {
    const env = { APP_PASSWORD: PASSWORD, PMIA_KV: kvFalso({}) };
    const res = await viral({ request: req("viral-intelligence", "POST", { ...tema, signals: { growth: 90, competition: 30, freshness: 80, formatFit: 85, evidenceQuality: 70 } }), env });
    expect(res.status).toBe(201);
    expect((await res.json()).record.analysis.score).toBe(81);
    expect(escrever).not.toHaveBeenCalled();
  });

  it("sem login, 401", async () => {
    const env = { APP_PASSWORD: PASSWORD, PMIA_KV: kvFalso({}) };
    expect((await viral({ request: req("viral-intelligence", "GET", undefined, false), env })).status).toBe(401);
  });
});
