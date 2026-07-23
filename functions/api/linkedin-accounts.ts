// Direct LinkedIn account store — for clients who already have their own
// LinkedIn Developer app + a 60-day access token for their profile or
// Company Page, and don't use Zernio. Kept fully separate from Zernio.
// Backed by the same Cloudflare KV namespace as the API keys store.
// Session-protected. Route: /api/linkedin-accounts   GET | POST {account} | DELETE {id}

import { requireSession } from "../../cf-shared/session";

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

const KV_KEY = "linkedin_accounts";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

export interface LinkedInAccount {
  id: string;
  label: string;
  accessToken: string;
  authorUrn: string; // "urn:li:person:XXXX" or "urn:li:organization:XXXX"
  obtainedAt?: string; // ISO — used to warn when the 60-day token is due to expire
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

async function readAll(env: Env): Promise<LinkedInAccount[]> {
  if (!env.PMIA_KV) return [];
  const blob = await env.PMIA_KV.get(KV_KEY);
  if (!blob) return [];
  try {
    return JSON.parse(blob) as LinkedInAccount[];
  } catch {
    return [];
  }
}

function mask(value: string): string {
  if (!value || value.length <= 6) return "••••";
  return "••••••••" + value.slice(-4);
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const kvConfigured = !!env.PMIA_KV;

  if (request.method === "GET") {
    const accounts = await readAll(env);
    const masked = accounts.map((a) => ({ ...a, accessToken: mask(a.accessToken) }));
    return json({ kvConfigured, accounts: masked });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as Partial<LinkedInAccount>;
      if (!body.label || !body.authorUrn) {
        return json({ error: "label e authorUrn são obrigatórios" }, 400);
      }
      const accounts = await readAll(env);
      const existing = body.id ? accounts.find((a) => a.id === body.id) : undefined;
      const accessToken = body.accessToken || existing?.accessToken;
      if (!accessToken) return json({ error: "accessToken é obrigatório" }, 400);
      const id = body.id || `li-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      // Refresh obtainedAt whenever a new token is actually provided (skip on a pure metadata edit).
      const obtainedAt = body.accessToken ? new Date().toISOString() : existing?.obtainedAt || new Date().toISOString();
      const account: LinkedInAccount = { id, label: body.label, accessToken, authorUrn: body.authorUrn, obtainedAt };
      const next = [...accounts.filter((a) => a.id !== id), account];
      await env.PMIA_KV!.put(KV_KEY, JSON.stringify(next));
      return json({ ok: true, account: { ...account, accessToken: mask(account.accessToken) } });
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
