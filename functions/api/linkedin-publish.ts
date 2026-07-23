// Publishes directly to LinkedIn using a client's own access token — no
// Zernio involved. Route: /api/linkedin-publish
// No native scheduling (LinkedIn's API is publish-now only).

import { requireSession } from "../../cf-shared/session";
import { publishToLinkedIn } from "../../cf-shared/linkedinApi";

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

interface StoredLinkedInAccount {
  id: string;
  label: string;
  accessToken: string;
  authorUrn: string;
  obtainedAt?: string;
}

const ACCOUNTS_KEY = "linkedin_accounts";
const HISTORY_KEY = "linkedin_post_history";
const HISTORY_LIMIT = 200;

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

interface PublishBody {
  accountId?: string;
  message?: string;
  mediaUrl?: string;
  mediaType?: "image";
}

interface HistoryEntry {
  id: string;
  accountId?: string;
  accountLabel: string;
  message: string;
  postId?: string;
  error?: string;
  createdAt: string;
}

async function resolveAccount(env: Env, accountId: string): Promise<StoredLinkedInAccount> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare");
  const blob = await env.PMIA_KV.get(ACCOUNTS_KEY);
  const accounts: StoredLinkedInAccount[] = blob ? JSON.parse(blob) : [];
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta do LinkedIn não encontrada");
  return account;
}

async function recordHistory(env: Env, entry: HistoryEntry): Promise<void> {
  if (!env.PMIA_KV) return;
  try {
    const blob = await env.PMIA_KV.get(HISTORY_KEY);
    const list: HistoryEntry[] = blob ? JSON.parse(blob) : [];
    list.unshift(entry);
    await env.PMIA_KV.put(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_LIMIT)));
  } catch {
    /* best-effort */
  }
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const body = (await request.json().catch(() => ({}))) as PublishBody;
  if (!body.accountId) return json({ error: "accountId é obrigatório" }, 400);

  let account: StoredLinkedInAccount;
  try {
    account = await resolveAccount(env, body.accountId);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 404);
  }

  try {
    const result = await publishToLinkedIn({
      accessToken: account.accessToken,
      authorUrn: account.authorUrn,
      message: body.message || "",
      mediaUrl: body.mediaUrl,
      mediaType: body.mediaType,
    });

    await recordHistory(env, {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: body.accountId,
      accountLabel: account.label,
      message: (body.message || "").slice(0, 280),
      postId: result.id,
      createdAt: new Date().toISOString(),
    });

    return json({ ok: true, postId: result.id });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erro desconhecido";
    await recordHistory(env, {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: body.accountId,
      accountLabel: account.label,
      message: (body.message || "").slice(0, 280),
      error: message,
      createdAt: new Date().toISOString(),
    });
    return json({ error: message }, 502);
  }
};
