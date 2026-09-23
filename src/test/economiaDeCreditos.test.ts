import { afterEach, describe, expect, it, vi } from "vitest";
import {
  depoisDaFalha,
  isContentAutomationDue,
  type ContentAutomationRule,
} from "../../cf-shared/contentAutomation";
import {
  BLOQUEIOS_KEY,
  duracaoDoBloqueio,
  erroDeCredito,
  pesquisarEconomizando,
} from "../../cf-shared/economiaDeScraping";

// As chaves de busca do dono zeraram. Estes testes guardam as três travas:
// no máximo 2 execuções por horário marcado, cache de 1 h para a mesma
// pesquisa, e API sem crédito fora do rodízio.

function kvMemoria() {
  const mapa = new Map<string, string>();
  return {
    mapa,
    get: async (k: string) => mapa.get(k) ?? null,
    put: async (k: string, v: string) => void mapa.set(k, v),
    delete: async (k: string) => void mapa.delete(k),
  };
}

const regraFixa = (extra: Partial<ContentAutomationRule> = {}): ContentAutomationRule => ({
  id: "r1",
  name: "Notícias",
  enabled: true,
  siteId: "wp-1",
  categories: ["tech"],
  kind: "news",
  niche: "tecnologia",
  keywords: [],
  publishMode: "publish",
  schedule: { mode: "fixed", times: ["08:00", "18:00"], timezone: "UTC" },
  createdAt: "2026-09-01T00:00:00Z",
  updatedAt: "2026-09-01T00:00:00Z",
  lastRunAt: null,
  lastSuccessAt: null,
  nextRunAt: null,
  lastError: null,
  ...extra,
});

/** Simula o Cron de minuto em minuto por 24 h com uma regra que SEMPRE falha. */
function execucoesNumDia(regraInicial: ContentAutomationRule, semPauta = false): number {
  let regra = regraInicial;
  let execucoes = 0;
  const inicio = Date.parse("2026-09-23T00:00:00Z");
  for (let m = 0; m < 24 * 60; m++) {
    const agora = new Date(inicio + m * 60_000);
    if (!isContentAutomationDue(regra, agora)) continue;
    execucoes++;
    regra = {
      ...regra,
      lastRunAt: agora.toISOString(),
      lastError: semPauta ? null : "Firecrawl erro 402",
      runRequestedAt: null,
      ...depoisDaFalha(regra, agora, { semPauta }),
    };
  }
  return execucoes;
}

describe("automação do Content Studio: no máximo 2 execuções por horário", () => {
  it("regra com 2 horários que sempre falha roda 4 vezes no dia (antes: a cada 5 min)", () => {
    expect(execucoesNumDia(regraFixa())).toBe(4);
  });

  it("sem pauta nova: 1 execução por horário, sem nova tentativa", () => {
    expect(execucoesNumDia(regraFixa(), true)).toBe(2);
  });

  it("regra de intervalo de 6 h que sempre falha: 2 por janela", () => {
    const intervalo = regraFixa({ schedule: { mode: "interval", intervalMinutes: 360, timezone: "UTC" } });
    expect(execucoesNumDia(intervalo)).toBe(8);
  });

  it("erro antigo guardado não dispara mais tentativa a cada 5 minutos", () => {
    const comErro = regraFixa({ lastError: "falhou", lastRunAt: "2026-09-23T08:00:00Z" });
    expect(isContentAutomationDue(comErro, new Date("2026-09-23T08:10:00Z"))).toBe(false);
  });

  it("a única nova tentativa sai 10 minutos depois da primeira falha", () => {
    const r = depoisDaFalha(regraFixa(), new Date("2026-09-23T08:00:00Z"));
    expect(r.retryAt).toBe("2026-09-23T08:10:00.000Z");
    const segunda = depoisDaFalha(regraFixa({ failedAttempts: 1 }), new Date("2026-09-23T08:10:00Z"));
    expect(segunda.retryAt).toBeNull();
    expect(segunda.failedAttempts).toBe(0);
  });
});

describe("APIs de busca: cache e bloqueio", () => {
  afterEach(() => vi.unstubAllGlobals());

  const tavilyOk = () =>
    new Response(JSON.stringify({ results: [{ title: "Notícia", url: "https://n.test", content: "texto" }] }), { status: 200 });

  it("a mesma pesquisa dentro de 1 h volta do cache, sem chamar a API", async () => {
    const kv = kvMemoria();
    const buscar = vi.fn(async () => tavilyOk());
    vi.stubGlobal("fetch", buscar);
    const a = await pesquisarEconomizando(kv, "celulares 2026", { tavily: "t" }, "news");
    const b = await pesquisarEconomizando(kv, "  Celulares   2026 ", { tavily: "t" }, "news");
    expect(a.fromCache).toBe(false);
    expect(b.fromCache).toBe(true);
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it("API sem crédito sai do rodízio: a próxima pesquisa nem tenta nela", async () => {
    const kv = kvMemoria();
    const chamadas: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        chamadas.push(url);
        if (url.includes("firecrawl")) return new Response(JSON.stringify({ success: false, error: "Insufficient credits" }), { status: 402 });
        return tavilyOk();
      }),
    );
    const chaves = { firecrawl: "f", tavily: "t" };
    await pesquisarEconomizando(kv, "pesquisa um", chaves);
    expect(JSON.parse(kv.mapa.get(BLOQUEIOS_KEY)!).firecrawl).toBeTruthy();
    chamadas.length = 0;
    await pesquisarEconomizando(kv, "pesquisa dois", chaves);
    expect(chamadas.some((u) => u.includes("firecrawl"))).toBe(false);
    expect(chamadas.some((u) => u.includes("tavily"))).toBe(true);
  });

  it("todas bloqueadas: erro claro sem chamar ninguém", async () => {
    const kv = kvMemoria();
    kv.mapa.set(BLOQUEIOS_KEY, JSON.stringify({ tavily: { ate: "2999-01-01T00:00:00Z", motivo: "402" } }));
    const buscar = vi.fn();
    vi.stubGlobal("fetch", buscar);
    await expect(pesquisarEconomizando(kv, "x", { tavily: "t" })).rejects.toThrow(/sem crédito ou bloqueadas/);
    expect(buscar).not.toHaveBeenCalled();
  });

  it("classifica os erros sem confundir timeout com falta de crédito", () => {
    expect(erroDeCredito(new Error("Firecrawl erro 402"))).toBe(true);
    expect(erroDeCredito(new Error("Insufficient credits"))).toBe(true);
    expect(erroDeCredito(new Error("A requisição passou do tempo limite de 30s"))).toBe(false);
    expect(erroDeCredito(new Error("Tavily erro 500"))).toBe(false);
    expect(duracaoDoBloqueio(new Error("429 rate limit"))).toBe(60 * 60 * 1000);
    expect(duracaoDoBloqueio(new Error("402 payment required"))).toBe(24 * 60 * 60 * 1000);
  });
});

// Caminho em variável: o Worker usa tipos do runtime da Cloudflare.
const caminhoDoWorker = "../../workers/content-automation/src/index";
describe("trava da execução", () => {
  it("com a regra já rodando, o próximo minuto não começa outra (nem pesquisa)", async () => {
    const { rodarComTrava } = (await import(/* @vite-ignore */ caminhoDoWorker)) as {
      rodarComTrava: (env: unknown, rule: ContentAutomationRule, now: Date) => Promise<{ run?: unknown }>;
    };
    const kv = kvMemoria();
    kv.mapa.set("content_studio:automation_lock:v1:r1", "2026-09-23T08:00:00Z");
    const buscar = vi.fn();
    vi.stubGlobal("fetch", buscar);
    const r = await rodarComTrava({ PMIA_KV: kv, MCP_URL: "https://x", MCP_ACCESS_TOKEN: "t" }, regraFixa(), new Date());
    vi.unstubAllGlobals();
    expect(r.run).toBeUndefined();
    expect(buscar).not.toHaveBeenCalled();
  });
});
