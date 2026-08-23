import { describe, it, expect, vi, afterEach } from "vitest";
import {
  META_OAUTH_SCOPES,
  buildAuthorizeUrl,
  exchangeCodeForUserToken,
  exchangeForLongLivedToken,
  fetchManagedPages,
} from "../../cf-shared/metaOAuth";

/** fetch falso roteado por trecho da URL — todas as chamadas daqui são GET com query string, sem corpo. */
function stubFetch(routes: { match: string; body: unknown; ok?: boolean; status?: number }[]) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = String(input);
      calls.push(url);
      const route = routes.find((r) => url.includes(r.match));
      if (!route) throw new Error(`rota não simulada: ${url}`);
      return { ok: route.ok ?? true, status: route.status ?? 200, json: async () => route.body };
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("buildAuthorizeUrl", () => {
  const base = { appId: "123456", redirectUri: "https://app.exemplo/meta-business", state: "abc" };

  it("monta a URL de login com os campos que a Meta exige", () => {
    const url = new URL(buildAuthorizeUrl(base));
    expect(url.origin + url.pathname).toBe("https://www.facebook.com/v21.0/dialog/oauth");
    expect(url.searchParams.get("client_id")).toBe("123456");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("redirect_uri")).toBe(base.redirectUri);
  });

  it("pede todas as permissões de publicar e ler Facebook e Instagram", () => {
    const scope = new URL(buildAuthorizeUrl(base)).searchParams.get("scope") || "";
    for (const s of META_OAUTH_SCOPES) expect(scope).toContain(s);
  });

  it("leva o state — é o que impede um retorno forjado", () => {
    expect(new URL(buildAuthorizeUrl(base)).searchParams.get("state")).toBe("abc");
    expect(() => buildAuthorizeUrl({ ...base, state: "" })).toThrow(/state/i);
  });

  it("sem App ID ou redirect, erra antes de mandar o usuário para lugar nenhum", () => {
    expect(() => buildAuthorizeUrl({ ...base, appId: "" })).toThrow(/App ID/i);
    expect(() => buildAuthorizeUrl({ ...base, redirectUri: "" })).toThrow(/redirecionamento/i);
  });
});

describe("exchangeCodeForUserToken", () => {
  it("troca o código pelo token de usuário de curto prazo", async () => {
    const calls = stubFetch([{ match: "oauth/access_token", body: { access_token: "short-tok", expires_in: 5400 } }]);
    const r = await exchangeCodeForUserToken("app1", "secret1", "code1", "https://app.exemplo/meta-business");
    expect(r).toEqual({ accessToken: "short-tok", expiresInSec: 5400 });
    expect(calls[0]).toContain("client_id=app1");
    expect(calls[0]).toContain("client_secret=secret1");
    expect(calls[0]).toContain("code=code1");
  });

  it("erro da Meta vira mensagem, não um objeto cru", async () => {
    stubFetch([{ match: "oauth/access_token", body: { error: { message: "Código de autorização inválido." } } }]);
    await expect(exchangeCodeForUserToken("app1", "secret1", "code-ruim", "https://x")).rejects.toThrow(/inválido/i);
  });

  it("appId/appSecret ausentes erram antes de chamar a Meta", async () => {
    const calls = stubFetch([{ match: "oauth/access_token", body: {} }]);
    await expect(exchangeCodeForUserToken("", "secret1", "code1", "https://x")).rejects.toThrow(/App ID e App Secret/i);
    expect(calls).toHaveLength(0);
  });
});

describe("exchangeForLongLivedToken", () => {
  it("troca o token curto por um de longa duração", async () => {
    const calls = stubFetch([{ match: "oauth/access_token", body: { access_token: "long-tok", expires_in: 5184000 } }]);
    const r = await exchangeForLongLivedToken("app1", "secret1", "short-tok");
    expect(r).toEqual({ accessToken: "long-tok", expiresInSec: 5184000 });
    expect(calls[0]).toContain("grant_type=fb_exchange_token");
    expect(calls[0]).toContain("fb_exchange_token=short-tok");
  });
});

describe("fetchManagedPages", () => {
  it("devolve cada Página com o próprio token e a conta do Instagram vinculada, numa chamada só", async () => {
    const calls = stubFetch([
      {
        match: "me/accounts",
        body: {
          data: [
            { id: "111", name: "Loja A", access_token: "page-tok-a", instagram_business_account: { id: "ig111", username: "loja_a" } },
            { id: "222", name: "Loja B", access_token: "page-tok-b" },
          ],
        },
      },
    ]);
    const pages = await fetchManagedPages("user-tok");
    expect(calls).toHaveLength(1); // uma chamada só — sem N+1 pra descobrir o Instagram de cada Página
    expect(pages).toEqual([
      { pageId: "111", pageName: "Loja A", pageAccessToken: "page-tok-a", igUserId: "ig111", igUsername: "loja_a" },
      { pageId: "222", pageName: "Loja B", pageAccessToken: "page-tok-b", igUserId: undefined, igUsername: undefined },
    ]);
  });

  it("nenhuma Página autorizada devolve lista vazia, não erro", async () => {
    stubFetch([{ match: "me/accounts", body: { data: [] } }]);
    expect(await fetchManagedPages("user-tok")).toEqual([]);
  });

  it("erro da Meta (token revogado, por exemplo) vira mensagem legível", async () => {
    stubFetch([{ match: "me/accounts", body: { error: { message: "Session has expired." } } }]);
    await expect(fetchManagedPages("user-tok-velho")).rejects.toThrow(/expired/i);
  });
});
