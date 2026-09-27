import { describe, expect, it } from "vitest";
import { onRequest as gerarRoteiro } from "../../functions/api/viral-intelligence-script";

function request(body?: unknown) {
  return new Request("https://app.exemplo/api/viral-intelligence-script", {
    method: "POST",
    headers: body ? { "content-type": "application/json" } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

describe("API Viral Intelligence Script", () => {
  // Ligada por padrão agora: antes, sem a variável no Cloudflare, a página
  // respondia "desligada" para todo mundo. O "false" continua desligando.
  it("desliga na hora com VIRAL_INTELLIGENCE_ENABLED=false", async () => {
    const result = await gerarRoteiro({
      request: request({ opportunityId: "oportunidade-1" }),
      env: { APP_PASSWORD: "segredo-do-servidor", VIRAL_INTELLIGENCE_ENABLED: "false" },
    });
    expect(result.status).toBe(503);
  });

  it("exige autenticação antes de acessar uma oportunidade", async () => {
    const result = await gerarRoteiro({
      request: request({ opportunityId: "oportunidade-1" }),
      env: {
        APP_PASSWORD: "segredo-do-servidor",
        PMIA_CONTAS: "true",
        PMIA_KV: { get: async () => null, put: async () => undefined, delete: async () => undefined },
        VIRAL_INTELLIGENCE_ENABLED: "true",
      },
    });
    expect(result.status).toBe(401);
  });
});
