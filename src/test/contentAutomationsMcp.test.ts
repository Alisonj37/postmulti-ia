import { describe, expect, it } from "vitest";
import { executeContentStudioMcpTool } from "../../cf-shared/contentStudioMcp";
import {
  CONTENT_AUTOMATION_CONTROLS_KEY,
  CONTENT_AUTOMATION_RULES_KEY,
  CONTENT_AUTOMATION_RUNS_KEY,
} from "../../cf-shared/contentAutomation";

// O piloto automático do Content Studio precisa ser legível e controlável pelo
// MCP: sem isto, conferir se ele está funcionando dependia de print da tela.

function kvCom(inicial: Record<string, unknown>) {
  const mapa = new Map<string, string>(Object.entries(inicial).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    mapa,
    kv: {
      get: async (k: string) => mapa.get(k) ?? null,
      put: async (k: string, v: string) => void mapa.set(k, v),
      delete: async (k: string) => void mapa.delete(k),
    },
  };
}

const regra = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Regra ${id}`,
  enabled: true,
  siteId: "wp-1",
  siteLabel: "Site 1",
  categories: [],
  kind: "news",
  niche: "tecnologia",
  keywords: [],
  publishMode: "publish",
  schedule: { mode: "fixed", times: ["08:00"], timezone: "America/Sao_Paulo" },
  createdAt: "2026-09-01T00:00:00Z",
  updatedAt: "2026-09-01T00:00:00Z",
  lastRunAt: "2026-09-22T11:00:00Z",
  lastSuccessAt: "2026-09-22T11:02:00Z",
  nextRunAt: "2026-09-23T11:00:00Z",
  lastError: null,
  ...extra,
});

describe("manage_content_automations", () => {
  it("list: resume regras, aplica a pausa manual e traz as execuções recentes", async () => {
    const { kv } = kvCom({
      [CONTENT_AUTOMATION_RULES_KEY]: [regra("a"), regra("b", { lastError: "Nenhuma pauta nova" }), regra("c")],
      [CONTENT_AUTOMATION_CONTROLS_KEY]: { c: { enabled: false, updatedAt: "2026-09-10T00:00:00Z" } },
      [CONTENT_AUTOMATION_RUNS_KEY]: [
        { id: "r1", ruleId: "a", startedAt: "2026-09-21T11:00:00Z", finishedAt: null, status: "success" },
        { id: "r2", ruleId: "b", startedAt: "2026-09-22T11:00:00Z", finishedAt: null, status: "failed" },
      ],
    });
    const r = (await executeContentStudioMcpTool({ PMIA_KV: kv as never }, "manage_content_automations", { action: "list" })) as {
      summary: Record<string, number>;
      rules: Array<{ id: string; enabled: boolean }>;
      runs: Array<{ id: string }>;
    };
    expect(r.summary).toEqual({ rules: 3, active: 2, failing: 1, queued: 0 });
    expect(r.rules.find((x) => x.id === "c")?.enabled).toBe(false);
    expect(r.runs.map((x) => x.id)).toEqual(["r2", "r1"]);
  });

  it("run_now: põe a regra ativa na fila; regra pausada recusa", async () => {
    const { kv, mapa } = kvCom({
      [CONTENT_AUTOMATION_RULES_KEY]: [regra("a"), regra("c")],
      [CONTENT_AUTOMATION_CONTROLS_KEY]: { c: { enabled: false, updatedAt: "x" } },
    });
    await executeContentStudioMcpTool({ PMIA_KV: kv as never }, "manage_content_automations", { action: "run_now", rule_id: "a" });
    const salvas = JSON.parse(mapa.get(CONTENT_AUTOMATION_RULES_KEY)!);
    expect(salvas[0].runRequestedAt).toBeTruthy();
    await expect(
      executeContentStudioMcpTool({ PMIA_KV: kv as never }, "manage_content_automations", { action: "run_now", rule_id: "c" }),
    ).rejects.toThrow(/Ative a automação/);
  });

  it("set_enabled: pausa grava o controle manual que o Cron Worker respeita, e religar põe na fila", async () => {
    const { kv, mapa } = kvCom({ [CONTENT_AUTOMATION_RULES_KEY]: [regra("a")] });
    const env = { PMIA_KV: kv as never };
    await executeContentStudioMcpTool(env, "manage_content_automations", { action: "set_enabled", rule_id: "a", enabled: false });
    expect(JSON.parse(mapa.get(CONTENT_AUTOMATION_CONTROLS_KEY)!).a.enabled).toBe(false);
    expect(JSON.parse(mapa.get(CONTENT_AUTOMATION_RULES_KEY)!)[0].enabled).toBe(false);

    await executeContentStudioMcpTool(env, "manage_content_automations", { action: "set_enabled", rule_id: "a", enabled: true });
    expect(JSON.parse(mapa.get(CONTENT_AUTOMATION_CONTROLS_KEY)!).a.enabled).toBe(true);
    const religada = JSON.parse(mapa.get(CONTENT_AUTOMATION_RULES_KEY)!)[0];
    expect(religada.enabled).toBe(true);
    expect(religada.runRequestedAt).toBeTruthy();
  });
});
