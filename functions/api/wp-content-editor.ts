import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList } from "../../cf-shared/kvStore";
import { evaluateContentQuality } from "../../cf-shared/contentQuality";
import {
  ARTICLE_REVISIONS_KEY,
  sanitizeArticleHtml,
  type ArticleRevisionRecord,
} from "../../cf-shared/articleRevision";
import { buildSeoMeta, RANK_MATH_KEYS, YOAST_KEYS } from "../../cf-shared/seoMeta";
import {
  createPost,
  getPost,
  updatePost,
  type WordPressSite,
  type WpPostStatus,
} from "../../cf-shared/wordpress";

type Env = AcessoEnv;
const SITES_KEY = "wordpress_sites";
const MAX_REVISIONS = 100;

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

function plain(value: unknown, max: number): string {
  return String(value || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function stringMeta(meta: Record<string, unknown> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  Object.entries(meta || {}).forEach(([key, value]) => {
    if (typeof value === "string" || typeof value === "number") result[key] = String(value);
  });
  return result;
}

function seoFromMeta(meta: Record<string, unknown> | undefined) {
  const value = (rank: string, yoast: string) => String(meta?.[rank] || meta?.[yoast] || "");
  return {
    metaTitle: value(RANK_MATH_KEYS.title, YOAST_KEYS.title),
    metaDescription: value(RANK_MATH_KEYS.description, YOAST_KEYS.description),
    focusKeyword: value(RANK_MATH_KEYS.focusKeyword, YOAST_KEYS.focusKeyword),
    canonicalUrl: value(RANK_MATH_KEYS.canonical, YOAST_KEYS.canonical),
  };
}

function statusOf(value: string): WpPostStatus {
  return ["draft", "publish", "future", "pending", "private"].includes(value) ? value as WpPostStatus : "draft";
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado." }, 405);
  const identity = await identificar(request, env);
  if (!identity) return json({ error: "Não autorizado — faça login" }, 401);
  const kv = kvDoPedido(env, identity);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  try {
    const body = await request.json() as Record<string, unknown>;
    const action = String(body.action || "");
    const siteId = String(body.siteId || "").trim();
    const sites = await readList<WordPressSite>(kv, SITES_KEY);
    const site = sites.find((item) => item.id === siteId);
    if (!site) return json({ error: "Site WordPress não encontrado nesta conta." }, 404);
    const revisions = await readList<ArticleRevisionRecord>(kv, ARTICLE_REVISIONS_KEY);

    if (action === "rollback") {
      const revisionId = String(body.revisionId || "");
      const revision = revisions.find((item) => item.id === revisionId && item.siteId === siteId);
      if (!revision) return json({ error: "Revisão não encontrada nesta conta." }, 404);
      const result = await updatePost(site, revision.postId, {
        title: revision.original.title,
        content: revision.original.content,
        excerpt: revision.original.excerpt,
        status: statusOf(revision.original.status),
        categoryIds: revision.original.categories,
        tagIds: revision.original.tags,
        featuredMediaId: revision.original.featuredMediaId,
        meta: revision.original.meta,
      });
      return json({ ok: true, action, postId: revision.postId, url: result.link, status: result.status });
    }

    const postId = postIdOf(body.postId);
    const post = await getPost(site, postId);

    if (action === "load") {
      const relatedRevisions = revisions
        .filter((item) => item.siteId === siteId && item.postId === postId)
        .slice(0, 10)
        .map((item) => ({ id: item.id, reason: item.reason, createdAt: item.createdAt }));
      return json({
        post: {
          id: post.id,
          title: post.title,
          url: post.url,
          status: post.status,
          excerpt: post.excerptRaw,
          bodyHtml: post.contentRaw,
          seo: seoFromMeta(post.meta),
        },
        revisions: relatedRevisions,
      });
    }

    if (action !== "save") return json({ error: "Ação inválida. Use load, save ou rollback." }, 400);

    const title = plain(body.title, 180);
    const excerpt = plain(body.excerpt, 500);
    const bodyHtml = sanitizeArticleHtml(String(body.bodyHtml || ""));
    const metaTitle = plain(body.metaTitle, 60);
    const metaDescription = plain(body.metaDescription, 155);
    const focusKeyword = plain(body.focusKeyword, 180);
    const canonicalUrl = plain(body.canonicalUrl, 500);
    const quality = evaluateContentQuality({
      mode: "article",
      experience: "research",
      title,
      metaTitle,
      metaDescription,
      focusKeyword,
      bodyHtml,
      sourceMaterial: String(body.sourceMaterial || ""),
    });
    if (quality.blockers.length) return json({ error: "A revisão foi bloqueada pelo controle de qualidade.", quality }, 422);

    const meta = buildSeoMeta({ metaTitle, metaDescription, focusKeyword, canonicalUrl });
    const mode = String(body.saveMode || "draft_copy");
    if (mode === "draft_copy") {
      const copy = await createPost(site, {
        title: title + " — revisão",
        content: bodyHtml,
        excerpt,
        status: "draft",
        categoryIds: post.categories,
        tagIds: post.tags,
        featuredMediaId: post.featuredMediaId,
        meta,
      });
      return json({ ok: true, action: "draft_copy", postId: copy.id, url: copy.link, status: copy.status, quality });
    }
    if (mode !== "replace") return json({ error: "Modo de salvamento inválido." }, 400);

    const revision: ArticleRevisionRecord = {
      id: crypto.randomUUID(),
      siteId,
      postId,
      reason: plain(body.reason, 300) || "Edição pelo Content Studio",
      createdAt: new Date().toISOString(),
      original: {
        title: post.title,
        content: post.contentRaw,
        excerpt: post.excerptRaw,
        status: post.status,
        categories: post.categories,
        tags: post.tags,
        featuredMediaId: post.featuredMediaId,
        meta: stringMeta(post.meta),
      },
    };
    await writeList(kv, ARTICLE_REVISIONS_KEY, [revision, ...revisions].slice(0, MAX_REVISIONS));
    try {
      const result = await updatePost(site, postId, { title, content: bodyHtml, excerpt, meta });
      return json({ ok: true, action: "replace", postId, url: result.link, status: result.status, revisionId: revision.id, quality });
    } catch (error) {
      await writeList(kv, ARTICLE_REVISIONS_KEY, revisions);
      throw error;
    }
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 502);
  }
};
