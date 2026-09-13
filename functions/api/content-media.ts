import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList } from "../../cf-shared/kvStore";
import {
  ARTICLE_REVISIONS_KEY,
  type ArticleRevisionRecord,
} from "../../cf-shared/articleRevision";
import {
  MEDIA_KITS_KEY,
  PUBLIC_WEB_STORY_PREFIX,
  WEB_STORY_RECORDS_KEY,
  buildWebStoryHtml,
  fallbackWebStorySlides,
  normalizeWebStorySlides,
  validateWebStoryHtml,
  type WebStoryRecord,
} from "../../cf-shared/webStory";
import {
  getMediaSourceUrl,
  getPost,
  listPosts,
  updatePost,
  type WordPressSite,
} from "../../cf-shared/wordpress";

type Env = AcessoEnv;
const SITES_KEY = "wordpress_sites";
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

function imageUrls(html: string): string[] {
  return [...html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)]
    .map((match) => match[1])
    .filter((url) => /^https:\/\//i.test(url))
    .filter((url, index, all) => all.indexOf(url) === index)
    .slice(0, 15);
}

function text(value: unknown, max: number): string {
  return String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado." }, 405);
  const identity = await identificar(request, env);
  if (!identity) return json({ error: "Não autorizado — faça login" }, 401);
  const kv = kvDoPedido(env, identity);
  if (!kv || !env.PMIA_KV) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  try {
    const body = await request.json() as Record<string, unknown>;
    const action = String(body.action || "");
    const siteId = String(body.siteId || "").trim();
    const sites = await readList<WordPressSite>(kv, SITES_KEY);
    const site = sites.find((item) => item.id === siteId);
    if (!site) return json({ error: "Site WordPress não encontrado nesta conta." }, 404);

    if (action === "calendar") {
      const [future, drafts, pending] = await Promise.all([
        listPosts(site, { status: "future", perPage: 100 }),
        listPosts(site, { status: "draft", perPage: 50 }),
        listPosts(site, { status: "pending", perPage: 50 }),
      ]);
      return json({ future, drafts, pending });
    }

    if (action === "schedule") {
      const postId = postIdOf(body.postId);
      const date = new Date(String(body.date || ""));
      if (!Number.isFinite(date.getTime()) || date.getTime() < Date.now() + 60000) {
        return json({ error: "Agende pelo menos um minuto no futuro." }, 400);
      }
      const result = await updatePost(site, postId, { status: "future", dateGmt: date.toISOString() });
      return json({ ok: true, postId, status: result.status, url: result.link, dateGmt: result.dateGmt });
    }

    if (action === "unschedule") {
      const postId = postIdOf(body.postId);
      const result = await updatePost(site, postId, { status: "draft" });
      return json({ ok: true, postId, status: result.status, url: result.link });
    }

    const postId = postIdOf(body.postId);
    const post = await getPost(site, postId);
    const images = imageUrls(post.contentRaw);
    if (post.featuredMediaId) {
      try {
        const featured = await getMediaSourceUrl(site, post.featuredMediaId);
        if (featured && !images.includes(featured)) images.unshift(featured);
      } catch {
        // A story ainda pode usar imagens do corpo ou apenas gradientes.
      }
    }

    if (action === "story_source") {
      return json({
        post: { id: post.id, title: post.title, url: post.url, excerpt: post.excerptRaw, bodyHtml: post.contentRaw },
        images,
        fallbackSlides: fallbackWebStorySlides(post.title, post.contentRaw, 10),
      });
    }

    if (action === "save_media_kit") {
      const content = text(body.content, 30000);
      if (content.length < 100) return json({ error: "O kit de mídia está vazio ou incompleto." }, 400);
      const kits = await readList<Record<string, unknown>>(kv, MEDIA_KITS_KEY);
      const kit = {
        id: crypto.randomUUID(),
        siteId,
        postId,
        postTitle: post.title,
        postUrl: post.url,
        content,
        createdAt: new Date().toISOString(),
      };
      await writeList(kv, MEDIA_KITS_KEY, [kit, ...kits].slice(0, 50));
      return json({ kit }, 201);
    }

    if (action !== "publish_story") return json({ error: "Ação inválida." }, 400);

    const id = crypto.randomUUID();
    const origin = new URL(request.url).origin;
    const storyUrl = origin + "/story/" + id;
    const logoUrl = String(body.logoUrl || (origin + "/favicon.ico"));
    const supplied = normalizeWebStorySlides(body.slides, post.title);
    const slides = (supplied.length >= 8 ? supplied : fallbackWebStorySlides(post.title, post.contentRaw, 10))
      .map((slide, index) => ({ ...slide, imageUrl: slide.imageUrl || images[index % Math.max(images.length, 1)] }));
    const posterUrl = String(body.posterUrl || images[0] || logoUrl);
    const html = buildWebStoryHtml({
      title: String(body.title || post.title),
      publisher: site.label,
      storyUrl,
      sourceUrl: post.url,
      posterUrl,
      logoUrl,
      slides,
    });
    const issues = validateWebStoryHtml(html, slides.length);
    if (issues.length) return json({ error: "A Web Story não passou na validação AMP básica.", issues }, 422);

    await env.PMIA_KV.put(PUBLIC_WEB_STORY_PREFIX + id, html);
    const records = await readList<WebStoryRecord>(kv, WEB_STORY_RECORDS_KEY);
    const record: WebStoryRecord = {
      id,
      siteId,
      sourcePostId: postId,
      title: text(body.title || post.title, 120),
      url: storyUrl,
      slideCount: slides.length,
      status: "published",
      createdAt: new Date().toISOString(),
    };
    await writeList(kv, WEB_STORY_RECORDS_KEY, [record, ...records].slice(0, 100));

    if (body.addBacklink !== false && !post.contentRaw.includes(storyUrl)) {
      const revisions = await readList<ArticleRevisionRecord>(kv, ARTICLE_REVISIONS_KEY);
      const revision: ArticleRevisionRecord = {
        id: crypto.randomUUID(),
        siteId,
        postId,
        reason: "Link para Web Story " + record.title,
        createdAt: new Date().toISOString(),
        original: {
          title: post.title,
          content: post.contentRaw,
          excerpt: post.excerptRaw,
          status: post.status,
          categories: post.categories,
          tags: post.tags,
          featuredMediaId: post.featuredMediaId,
          meta: Object.fromEntries(Object.entries(post.meta || {}).filter((entry) => typeof entry[1] === "string").map((entry) => [entry[0], String(entry[1])])),
        },
      };
      await writeList(kv, ARTICLE_REVISIONS_KEY, [revision, ...revisions].slice(0, 100));
      try {
        await updatePost(site, postId, { content: post.contentRaw + '\n<p class="pmia-web-story"><a href="' + storyUrl + '">Veja este conteúdo em Web Story</a></p>' });
      } catch {
        await writeList(kv, ARTICLE_REVISIONS_KEY, revisions);
        return json({ record, warning: "A Web Story foi publicada, mas o link não pôde ser inserido no artigo." }, 201);
      }
    }

    return json({ record }, 201);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 502);
  }
};
