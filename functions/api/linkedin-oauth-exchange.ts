// Exchanges a LinkedIn OAuth authorization code for an access token, starts
// OAuth using stored app credentials, and supports 1-click refresh (either
// via refresh_token when available, or returning the OAuth authorization URL).
// Route: /api/linkedin-oauth-exchange

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { maskSecret, readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import { fetchWithTimeout } from "../../cf-shared/timeout";
import { KV_KEY as LINKEDIN_ACCOUNTS_KEY, type LinkedInAccount } from "./linkedin-accounts";

type Env = AcessoEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

async function readApiKeys(kv: KVNamespace | undefined): Promise<Record<string, string>> {
  if (!kv) return {};
  try {
    const raw = await kv.get("api_keys");
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

async function saveLinkedInAppCreds(kv: KVNamespace | undefined, clientId: string, clientSecret: string): Promise<void> {
  if (!kv || !clientId || !clientSecret) return;
  try {
    const current = await readApiKeys(kv);
    if (current.linkedin_client_id === clientId && current.linkedin_client_secret === clientSecret) return;
    await kv.put(
      "api_keys",
      JSON.stringify({
        ...current,
        linkedin_client_id: clientId,
        linkedin_client_secret: clientSecret,
      }),
    );
  } catch {
    /* best effort */
  }
}

function buildLinkedInAuthUrl(clientId: string, redirectUri: string, postAsOrg: boolean, state: string): string {
  const scope = postAsOrg ? "openid profile w_organization_social" : "openid profile w_member_social";
  return `https://www.linkedin.com/oauth/v2/authorization?${new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    state,
  }).toString()}`;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);

  const kv = kvDoPedido(env, identidade);

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    code?: string;
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
    accountId?: string;
    postAsOrg?: boolean;
  };

  const keys = await readApiKeys(kv);
  const resolvedClientId = (body.clientId || keys.linkedin_client_id || "").trim();
  const resolvedClientSecret = (body.clientSecret || keys.linkedin_client_secret || "").trim();

  // 1) Iniciar fluxo OAuth em 1 clique usando credenciais já salvas no cofre
  if (body.action === "start") {
    if (!resolvedClientId || !resolvedClientSecret) {
      return json({ error: "Preencha o Client ID e Client Secret do LinkedIn ao menos uma vez para habilitar a renovação em 1 clique." }, 400);
    }
    if (!body.redirectUri) return json({ error: "redirectUri é obrigatório" }, 400);
    await saveLinkedInAppCreds(kv, resolvedClientId, resolvedClientSecret);
    const state = crypto.randomUUID();
    const url = buildLinkedInAuthUrl(resolvedClientId, body.redirectUri, Boolean(body.postAsOrg), state);
    return json({ ok: true, url, state });
  }

  // 2) Renovar token de conta existente (via refresh_token se existir, ou OAuth URL em 1 clique)
  if (body.action === "refresh") {
    if (!kv) return json({ error: "Armazenamento (KV) não configurado" }, 503);
    if (!body.accountId) return json({ error: "accountId é obrigatório" }, 400);
    const accounts = await readList<LinkedInAccount>(kv, LINKEDIN_ACCOUNTS_KEY);
    const existing = accounts.find((a) => a.id === body.accountId);
    if (!existing) return json({ error: "Conta do LinkedIn não encontrada" }, 404);

    if (existing.refreshToken && resolvedClientId && resolvedClientSecret) {
      const tokenRes = await fetchWithTimeout("https://www.linkedin.com/oauth/v2/accessToken", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: existing.refreshToken,
          client_id: resolvedClientId,
          client_secret: resolvedClientSecret,
        }),
      });
      const tokenData = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
        refresh_token?: string;
      };
      if (tokenRes.ok && tokenData.access_token) {
        const nowIso = new Date().toISOString();
        const expiresAt = new Date(Date.now() + (tokenData.expires_in || 60 * 86_400) * 1000).toISOString();
        const updated: LinkedInAccount = {
          ...existing,
          accessToken: tokenData.access_token,
          refreshToken: tokenData.refresh_token || existing.refreshToken,
          obtainedAt: nowIso,
          expiresAt,
          connectionSource: "oauth",
        };
        await writeList(kv, LINKEDIN_ACCOUNTS_KEY, [...accounts.filter((a) => a.id !== existing.id), updated]);
        return json({
          ok: true,
          refreshed: true,
          method: "refresh_token",
          account: {
            ...updated,
            accessToken: maskSecret(updated.accessToken),
            hasRefreshToken: Boolean(updated.refreshToken),
          },
        });
      }
    }

    if (resolvedClientId && resolvedClientSecret && body.redirectUri) {
      const state = crypto.randomUUID();
      const postAsOrg = existing.postAsOrg ?? existing.authorUrn.startsWith("urn:li:organization:");
      const url = buildLinkedInAuthUrl(resolvedClientId, body.redirectUri, postAsOrg, state);
      return json({ ok: true, refreshed: false, needsOAuth: true, url, state, postAsOrg });
    }

    return json({
      ok: false,
      needsCredentials: true,
      error: "Informe o Client ID e Client Secret na página LinkedIn Direto uma vez para ativar a renovação em 1 clique.",
    }, 400);
  }

  // 3) Trocar ?code= por accessToken (+ opcionalmente salvar credenciais & atualizar conta existente)
  if (!body.code || !resolvedClientId || !resolvedClientSecret || !body.redirectUri) {
    return json({ error: "code, clientId, clientSecret e redirectUri são obrigatórios" }, 400);
  }

  await saveLinkedInAppCreds(kv, resolvedClientId, resolvedClientSecret);

  const tokenRes = await fetchWithTimeout("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: body.code,
      client_id: resolvedClientId,
      client_secret: resolvedClientSecret,
      redirect_uri: body.redirectUri,
    }),
  });
  const tokenData = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!tokenRes.ok || !tokenData.access_token) {
    return json({ error: tokenData.error_description || tokenData.error || `Erro ao trocar código por token: ${tokenRes.status}` }, 400);
  }

  const userRes = await fetchWithTimeout("https://api.linkedin.com/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const userData = (await userRes.json().catch(() => ({}))) as { sub?: string; name?: string };
  const personUrn = userRes.ok && userData.sub ? `urn:li:person:${userData.sub}` : null;
  const expiresIn = tokenData.expires_in;
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + (expiresIn || 60 * 86_400) * 1000).toISOString();

  // Se veio accountId (renovação em 1 clique), já atualiza o token direto no KV sem perder o rótulo nem duplicar!
  let updatedAccount: Record<string, unknown> | undefined;
  if (body.accountId && kv) {
    const accounts = await readList<LinkedInAccount>(kv, LINKEDIN_ACCOUNTS_KEY);
    const existing = accounts.find((a) => a.id === body.accountId);
    if (existing) {
      const updated: LinkedInAccount = {
        ...existing,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token || existing.refreshToken,
        obtainedAt: nowIso,
        expiresAt,
        connectionSource: "oauth",
      };
      await writeList(kv, LINKEDIN_ACCOUNTS_KEY, [...accounts.filter((a) => a.id !== existing.id), updated]);
      updatedAccount = {
        ...updated,
        accessToken: maskSecret(updated.accessToken),
        hasRefreshToken: Boolean(updated.refreshToken),
      };
    }
  }

  return json({
    ok: true,
    accessToken: tokenData.access_token,
    expiresIn,
    expiresAt,
    refreshToken: tokenData.refresh_token,
    personUrn,
    suggestedName: userData.name || undefined,
    updatedAccount,
  });
};
