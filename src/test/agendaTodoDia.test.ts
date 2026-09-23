import { describe, expect, it, vi } from "vitest";
import {
  ANGULOS_DA_SEMANA,
  diasRestantes,
  exigeMidia,
  gradePorFrequencia,
  groupByDay,
  planWeek,
  promptDeImagem,
  startOfWeek,
  type PlanItem,
} from "../../cf-shared/weekPlan";
import { textoDeDivulgacao } from "../../cf-shared/contentAutomation";

// "Publicar todo dia": sete posts por rede precisam cair em SETE dias, e não
// em dois por dia de segunda a quinta.

const SEGUNDA_0H = new Date(2026, 7, 10, 0, 0, 0);
const DOMINGO_ANTERIOR = new Date(2026, 7, 9, 12, 0, 0);

const itens = (n: number, channel: PlanItem["channel"]): PlanItem[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${channel}-${i}`, channel, text: `post ${i}` }));

describe("1 post por dia", () => {
  it("sete posts de Instagram caem um em cada dia, de segunda a domingo", () => {
    const r = planWeek(itens(7, "instagram"), {
      weekStart: SEGUNDA_0H,
      now: DOMINGO_ANTERIOR,
      schedule: gradePorFrequencia("1"),
    });
    expect(r.unplaced).toHaveLength(0);
    expect(groupByDay(r.planned, SEGUNDA_0H).map((dia) => dia.length)).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

  it("no modo 2 por dia, os mesmos sete ocupam só quatro dias (o comportamento antigo)", () => {
    const r = planWeek(itens(7, "instagram"), {
      weekStart: SEGUNDA_0H,
      now: DOMINGO_ANTERIOR,
      schedule: gradePorFrequencia("2"),
    });
    expect(groupByDay(r.planned, SEGUNDA_0H).filter((dia) => dia.length > 0)).toHaveLength(4);
  });
});

describe("encher a semana", () => {
  it("conta os dias que ainda restam", () => {
    const semana = startOfWeek(new Date(2026, 7, 12, 10)); // quarta
    expect(diasRestantes(semana, new Date(2026, 7, 12, 10))).toBe(5);
    expect(diasRestantes(SEGUNDA_0H, DOMINGO_ANTERIOR)).toBe(7);
    expect(diasRestantes(SEGUNDA_0H, new Date(2026, 7, 20))).toBe(0);
  });

  it("cada dia tem uma abordagem diferente", () => {
    expect(new Set(ANGULOS_DA_SEMANA).size).toBe(7);
  });
});

describe("imagem", () => {
  it("Instagram e TikTok exigem mídia; Facebook e LinkedIn não", () => {
    expect(exigeMidia("instagram")).toBe(true);
    expect(exigeMidia("tiktok")).toBe(true);
    expect(exigeMidia("facebook")).toBe(false);
    expect(exigeMidia("linkedin")).toBe(false);
  });

  it("o pedido de imagem leva o assunto e proíbe texto na arte", () => {
    const p = promptDeImagem("smartphones baratos", ANGULOS_DA_SEMANA[1]);
    expect(p).toContain("smartphones baratos");
    expect(p).toContain("Não escreva nenhum texto");
  });
});

describe("divulgação do artigo publicado", () => {
  it("junta título, resumo e link", () => {
    const t = textoDeDivulgacao(
      { title: "Melhores celulares de 2026", meta_description: "Comparamos 5 modelos até R$ 2 mil." },
      "https://site.test/celulares",
    );
    expect(t).toBe("Melhores celulares de 2026\n\nComparamos 5 modelos até R$ 2 mil.\n\nLeia completo: https://site.test/celulares");
  });
});

// Caminho em variável: o typecheck da raiz não conhece os tipos do runtime da
// Cloudflare que o Worker usa (ele tem tsconfig próprio).
const caminhoDoWorker = "../../workers/content-automation/src/index";
type Divulgar = (env: never, rule: never, artigo: unknown, url?: string) => Promise<string>;
const carregarWorker = async () =>
  (await import(/* @vite-ignore */ caminhoDoWorker)) as { divulgarNasRedes: Divulgar };

describe("worker de automação: divulgar o artigo publicado", () => {
  const regra = (extra: Record<string, unknown>) =>
    ({ id: "r", publishMode: "publish", shareAccountIds: ["acc1", "acc2"], ...extra }) as never;
  const env = { MCP_URL: "https://app.test/mcp-server", MCP_ACCESS_TOKEN: "tok" } as never;
  const artigo = { title: "T", html: "<p/>", meta_description: "Resumo", featured_image_url: "https://img.test/a.jpg" };

  it("chama create_post com resumo, imagem e as contas escolhidas", async () => {
    const { divulgarNasRedes } = await carregarWorker();
    let args: Record<string, unknown> = {};
    const buscar = vi.fn(async (_u: string, init: RequestInit) => {
      args = JSON.parse(String(init.body)).params.arguments;
      return new Response(JSON.stringify({ result: { content: [{ type: "text", text: "{}" }] } }));
    });
    vi.stubGlobal("fetch", buscar);
    const msg = await divulgarNasRedes(env, regra({}), artigo, "https://site.test/a");
    vi.unstubAllGlobals();
    expect(args.account_ids).toEqual(["acc1", "acc2"]);
    expect(args.media_urls).toEqual(["https://img.test/a.jpg"]);
    expect(String(args.content)).toContain("Leia completo: https://site.test/a");
    expect(msg).toBe("Divulgado em 2 contas.");
  });

  it("falha na rede social vira aviso, sem lançar (o artigo continua publicado)", async () => {
    const { divulgarNasRedes } = await carregarWorker();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 500 })));
    const msg = await divulgarNasRedes(env, regra({}), artigo, "https://site.test/a");
    vi.unstubAllGlobals();
    expect(msg).toMatch(/^A divulgação nas redes falhou/);
  });

  it("rascunho ou sem contas: não posta nada", async () => {
    const { divulgarNasRedes } = await carregarWorker();
    const buscar = vi.fn();
    vi.stubGlobal("fetch", buscar);
    expect(await divulgarNasRedes(env, regra({ shareAccountIds: [] }), artigo, "https://site.test/a")).toBe("");
    expect(await divulgarNasRedes(env, regra({ publishMode: "draft" }), artigo, undefined)).toMatch(/rascunho/);
    vi.unstubAllGlobals();
    expect(buscar).not.toHaveBeenCalled();
  });
});
