// Publishes a video directly to YouTube using a client's own OAuth
// credentials — no Zernio involved. Route: /api/youtube-publish
// Native scheduling: privacyStatus "private" + publishAt.

import { requireSession } from "../../cf-shared/session";
import { publishToYouTube, type YouTubeAccount as YouTubeApiAccount } from "../../cf-shared/youtubeApi";

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

interface StoredYouTubeAccount {
  id: string;
  label: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

const ACCOUNTS_KEY = "youtube_accounts";
const HISTORY_KEY = "youtube_post_history";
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
  videoUrl?: string;
  title?: string;
  description?: string;
  tags?: string[];
  privacyStatus?: "public" | "unlisted" | "private";
  scheduledAt?: string;
}

interface HistoryEntry {
  id: string;
  accountId?: string;
  accountLabel: string;
  title: string;
  scheduledAt?: string;
  videoId?: string;
  url?: string;
  error?: string;
  createdAt: string;
}

async function resolveAccount(env: Env, accountId: string): Promise<StoredYouTubeAccount> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare");
  const blob = await env.PMIA_KV.get(ACCOUNTS_KEY);
  const accounts: StoredYouTubeAccount[] = blob ? JSON.parse(blob) : [];
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta do YouTube não encontrada");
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
  if (!body.videoUrl) return json({ error: "videoUrl é obrigatório" }, 400);
  if (!body.title) return json({ error: "title é obrigatório" }, 400);

  let account: StoredYouTubeAccount;
  try {
    account = await resolveAccount(env, body.accountId);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 404);
  }

  const apiAccount: YouTubeApiAccount = { clientId: account.clientId, clientSecret: account.clientSecret, refreshToken: account.refreshToken };

  try {
    const result = await publishToYouTube(apiAccount, {
      videoUrl: body.videoUrl,
      title: body.title,
      description: body.description,
      tags: body.tags,
      privacyStatus: body.privacyStatus,
      scheduledAt: body.scheduledAt,
    });

    await recordHistory(env, {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: body.accountId,
      accountLabel: account.label,
      title: body.title,
      scheduledAt: body.scheduledAt,
      videoId: result.videoId,
      url: result.url,
      createdAt: new Date().toISOString(),
    });

    return json({ ok: true, videoId: result.videoId, url: result.url });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erro desconhecido";
    await recordHistory(env, {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: body.accountId,
      accountLabel: account.label,
      title: body.title,
      scheduledAt: body.scheduledAt,
      error: message,
      createdAt: new Date().toISOString(),
    });
    return json({ error: message }, 502);
  }
};
