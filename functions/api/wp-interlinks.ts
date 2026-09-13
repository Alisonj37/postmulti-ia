import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList } from "../../cf-shared/kvStore";
import { recordHistory } from "../../cf-shared/historyStore";
import { buildRelatedBlock, injectContextualLinks, keywords, scoreRelated } from "../../cf-shared/internalLinks";
import { getPost, listPosts, updatePost, type WordPressSite, type WpPostSummary } from "../../cf-shared/wordpress";

type Env = AcessoEnv;
const SITES_KEY = "wordpress_sites";
const INTERLINK_HISTORY_KEY = "content_studio:interlink_history:v1";
const MAX_LINKS = 3;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};
const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

function numericId(value: unknown): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new Error("postId inválido.");
  return id;
}

function visibleText(html: string): string {
  return html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ");
}

function anchorFor(contentHtml: string, title: string): string | null {
  const text = visibleText(contentHtml).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const terms = keywords(title).sort((a, b) => b.length - a.length);
  return terms.find((term) => text.includes(term)) || null;
}

function suggestion(post: WpPostSummary, contentHtml: string, score: number) {
  const alreadyLinked = contentHtml.includes(post.url);
  const anchor = anchorFor(contentHtml, post.title);
  return {
    id: post.id,
    title: post.title,
    url: post.url,
    score,
    anchor,
    alreadyLinked,
    canInject: Boolean(anchor) && !alreadyLinked,
  };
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

    const postId = numericId(body.postId);
    const [post, allPosts] = await Promise.all([
      getPost(site, postId),
      listPosts(site, { perPage: 100 }),
    ]);
    const candidates = allPosts.filter((candidate) => candidate.id !== postId);
    const ranked = scoreRelated(
      candidates.map((candidate) => ({ title: candidate.title, url: candidate.url })),
      { title: post.title },
    );
    const scoreByUrl = new Map(ranked.map((item) => [item.url, item.score]));
    const ordered = [
      ...ranked.map((item) => candidates.find((candidate) => candidate.url === item.url)).filter(Boolean),
      ...candidates.filter((candidate) => !scoreByUrl.has(candidate.url)),
    ] as WpPostSummary[];
    const suggestions = ordered.slice(0, 12).map((candidate) => suggestion(candidate, post.contentRaw, scoreByUrl.get(candidate.url) || 0));

    if (action === "scan") {
      return json({
        post: { id: post.id, title: post.title, url: post.url, status: post.status },
        suggestions,
        inspectedPosts: candidates.length,
      });
    }

    if (action !== "apply") return json({ error: "Ação inválida. Use scan ou apply." }, 400);

    const requestedIds = [...new Set((Array.isArray(body.candidateIds) ? body.candidateIds : []).map(Number).filter(Number.isInteger))].slice(0, MAX_LINKS);
    if (!requestedIds.length) return json({ error: "Selecione ao menos um artigo relacionado." }, 400);
    const selected = requestedIds
      .map((id) => candidates.find((candidate) => candidate.id === id))
      .filter((candidate): candidate is WpPostSummary => Boolean(candidate));
    if (selected.length !== requestedIds.length) return json({ error: "Um dos artigos selecionados não pertence ao site ou não está mais disponível." }, 409);

    const before = post.contentRaw;
    const contextual = selected
      .filter((candidate) => !before.includes(candidate.url))
      .map((candidate) => ({ anchor: anchorFor(before, candidate.title), url: candidate.url }))
      .filter((item): item is { anchor: string; url: string } => Boolean(item.anchor));
    let content = injectContextualLinks(before, contextual);
    const contextualUrls = selected.filter((candidate) => !before.includes(candidate.url) && content.includes(candidate.url)).map((candidate) => candidate.url);
    const appendRelated = body.appendRelated !== false;
    const remaining = selected.filter((candidate) => !before.includes(candidate.url) && !contextualUrls.includes(candidate.url));
    if (appendRelated && remaining.length && !/class=["'][^"']*pmia-relacionados/i.test(content)) {
      content += "\n\n" + buildRelatedBlock(remaining);
    }
    const linked = selected.filter((candidate) => !before.includes(candidate.url) && content.includes(candidate.url));
    const skipped = selected.filter((candidate) => !linked.some((item) => item.id === candidate.id));

    if (content === before) {
      return json({ error: "Nenhum link novo pôde ser inserido. Ative o bloco Leia também ou escolha artigos ainda não vinculados." }, 409);
    }

    const updated = await updatePost(site, postId, { content });
    await recordHistory(kv, INTERLINK_HISTORY_KEY, {
      id: crypto.randomUUID(),
      siteId,
      postId,
      postTitle: post.title,
      linkedPostIds: linked.map((item) => item.id),
      linkedUrls: linked.map((item) => item.url),
      skippedPostIds: skipped.map((item) => item.id),
      url: updated.link,
      createdAt: new Date().toISOString(),
    });

    return json({
      ok: true,
      url: updated.link,
      linked: linked.map((item) => ({ id: item.id, title: item.title, url: item.url })),
      skipped: skipped.map((item) => ({ id: item.id, title: item.title, reason: before.includes(item.url) ? "already_linked" : "no_anchor" })),
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 502);
  }
};
