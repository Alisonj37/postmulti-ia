import { describe, expect, it } from "vitest";
import { TOOLS, callTool, type Env } from "../../functions/_middleware";

function kvFalso() {
  const dados = new Map<string, string>();
  return {
    get: async (key: string) => dados.get(key) ?? null,
    put: async (key: string, value: string) => void dados.set(key, value),
    delete: async (key: string) => void dados.delete(key),
    list: async ({ prefix }: { prefix: string }) => ({
      keys: [...dados.keys()].filter((key) => key.startsWith(prefix)).map((name) => ({ name })),
    }),
  };
}

describe("ferramentas MCP da Viral Intelligence", () => {
  it("registra os três comandos no contrato MCP", () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual(expect.arrayContaining([
      "analyze_viral_opportunity",
      "list_viral_opportunities",
      "generate_viral_script",
    ]));
  });

  it("analisa e lista no KV isolado sem chamar publicação", async () => {
    const kv = kvFalso();
    const env = { PMIA_KV: kv, VIRAL_INTELLIGENCE_ENABLED: "true" } as unknown as Env;
    const result = await callTool(env, "analyze_viral_opportunity", {
      topic: "smartphones para criadores",
      niche: "tecnologia",
      country: "Brasil",
      platform: "TikTok",
      signals: { growth: 90, competition: 30, freshness: 80, formatFit: 85, evidenceQuality: 70 },
    }, "https://app.exemplo");
    expect(result).toMatchObject({ score: 81, record: { input: { topic: "smartphones para criadores" } } });

    const history = await callTool(env, "list_viral_opportunities", {}, "https://app.exemplo") as Array<{ id: string }>;
    expect(history).toHaveLength(1);
    expect(history[0].id).toBe((result as { record: { id: string } }).record.id);
  });

  it("não tenta gerar roteiro sem uma chave BYOK da conta", async () => {
    const kv = kvFalso();
    const env = { PMIA_KV: kv, VIRAL_INTELLIGENCE_ENABLED: "true" } as unknown as Env;
    await expect(callTool(env, "generate_viral_script", { opportunity_id: "nao-existe" }, "https://app.exemplo"))
      .rejects.toThrow("Configure sua chave OpenAI ou OpenRouter");
  });
});
