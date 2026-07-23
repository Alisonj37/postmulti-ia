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

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const body = (await request.json()) as PublishBody;

    if (body.accountId) {
      const account = await resolveAccount(env, body.accountId);
      body.pageId = account.pageId;
      body.pageAccessToken = account.pageAccessToken;
      body.igUserId = account.igUserId;
    }

    if (!body.pageAccessToken) return json({ error: "Selecione uma conta Meta (ou informe o pageAccessToken)" }, 400);
    const targets = body.targets && body.targets.length > 0 ? body.targets : ["facebook"];

    const { results, errors } = await publishToMetaTargets(body, targets);

    const hasResults = Object.keys(results).length > 0;
    const hasErrors = Object.keys(errors).length > 0;
    return json({ ok: hasResults, results, errors: hasErrors ? errors : undefined }, hasResults || !hasErrors ? 200 : 502);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
