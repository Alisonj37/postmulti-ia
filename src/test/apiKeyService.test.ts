import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { setApiKeyLocal, removeApiKeyLocal, getAllApiKeys } from "../services/apiKeyService";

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

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("setApiKeyLocal", () => {
  it("devolve true e atualiza o cache local quando o servidor aceita", async () => {
    stubFetch(true);
    const ok = await setApiKeyLocal("amazon_associate_tag", "meusite-20");
    expect(ok).toBe(true);
    expect(getAllApiKeys().amazon_associate_tag).toBe("meusite-20");
  });

  it("devolve false quando o servidor recusa — mas o cache local ainda é atualizado", async () => {
    stubFetch(false);
    const ok = await setApiKeyLocal("amazon_associate_tag", "meusite-20");
    expect(ok).toBe(false);
    // A tela deve avisar do problema, mas não perder o que a pessoa digitou.
    expect(getAllApiKeys().amazon_associate_tag).toBe("meusite-20");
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

  it("devolve false quando o servidor não confirma, mesmo removendo do cache local", async () => {
    stubFetch(true);
    await setApiKeyLocal("amazon_associate_tag", "x");
    stubFetch(false);
    const ok = await removeApiKeyLocal("amazon_associate_tag");
    expect(ok).toBe(false);
    expect(getAllApiKeys().amazon_associate_tag).toBeUndefined();
  });
});
