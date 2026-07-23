// Direct Meta (Facebook/Instagram) account store — for clients who already
// have their own Meta Business Manager set up (App ID, Page ID, Instagram
// Business Account ID, Page Access Token) and don't use Zernio. Kept fully
// separate from the Zernio accounts (late-proxy). Backed by the same
// Cloudflare KV namespace as the API keys store. Session-protected.
// Route: /api/meta-accounts   GET | POST {account} | DELETE {id}

import { requireSession } from "../../cf-shared/session";

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

const KV_KEY = "meta_accounts";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

export interface MetaAccount {
  id: string;
  label: string;
  pageId: string;
  pageAccessToken: string;
  igUserId?: string;
  appId?: string;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

async function readAll(env: Env): Promise<MetaAccount[]> {
  if (!env.PMIA_KV) return [];
  const blob = await env.PMIA_KV.get(KV_KEY);
  if (!blob) return [];
  try {
    return JSON.parse(blob) as MetaAccount[];
  } catch {
    return [];
  }
}

function maskToken(token: string): string {
  if (!token || token.length <= 6) return "••••";
  return "••••••••" + token.slice(-4);
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const kvConfigured = !!env.PMIA_KV;

  if (request.method === "GET") {
    const accounts = await readAll(env);
    // Mask tokens for listing; the full value only round-trips on edit via POST.
    const masked = accounts.map((a) => ({ ...a, pageAccessToken: maskToken(a.pageAccessToken) }));
    return json({ kvConfigured, accounts: masked });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as Partial<MetaAccount>;
      if (!body.label || !body.pageId) {
        return json({ error: "label e pageId são obrigatórios" }, 400);
      }
      const accounts = await readAll(env);
      const existing = body.id ? accounts.find((a) => a.id === body.id) : undefined;
      // Editing: keep the existing token when the field is left blank (the
      // client never receives the real token back, only a masked version).
      const pageAccessToken = body.pageAccessToken || existing?.pageAccessToken;
      if (!pageAccessToken) {
        return json({ error: "pageAccessToken é obrigatório" }, 400);
      }
      const id = body.id || `meta-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const account: MetaAccount = {
        id,
        label: body.label,
        pageId: body.pageId,
        pageAccessToken,
        igUserId: body.igUserId || undefined,
        appId: body.appId || undefined,
      };
      const next = [...accounts.filter((a) => a.id !== id), account];
      await env.PMIA_KV!.put(KV_KEY, JSON.stringify(next));
      return json({ ok: true, account: { ...account, pageAccessToken: maskToken(account.pageAccessToken) } });
    }

    if (request.method === "DELETE") {
      const body = (await request.json()) as { id?: string };
      const accounts = await readAll(env);
      const next = accounts.filter((a) => a.id !== body.id);
      await env.PMIA_KV!.put(KV_KEY, JSON.stringify(next));
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }

  return json({ error: "Método não suportado" }, 405);
};
