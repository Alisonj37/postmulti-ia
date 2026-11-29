// Fila de posts agendados para integrações diretas (Instagram, Facebook,
// Stories, LinkedIn e YouTube).
// Route: /api/scheduled-posts   GET | POST | DELETE

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import {
  cancelScheduledDirectPost,
  enqueueScheduledDirectPost,
  listScheduledDirectPosts,
  type ScheduledDirectMediaItem,
  type ScheduledDirectPlatform,
} from "../../cf-shared/scheduledDirectPosts";
import { putBase64ToBucket, type R2Bucket } from "../../cf-shared/mediaStore";
import { readList } from "../../cf-shared/kvStore";
import type { MetaPostType } from "../../cf-shared/metaGraph";

interface Env extends AcessoEnv {
  PMIA_MEDIA?: R2Bucket;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

async function normalizeMedia(
  items: ScheduledDirectMediaItem[] | undefined,
  origin: string,
  bucket?: R2Bucket,
): Promise<ScheduledDirectMediaItem[] | undefined> {
  if (!items || items.length === 0) return undefined;
  return Promise.all(
    items.map(async (item) => {
      const hintedVideo = /#(?:pmia-)?video$/i.test(item.url);
      let url = item.url.replace(/#(?:pmia-)?video$/i, "").trim();
      const type: "image" | "video" =
        item.type || (hintedVideo || /\.(mp4|mov|webm)(\?|$)/i.test(url) ? "video" : "image");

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
            // Mantém a data URL se o bucket não estiver disponível.
          }
        }
      }
      return { url, type };
    }),
  );
}

interface PostBody {
  platform?: ScheduledDirectPlatform;
  accountId?: string;
  accountLabel?: string;
  targets?: ("facebook" | "instagram")[];
  postType?: MetaPostType;
  message?: string;
  title?: string;
  tags?: string[];
  mediaUrls?: ScheduledDirectMediaItem[];
  scheduledAt?: string;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  try {
    if (request.method === "GET") {
      const posts = await listScheduledDirectPosts(kv);
      return json({ ok: true, posts });
    }

    if (request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as PostBody;
      if (!body.platform || !["meta", "linkedin", "youtube"].includes(body.platform)) {
        return json({ error: "Plataforma inválida para agendamento." }, 400);
      }
      if (!body.accountId) {
        return json({ error: "accountId é obrigatório." }, 400);
      }
      if (!body.scheduledAt) {
        return json({ error: "scheduledAt é obrigatório." }, 400);
      }

      // Garante que a conta existe e resolve o nome salvo quando não enviado.
      const storeKey =
        body.platform === "meta"
          ? "meta_accounts"
          : body.platform === "linkedin"
            ? "linkedin_accounts"
            : "youtube_accounts";
      const storedAccounts = await readList<{ id: string; label?: string }>(kv, storeKey);
      const found = storedAccounts.find((a) => a.id === body.accountId);
      if (!found) {
        return json({ error: "Conta não encontrada para agendar." }, 404);
      }

      let origin = "";
      try {
        origin = new URL(request.url).origin;
      } catch {
        origin = "";
      }

      const mediaUrls = await normalizeMedia(body.mediaUrls, origin, env.PMIA_MEDIA);

      const post = await enqueueScheduledDirectPost(kv, {
        platform: body.platform,
        accountId: body.accountId,
        accountLabel: body.accountLabel || found.label || body.platform,
        targets: body.targets,
        postType: body.postType,
        message: body.message || "",
        title: body.title,
        tags: body.tags,
        mediaUrls,
        scheduledAt: body.scheduledAt,
      });

      return json({ ok: true, post }, 201);
    }

    if (request.method === "DELETE") {
      const body = (await request.json().catch(() => ({}))) as { id?: string };
      if (!body.id) return json({ error: "id é obrigatório." }, 400);
      const result = await cancelScheduledDirectPost(kv, body.id);
      return json({ ok: true, ...result });
    }

    return new Response("Method Not Allowed", { status: 405, headers: cors });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Erro ao processar agendamento" }, 400);
  }
};
