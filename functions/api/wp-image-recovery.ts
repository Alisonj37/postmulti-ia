import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList } from "../../cf-shared/kvStore";
import { recordHistory } from "../../cf-shared/historyStore";
import {
  getMediaSourceUrl,
  getPost,
  updatePost,
  uploadFeaturedImage,
  type WordPressSite,
} from "../../cf-shared/wordpress";
import { inspectPostImages, replaceImageUrlInHtml } from "../../cf-shared/imageRecovery";

type Env = AcessoEnv;
const SITES_KEY = "wordpress_sites";
const RECOVERY_HISTORY_KEY = "content_studio:image_recovery:v1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

function postIdOf(value: unknown): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new Error("postId inválido.");
  return id;
}

function imageUrlOf(value: unknown): string {
  const raw = String(value || "").trim();
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new Error("imageUrl precisa ser uma URL válida."); }
  if (!["https:", "http:"].includes(parsed.protocol)) throw new Error("imageUrl precisa usar http ou https.");
  return raw;
}

function fileName(title: string, suffix: string): string {
  const slug = title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "imagem";
  return slug.slice(0, 70) + "-" + suffix + ".jpg";
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado." }, 405);

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  try {
    const body = await request.json() as Record<string, unknown>;
    const action = String(body.action || "");
    const siteId = String(body.siteId || "").trim();
    if (!siteId) return json({ error: "siteId é obrigatório." }, 400);
    const sites = await readList<WordPressSite>(kv, SITES_KEY);
    const site = sites.find((item) => item.id === siteId);
    if (!site) return json({ error: "Site WordPress não encontrado." }, 404);
    const postId = postIdOf(body.postId);
    const post = await getPost(site, postId);
    const diagnostic = inspectPostImages({ contentHtml: post.contentRaw, featuredMediaId: post.featuredMediaId });

    if (action === "scan") {
      return json({
        post: { id: post.id, title: post.title, url: post.url, status: post.status, featuredMediaId: post.featuredMediaId },
        diagnostic,
      });
    }

    const imageUrl = imageUrlOf(body.imageUrl);
    if (action === "replace_featured") {
      const mediaId = await uploadFeaturedImage(site, imageUrl, fileName(post.title, "capa"));
      const updated = await updatePost(site, postId, { featuredMediaId: mediaId });
      await recordHistory(kv, RECOVERY_HISTORY_KEY, {
        id: "image-featured-" + Date.now(),
        siteId,
        postId,
        title: post.title,
        action,
        mediaId,
        url: updated.link,
        createdAt: new Date().toISOString(),
      });
      return json({ ok: true, action, mediaId, url: updated.link });
    }

    if (action === "replace_body") {
      const sourceUrl = String(body.sourceUrl || "").trim();
      const target = diagnostic.bodyImages.find((item) => item.src === sourceUrl && item.temporary);
      if (!target) return json({ error: "A imagem escolhida não faz parte das URLs temporárias encontradas neste post." }, 400);
      const mediaId = await uploadFeaturedImage(site, imageUrl, fileName(post.title, "corpo"));
      const localUrl = await getMediaSourceUrl(site, mediaId);
      const content = replaceImageUrlInHtml(post.contentRaw, sourceUrl, localUrl);
      if (content === post.contentRaw) return json({ error: "Não foi possível localizar a imagem no HTML atual do post." }, 409);
      const updated = await updatePost(site, postId, { content });
      await recordHistory(kv, RECOVERY_HISTORY_KEY, {
        id: "image-body-" + Date.now(),
        siteId,
        postId,
        title: post.title,
        action,
        sourceUrl,
        mediaId,
        url: updated.link,
        createdAt: new Date().toISOString(),
      });
      return json({ ok: true, action, mediaId, localUrl, url: updated.link });
    }

    return json({ error: "Ação inválida. Use scan, replace_featured ou replace_body." }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 502);
  }
};
