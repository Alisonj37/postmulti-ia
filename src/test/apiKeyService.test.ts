import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { setApiKeyLocal, removeApiKeyLocal, getAllApiKeys, invalidateApiKeyCache } from "../services/apiKeyService";

/**
 * setApiKeyLocal/removeApiKeyLocal precisam dizer se a gravação no SERVIDOR
 * deu certo, não só na cópia local — foi um POST que falhou em silêncio (sem
 * ninguém saber) que fez a tag de afiliado da Amazon "sumir": salva no
 * navegador, nunca chegou ao KV que create_article lê.
 */
function stubFetch(ok: boolean, throwError = false) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (throwError) throw new Error("rede fora do ar");
      return { ok, status: ok ? 200 : 500, json: async () => ({}) };
    }),
  );
}

beforeEach(() => invalidateApiKeyCache());
afterEach(() => vi.unstubAllGlobals());

describe("setApiKeyLocal", () => {
  it("devolve true e guarda somente a indicação mascarada quando o servidor aceita", async () => {
    stubFetch(true);
    const ok = await setApiKeyLocal("amazon_associate_tag", "meusite-20");
    expect(ok).toBe(true);
    expect(getAllApiKeys().amazon_associate_tag).toBe("__configured_on_server__");
  });

  it("devolve false e não guarda a chave quando o servidor recusa", async () => {
    stubFetch(false);
    const ok = await setApiKeyLocal("amazon_associate_tag", "meusite-20");
    expect(ok).toBe(false);
    expect(getAllApiKeys().amazon_associate_tag).toBeUndefined();
  });

  it("devolve false (não lança) quando a rede falha", async () => {
    stubFetch(true, true);
    await expect(setApiKeyLocal("amazon_associate_tag", "meusite-20")).resolves.toBe(false);
  });
});

describe("removeApiKeyLocal", () => {
  it("devolve true quando o servidor confirma a remoção", async () => {
    stubFetch(true);
    await setApiKeyLocal("amazon_associate_tag", "x");
    stubFetch(true);
    const ok = await removeApiKeyLocal("amazon_associate_tag");
    expect(ok).toBe(true);
    expect(getAllApiKeys().amazon_associate_tag).toBeUndefined();
  });

  it("devolve false e mantém o estado quando o servidor não confirma a remoção", async () => {
    stubFetch(true);
    await setApiKeyLocal("amazon_associate_tag", "x");
    stubFetch(false);
    const ok = await removeApiKeyLocal("amazon_associate_tag");
    expect(ok).toBe(false);
    expect(getAllApiKeys().amazon_associate_tag).toBe("__configured_on_server__");
  });
});
