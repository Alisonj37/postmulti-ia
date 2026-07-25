// Direct YouTube account store — for clients who already have their own
// Google Cloud OAuth Client (Client ID/Secret) + a refresh token authorized
// for their channel, and don't use Zernio. Kept fully separate from Zernio.
// Backed by the same Cloudflare KV namespace as the API keys store.
// Session-protected. Route: /api/youtube-accounts   GET | POST {account} | DELETE {id}

import { requireSession } from "../../cf-shared/session";
import { filterAccountsByProfile, loadAssignments, resolveProfileId } from "../../cf-shared/profiles";
import { readList, writeList, removeById, maskSecret, resolveSecret, type KVNamespace } from "../../cf-shared/kvStore";

interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

const KV_KEY = "youtube_accounts";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

export interface YouTubeAccount {
  id: string;
  label: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const kvConfigured = !!env.PMIA_KV;

  if (request.method === "GET") {
    const all = await readList<YouTubeAccount>(env.PMIA_KV, KV_KEY);
    // Narrow to the selected profile; "all"/unset passes everything through.
    const profileId = await resolveProfileId(env.PMIA_KV, new URL(request.url).searchParams.get("profile_id"));
    const assignments = await loadAssignments(env.PMIA_KV);
    const accounts = filterAccountsByProfile(all, "youtube", (a) => a.id, profileId, assignments);
    const masked = accounts.map((a) => ({ ...a, clientSecret: maskSecret(a.clientSecret), refreshToken: maskSecret(a.refreshToken) }));
    return json({ kvConfigured, accounts: masked, profileId });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as Partial<YouTubeAccount>;
      if (!body.label || !body.clientId) {
        return json({ error: "label e clientId são obrigatórios" }, 400);
      }
      const accounts = await readList<YouTubeAccount>(env.PMIA_KV, KV_KEY);
      const existing = body.id ? accounts.find((a) => a.id === body.id) : undefined;
      const clientSecret = resolveSecret(body.clientSecret, existing?.clientSecret);
      const refreshToken = resolveSecret(body.refreshToken, existing?.refreshToken);
      if (!clientSecret || !refreshToken) {
        return json({ error: "clientSecret e refreshToken são obrigatórios" }, 400);
      }

      const id = body.id || `yt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const account: YouTubeAccount = { id, label: body.label, clientId: body.clientId, clientSecret, refreshToken };
      await writeList(env.PMIA_KV!, KV_KEY, [...accounts.filter((a) => a.id !== id), account]);
      return json({ ok: true, account: { ...account, clientSecret: maskSecret(account.clientSecret), refreshToken: maskSecret(account.refreshToken) } });
    }

    if (request.method === "DELETE") {
      const body = (await request.json()) as { id?: string };
      await removeById<YouTubeAccount>(env.PMIA_KV, KV_KEY, body.id || "");
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }

  return json({ error: "Método não suportado" }, 405);
};
