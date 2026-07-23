// Publishes directly to Meta's Graph API (Facebook Page + Instagram Business
// Account) using a client's own Page Access Token — no Zernio involved.
// For clients who already run their own Meta Business Manager.
// Route: /api/meta-publish
//
// Facebook: supports native scheduling (scheduled_publish_time).
// Instagram: the Graph API has NO scheduling — publish_now only. Video
// containers are processed async, so we poll status before publishing.

import { requireSession } from "../../cf-shared/session";
import { publishToMetaTargets, type MetaPublishBody } from "../../cf-shared/metaGraph";

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

interface StoredMetaAccount {
  id: string;
  label: string;
  pageId: string;
  pageAccessToken: string;
  igUserId?: string;
  appId?: string;
}

const KV_KEY = "meta_accounts";
const HISTORY_KEY = "meta_post_history";
const HISTORY_LIMIT = 200;

interface HistoryEntry {
  id: string;
  accountId?: string;
  accountLabel: string;
  message: string;
  targets: ("facebook" | "instagram")[];
  mediaType?: "image" | "video";
  scheduledAt?: string;
  success: Record<string, boolean>;
  errors?: Record<string, string>;
  createdAt: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

interface PublishBody extends MetaPublishBody {
  accountId?: string;
  targets?: ("facebook" | "instagram")[];
}

async function resolveAccount(env: Env, accountId: string): Promise<StoredMetaAccount> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare");
  const blob = await env.PMIA_KV.get(KV_KEY);
  const accounts: StoredMetaAccount[] = blob ? JSON.parse(blob) : [];
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta Meta não encontrada");
  return account;
}

// Best-effort: a history write failure should never break the publish response.
async function recordHistory(env: Env, entry: HistoryEntry): Promise<void> {
  if (!env.PMIA_KV) return;
  try {
    const blob = await env.PMIA_KV.get(HISTORY_KEY);
    const list: HistoryEntry[] = blob ? JSON.parse(blob) : [];
    list.unshift(entry);
    await env.PMIA_KV.put(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_LIMIT)));
  } catch {
    /* history is a nice-to-have, never block the publish */
  }
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const body = (await request.json()) as PublishBody;
    let accountLabel = "Manual";

    if (body.accountId) {
      const account = await resolveAccount(env, body.accountId);
      body.pageId = account.pageId;
      body.pageAccessToken = account.pageAccessToken;
      body.igUserId = account.igUserId;
      accountLabel = account.label;
    }

    if (!body.pageAccessToken) return json({ error: "Selecione uma conta Meta (ou informe o pageAccessToken)" }, 400);
    const targets = body.targets && body.targets.length > 0 ? body.targets : ["facebook"];

    const { results, errors } = await publishToMetaTargets(body, targets);

    const hasResults = Object.keys(results).length > 0;
    const hasErrors = Object.keys(errors).length > 0;

    await recordHistory(env, {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: body.accountId,
      accountLabel,
      message: (body.message || "").slice(0, 280),
      targets,
      mediaType: body.mediaType,
      scheduledAt: body.scheduledAt,
      success: Object.fromEntries(targets.map((t) => [t, !!results[t]])),
      errors: hasErrors ? errors : undefined,
      createdAt: new Date().toISOString(),
    });

    return json({ ok: hasResults, results, errors: hasErrors ? errors : undefined }, hasResults || !hasErrors ? 200 : 502);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
