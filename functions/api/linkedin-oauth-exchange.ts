// Exchanges a LinkedIn OAuth authorization code for an access token, and
// resolves the member's URN — the server-side half of the in-app "Conectar
// com LinkedIn" flow (the browser builds the LinkedIn authorize URL and
// redirects back to this same app with ?code=..., which the LinkedIn Direto
// page then posts here). Session-protected. Route: /api/linkedin-oauth-exchange

import { requireSession } from "../../cf-shared/session";

interface Env {
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const body = (await request.json().catch(() => ({}))) as {
    code?: string;
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
  };
  if (!body.code || !body.clientId || !body.clientSecret || !body.redirectUri) {
    return json({ error: "code, clientId, clientSecret e redirectUri são obrigatórios" }, 400);
  }

  const tokenRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: body.code,
      client_id: body.clientId,
      client_secret: body.clientSecret,
      redirect_uri: body.redirectUri,
    }),
  });
  const tokenData = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!tokenRes.ok || !tokenData.access_token) {
    return json({ error: tokenData.error_description || tokenData.error || `Erro ao trocar código por token: ${tokenRes.status}` }, 400);
  }

  const userRes = await fetch("https://api.linkedin.com/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const userData = (await userRes.json().catch(() => ({}))) as { sub?: string };
  if (!userRes.ok || !userData.sub) {
    // Token was obtained but we couldn't resolve the person URN — let the
    // caller fall back to entering it manually rather than losing the token.
    return json({ ok: true, accessToken: tokenData.access_token, expiresIn: tokenData.expires_in, personUrn: null });
  }

  return json({ ok: true, accessToken: tokenData.access_token, expiresIn: tokenData.expires_in, personUrn: `urn:li:person:${userData.sub}` });
};
