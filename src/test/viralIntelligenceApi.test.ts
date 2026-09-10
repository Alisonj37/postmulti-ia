import { describe, expect, it } from "vitest";
import { onRequest as viral } from "../../functions/api/viral-intelligence";
import { onRequest as cadastrar } from "../../functions/api/cadastrar";
import { signSession } from "../../cf-shared/session";

const PASSWORD = "segredo-do-servidor";

function kvFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    get: async (key: string) => dados.get(key) ?? null,
    put: async (key: string, value: string) => void dados.set(key, value),
    delete: async (key: string) => void dados.delete(key),
    list: async ({ prefix }: { prefix: string }) => ({
      keys: [...dados.keys()].filter((key) => key.startsWith(prefix)).map((name) => ({ name })),
    }),
  };
}

function request(method: string, body?: unknown, token?: string) {
  return new Request("https://app.exemplo/api/viral-intelligence", {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

describe("API Viral Intelligence", () => {
  it("persiste e lista somente os registros do escopo da sessão", async () => {
    const env = {
      APP_PASSWORD: PASSWORD,
      PMIA_CONTAS: "true",
      PMIA_KV: kvFalso(),
      VIRAL_INTELLIGENCE_ENABLED: "true",
    };
    const token = await signSession(PASSWORD, 3600);
    const post = await viral({
      request: request("POST", {
        topic: "vídeos curtos de produtividade", niche: "produtividade", country: "Brasil", platform: "TikTok",
        signals: { growth: 90, competition: 30, freshness: 80, formatFit: 85, evidenceQuality: 70 },
        sourceUrls: ["https://example.com/fonte", "http://nao-segura.test"],
      }, token),
      env,
    });
    expect(post.status).toBe(201);
    const saved = await post.json() as { record: { sourceUrls: string[] } };
    expect(saved.record.sourceUrls).toEqual(["https://example.com/fonte"]);

    const listed = await viral({ request: request("GET", undefined, token), env });
    const body = await listed.json() as { opportunities: Array<{ input: { topic: string } }> };
    expect(listed.status).toBe(200);
    expect(body.opportunities).toHaveLength(1);
    expect(body.opportunities[0].input.topic).toBe("vídeos curtos de produtividade");
  });

  it("recusa uma conta ainda não liberada", async () => {
    const env = {
      APP_PASSWORD: PASSWORD,
      PMIA_CONTAS: "true",
      PMIA_KV: kvFalso(),
      VIRAL_INTELLIGENCE_ENABLED: "true",
    };
    const created = await cadastrar({ request: request("POST", { email: "cliente@x.com", senha: "senha-do-cliente" }), env });
    const { token } = await created.json() as { token: string };
    const result = await viral({
      request: request("POST", {
        topic: "testes de conteúdo", niche: "marketing", country: "Brasil", platform: "Instagram",
        signals: { growth: 50, competition: 50, freshness: 50, formatFit: 50, evidenceQuality: 50 },
      }, token),
      env,
    });
    expect(result.status).toBe(403);
  });
});
