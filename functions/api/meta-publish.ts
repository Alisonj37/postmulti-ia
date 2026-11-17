// Publishes directly to Meta's Graph API (Facebook Page + Instagram Business
// Account) using a client's own Page Access Token — no Zernio involved.
// For clients who already run their own Meta Business Manager.
// Route: /api/meta-publish
//
// Facebook: supports native scheduling (scheduled_publish_time).
// Instagram: the Graph API has NO scheduling — publish_now only. Video
// containers are processed async, so we poll status before publishing.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { publishToMetaTargets, type MetaPublishBody, type MetaPostType } from "../../cf-shared/metaGraph";
import { readList, type KVNamespace } from "../../cf-shared/kvStore";
import { contarPublicacao, recusaDePublicacao } from "../../cf-shared/travaDeLimite";
import { type Rede } from "../../cf-shared/limitesDoPlano";
import { recordHistory as appendHistory } from "../../cf-shared/historyStore";
import { putBase64ToBucket, type R2Bucket } from "../../cf-shared/mediaStore";

/** O KV já no escopo da conta — é o que estas funções auxiliares recebem. */
type KVDoPedido =
  | {
      get(key: string): Promise<string | null>;
      put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
    }
  | undefined;

interface Env extends AcessoEnv {
  PMIA_MEDIA?: R2Bucket;
}

async function normalizeMediaItem(
  rawUrl: string,
  rawType: "image" | "video" | undefined,
  origin: string,
  bucket?: R2Bucket,
): Promise<{ url: string; type: "image" | "video" }> {
  const hintedVideo = /#(?:pmia-)?video$/i.test(rawUrl);
  let url = rawUrl.replace(/#(?:pmia-)?video$/i, "").trim();
  const inferredVideo = hintedVideo || /\.(mp4|mov|webm)(\?|$)/i.test(url) || url.startsWith("data:video/");
  const type: "image" | "video" = rawType || (inferredVideo ? "video" : "image");

  if (url.startsWith("/") && origin) {
    url = `${origin.replace(/\/$/, "")}${url}`;
  } else if (url.startsWith("data:") && bucket && origin) {
    const match = /^data:([^;,]+)?;base64,(.+)$/i.exec(url);
    if (match) {
      const mime = match[1] || (type === "video" ? "video/mp4" : "image/png");
      try {
        const stored = await putBase64ToBucket(bucket, match[2], mime, origin);
        url = stored.url;
      } catch {
        // Se falhar ao gravar no R2, mantém a data URL para o fallback direto no Facebook.
      }
    }
  }
  return { url, type };
}

interface StoredMetaAccount {
  id: string;
  label: string;
  pageId: string;
  pageAccessToken: string;
  igAccessToken?: string;
  igUserId?: string;
  appId?: string;
}

const KV_KEY = "meta_accounts";
const HISTORY_KEY = "meta_post_history";

interface HistoryEntry {
  id: string;
  accountId?: string;
  accountLabel: string;
  message: string;
  targets: ("facebook" | "instagram")[];
  mediaType?: "image" | "video";
  /** Formato realmente usado (feed/reel/story) — sem isto o histórico não distingue um Story de um post de feed. */
  postType?: MetaPostType;
  /** Provedor usado. Esta rota é sempre "meta"; fica explícito para o histórico não depender de adivinhação. */
  provider?: "meta" | "zernio";
  /** URLs publicadas, para permitir tentar de novo só o destino que falhou sem remontar o post. */
  mediaUrls?: { url: string; type: "image" | "video" }[];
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

async function resolveAccount(kv: KVDoPedido, accountId: string): Promise<StoredMetaAccount> {
  if (!kv) throw new Error("Armazenamento (KV) não configurado no Cloudflare");
  const accounts = await readList<StoredMetaAccount>(kv, KV_KEY);
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta Meta não encontrada");
  return account;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // A publicação usa as contas e o histórico do cliente.
  const kv = kvDoPedido(env, identidade);

  try {
    const body = (await request.json()) as PublishBody;
    let accountLabel = "Manual";

    if (body.accountId) {
      const account = await resolveAccount(kv, body.accountId);
      body.pageId = account.pageId;
      body.pageAccessToken = account.pageAccessToken;
      body.igUserId = account.igUserId;
      body.igAccessToken = account.igAccessToken;
      accountLabel = account.label;
      // Vai junto para a mensagem de erro poder nomear a página a reconectar.
      body.label = account.label;
    }

    if (!body.pageAccessToken) return json({ error: "Selecione uma conta Meta (ou informe o pageAccessToken)" }, 400);
    // O padrão precisa do tipo: sem ele o TypeScript infere string[] e a lista
    // deixa de casar com os dois destinos que a Meta aceita.
    const targets: ("facebook" | "instagram")[] =
      body.targets && body.targets.length > 0 ? body.targets : ["facebook"];

    const recusa = await recusaDePublicacao(kv, identidade, targets);
    if (recusa) return recusa;

    let origin = "";
    try {
      origin = new URL(request.url).origin;
    } catch {
      origin = "";
    }
    if (body.mediaUrls && body.mediaUrls.length > 0) {
      body.mediaUrls = await Promise.all(
        body.mediaUrls.map((m) => normalizeMediaItem(m.url, m.type, origin, env.PMIA_MEDIA)),
      );
    }
    if (body.mediaUrl) {
      const normalized = await normalizeMediaItem(body.mediaUrl, body.mediaType, origin, env.PMIA_MEDIA);
      body.mediaUrl = normalized.url;
      body.mediaType = normalized.type;
    }

    const { results, errors } = await publishToMetaTargets(body, targets);

    // Só os destinos que de fato receberam a peça. O alvo que a Meta recusou
    // não gastou nada do cliente.
    await contarPublicacao(kv, identidade, Object.keys(results) as Rede[]);

    const hasResults = Object.keys(results).length > 0;
    const hasErrors = Object.keys(errors).length > 0;

    await appendHistory(kv, HISTORY_KEY, {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: body.accountId,
      accountLabel,
      message: (body.message || "").slice(0, 280),
      targets,
      mediaType: body.mediaType,
      postType: body.postType ?? "feed",
      provider: "meta",
      mediaUrls: body.mediaUrls ?? (body.mediaUrl ? [{ url: body.mediaUrl, type: body.mediaType ?? "image" }] : undefined),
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
