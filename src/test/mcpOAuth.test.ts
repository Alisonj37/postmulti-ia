import { describe, it, expect } from "vitest";
import { onRequest, redirectUriValido, type Env } from "../../functions/_middleware";

// ============================================================================
// O OAUTH DO SERVIDOR MCP, PELA PORTA DA FRENTE (onRequest).
//
// Quem tem o código de autorização troca por um token de 90 dias que abre todas
// as ferramentas. Então: o código só pode ir para um destino https (ou
// loopback), o PKCE S256 é obrigatório e a tela de consentimento não pode ser
// emoldurada por outro site.
// ============================================================================

const SEGREDO = "pmia_segredo_de_teste";
const env = { MCP_ACCESS_TOKEN: SEGREDO } as unknown as Env;
const BASE = "https://app.test";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

async function challengeDe(verifier: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  let bin = "";
  for (const b of d) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function chamar(req: Request): Promise<Response> {
  return onRequest({ request: req, env, next: async () => new Response("next", { status: 404 }) });
}

function autorizarPost(campos: Record<string, string>): Promise<Response> {
  const form = new URLSearchParams(campos);
  return chamar(
    new Request(`${BASE}/oauth/authorize`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    }),
  );
}

function trocar(campos: Record<string, string>): Promise<Response> {
  return chamar(
    new Request(`${BASE}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant_type: "authorization_code", ...campos }),
    }),
  );
}

describe("redirectUriValido", () => {
  it("aceita https e http só em loopback", () => {
    expect(redirectUriValido(REDIRECT)).not.toBeNull();
    expect(redirectUriValido("http://localhost:3334/callback")).not.toBeNull();
    expect(redirectUriValido("http://127.0.0.1/cb")).not.toBeNull();
  });

  it("recusa http público, esquemas estranhos e credenciais na URL", () => {
    expect(redirectUriValido("http://atacante.test/cb")).toBeNull();
    expect(redirectUriValido("javascript:alert(1)")).toBeNull();
    expect(redirectUriValido("data:text/html,oi")).toBeNull();
    expect(redirectUriValido("https://user:pw@atacante.test/cb")).toBeNull();
    expect(redirectUriValido("não é url")).toBeNull();
  });
});

describe("/oauth/authorize", () => {
  it("mostra a tela com o destino e sem poder ser emoldurada", async () => {
    const cc = await challengeDe("v".repeat(50));
    const q = new URLSearchParams({ redirect_uri: REDIRECT, code_challenge: cc, code_challenge_method: "S256", state: "x" });
    const res = await chamar(new Request(`${BASE}/oauth/authorize?${q}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(await res.text()).toContain("claude.ai");
  });

  it("escapa os parâmetros ecoados na tela", async () => {
    const cc = await challengeDe("v".repeat(50));
    const q = new URLSearchParams({
      redirect_uri: REDIRECT,
      code_challenge: cc,
      code_challenge_method: "S256",
      state: `"><script>alert(1)</script>`,
    });
    const html = await (await chamar(new Request(`${BASE}/oauth/authorize?${q}`))).text();
    expect(html).not.toContain("<script>alert(1)</script>");
  });

  it("recusa pedido sem PKCE, com PKCE plain ou com destino inseguro", async () => {
    const semPkce = new URLSearchParams({ redirect_uri: REDIRECT });
    expect((await chamar(new Request(`${BASE}/oauth/authorize?${semPkce}`))).status).toBe(400);

    const plain = new URLSearchParams({ redirect_uri: REDIRECT, code_challenge: "abc", code_challenge_method: "plain" });
    expect((await chamar(new Request(`${BASE}/oauth/authorize?${plain}`))).status).toBe(400);

    const inseguro = new URLSearchParams({ redirect_uri: "http://atacante.test/cb", code_challenge: "abc", code_challenge_method: "S256" });
    expect((await chamar(new Request(`${BASE}/oauth/authorize?${inseguro}`))).status).toBe(400);
  });

  it("o POST também valida — não dá para pular a tela montando o formulário à mão", async () => {
    const res = await autorizarPost({ redirect_uri: "http://atacante.test/cb", mcp_token: SEGREDO });
    expect(res.status).toBe(400);
    const semPkce = await autorizarPost({ redirect_uri: REDIRECT, mcp_token: SEGREDO });
    expect(semPkce.status).toBe(400);
  });
});

describe("fluxo completo", () => {
  it("token certo + PKCE certo → access token; verifier errado → recusa", async () => {
    const verifier = "um-verifier-longo-o-bastante-para-o-pkce-0123456789";
    const cc = await challengeDe(verifier);
    const res = await autorizarPost({
      redirect_uri: REDIRECT,
      code_challenge: cc,
      code_challenge_method: "S256",
      state: "abc",
      mcp_token: SEGREDO,
    });
    expect(res.status).toBe(302);
    const destino = new URL(res.headers.get("Location")!);
    expect(destino.origin + destino.pathname).toBe(REDIRECT);
    expect(destino.searchParams.get("state")).toBe("abc");
    const code = destino.searchParams.get("code")!;

    const errado = await trocar({ code, redirect_uri: REDIRECT, code_verifier: "outro" });
    expect(errado.status).toBe(400);

    const semVerifier = await trocar({ code, redirect_uri: REDIRECT });
    expect(semVerifier.status).toBe(400);

    const outroDestino = await trocar({ code, redirect_uri: "https://outro.test/cb", code_verifier: verifier });
    expect(outroDestino.status).toBe(400);

    const ok = await trocar({ code, redirect_uri: REDIRECT, code_verifier: verifier });
    expect(ok.status).toBe(200);
    const corpo = (await ok.json()) as { access_token?: string; token_type?: string };
    expect(corpo.token_type).toBe("Bearer");
    expect(corpo.access_token).toBeTruthy();
  });

  it("token MCP errado não emite código", async () => {
    const cc = await challengeDe("v".repeat(50));
    const res = await autorizarPost({ redirect_uri: REDIRECT, code_challenge: cc, code_challenge_method: "S256", mcp_token: "errado" });
    expect(res.status).toBe(200);
    expect(res.headers.get("Location")).toBeNull();
    expect(await res.text()).toContain("Token inválido");
  });
});
