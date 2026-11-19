import { describe, it, expect } from "vitest";
import { checkAuth, checkMcp, checkTokens, checkZernio, overallStatus } from "../../functions/api/status";
import type { Identidade, KVDoAcesso } from "../../cf-shared/acesso";

function makeMemoryKv(data: Record<string, string>): KVDoAcesso {
  const store = new Map(Object.entries(data));
  return {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      store.delete(key);
    },
    list: async () => ({ keys: [...store.keys()].map((name) => ({ name })) }),
  };
}

const NOW = new Date("2026-11-18T12:00:00.000Z").getTime();
const DAY_MS = 86_400_000;

describe("diagnóstico real do painel /api/status (sem falsos positivos)", () => {
  it("não marca Zernio como down quando usuário opera com contas diretas sem Zernio", async () => {
    const check = await checkZernio({}, {}, 3);
    expect(check.status).toBe("ok");
    expect(check.detail).toContain("3 conta(s)");
  });

  it("retorna warn com ação para /accounts quando não há Zernio nem conta direta", async () => {
    const check = await checkZernio({}, {}, 0);
    expect(check.status).toBe("warn");
    expect(check.actionTo).toBe("/accounts");
  });

  it("considera acesso protegido (status ok) quando PMIA_CONTAS=true mesmo sem APP_PASSWORD", () => {
    const check = checkAuth({ PMIA_CONTAS: "true", PMIA_JWT_SECRET: "secret-abc" });
    expect(check.status).toBe("ok");
    expect(check.detail).toContain("contas");
  });

  it("avisa apenas quando nem PMIA_CONTAS nem APP_PASSWORD existem", () => {
    const check = checkAuth({});
    expect(check.status).toBe("warn");
  });

  it("verifica MCP por conta no KV e não dá erro falso quando MCP é opcional", async () => {
    const kvComMcp = makeMemoryKv({
      mcp_token: JSON.stringify({ contaId: "c1", criadoEm: 1730419200, prefixo: "pmia_abc…", impressao: "h1" }),
    });
    const identidade: Identidade = {
      dono: false,
      conta: { id: "c1", email: "a@b.com", nome: "Ana", estado: "ativa", criadaEm: NOW },
      veredito: { liberado: true, motivo: "ativa", texto: "Ativa." },
      donoConfigurado: true,
    };
    const comConta = await checkMcp({}, identidade, kvComMcp);
    expect(comConta.status).toBe("ok");
    expect(comConta.detail).toContain("da conta ativo");

    const semMcp = await checkMcp({}, null, undefined);
    expect(semMcp.status).toBe("ok");
    expect(semMcp.actionTo).toBe("/meu-mcp");
  });

  it("detecta tokens expirando e expirados com ação de renovação em 1 clique", async () => {
    const kvExpiring = makeMemoryKv({
      meta_accounts: JSON.stringify([
        { id: "m1", label: "Página A", expiresAt: new Date(NOW + 4 * DAY_MS).toISOString() },
      ]),
    });
    const expiringCheck = await checkTokens(kvExpiring, NOW);
    expect(expiringCheck.status).toBe("warn");
    expect(expiringCheck.actionTo).toBe("/accounts");
    expect(expiringCheck.detail).toContain("Página A");

    const kvExpired = makeMemoryKv({
      linkedin_accounts: JSON.stringify([
        { id: "l1", label: "LinkedIn Pro", expiresAt: new Date(NOW - DAY_MS).toISOString() },
      ]),
    });
    const expiredCheck = await checkTokens(kvExpired, NOW);
    expect(expiredCheck.status).toBe("down");
    expect(expiredCheck.actionTo).toBe("/accounts");
    expect(expiredCheck.detail).toContain("LinkedIn Pro");
    expect(overallStatus([expiredCheck])).toBe("down");
  });
});
