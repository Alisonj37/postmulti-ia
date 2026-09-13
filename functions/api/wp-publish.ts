// Publica um artigo num site WordPress conectado.
// Rota: /api/wp-publish
//
// O padrão é RASCUNHO. Artigo gerado por IA precisa de uma leitura humana
// antes de ir ao ar — publicar direto é como o dono do site perde a confiança
// na ferramenta no primeiro texto com erro factual.
//
// A divulgação de afiliado é aplicada AQUI, no servidor, e não só na tela:
// é exigência do contrato de Associados da Amazon e da regra de identificar
// publicidade. Deixá-la apenas no frontend significaria que qualquer chamada
// direta à API publicaria conteúdo monetizado sem aviso.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { contarPublicacao, recusaDePublicacao } from "../../cf-shared/travaDeLimite";
import { readList, type KVNamespace } from "../../cf-shared/kvStore";
import { recordHistory as appendHistory } from "../../cf-shared/historyStore";
import { createPost, resolveTermIds, uploadFeaturedImage, type WordPressSite, type WpPostStatus } from "../../cf-shared/wordpress";
import { ensureDisclosure } from "../../cf-shared/affiliate";
import { buildSeoMeta, rankMathMetaMissing, REGISTER_META_HELP, REGISTER_META_SNIPPET } from "../../cf-shared/seoMeta";
import { hasJsonLd, JSONLD_STRIPPED_HELP } from "../../cf-shared/schema";
import { evaluateContentQuality, qualityAsPreflightIssues } from "../../cf-shared/contentQuality";

type Env = AcessoEnv;

const SITES_KEY = "wordpress_sites";
const HISTORY_KEY = "wordpress_post_history";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

interface PublishBody {
  siteId?: string;
  title?: string;
  contentHtml?: string;
  excerpt?: string;
  slug?: string;
  status?: WpPostStatus;
  scheduledAt?: string;
  categories?: string[];
  tags?: string[];
  featuredImageUrl?: string;
  /** Verdadeiro quando o texto contém link de afiliado — força a divulgação. */
  affiliate?: boolean;
  disclosure?: string;
  /** Campos do plugin de SEO do site (Rank Math / Yoast). */
  metaTitle?: string;
  focusKeyword?: string;
  mode?: "review" | "article" | "comparativo";
  experience?: "research" | "hands_on";
  quickAnswer?: string;
  keyTakeaways?: string[];
  sourceMaterial?: string;
}

const ALLOWED_STATUS: WpPostStatus[] = ["draft", "publish", "future", "pending", "private"];

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // O site e o histórico são do cliente.
  const kv = kvDoPedido(env, identidade);

  const body = (await request.json().catch(() => ({}))) as PublishBody;
  if (!body.siteId) return json({ error: "siteId é obrigatório" }, 400);
  if (!body.title?.trim()) return json({ error: "title é obrigatório" }, 400);
  if (!body.contentHtml?.trim()) return json({ error: "contentHtml é obrigatório" }, 400);

  const sites = await readList<WordPressSite>(kv, SITES_KEY);
  const site = sites.find((s) => s.id === body.siteId);
  if (!site) return json({ error: "Site WordPress não encontrado" }, 404);

  const requested = body.status && ALLOWED_STATUS.includes(body.status) ? body.status : "draft";
  const status: WpPostStatus = body.scheduledAt ? "future" : requested;

  if (status === "future") {
    const ts = new Date(body.scheduledAt || "");
    if (Number.isNaN(ts.getTime())) return json({ error: "Data de agendamento inválida" }, 400);
    if (ts.getTime() < Date.now() + 60_000) {
      return json({ error: "Agende com pelo menos um minuto de antecedência." }, 400);
    }
  }

  const content = body.affiliate ? ensureDisclosure(body.contentHtml, body.disclosure) : body.contentHtml;

  // O servidor recalcula a qualidade para impedir que clientes antigos,
  // automações ou chamadas diretas contornem a revisão da tela.
  const quality = evaluateContentQuality({
    mode: body.mode || (body.affiliate ? "review" : "article"),
    experience: body.experience || "research",
    title: body.title,
    metaTitle: body.metaTitle,
    metaDescription: body.excerpt,
    focusKeyword: body.focusKeyword,
    quickAnswer: body.quickAnswer,
    keyTakeaways: body.keyTakeaways,
    bodyHtml: content,
    finalHtml: content,
    featuredImageUrl: body.featuredImageUrl,
    sourceMaterial: body.sourceMaterial,
  });
  const qualityIssues = qualityAsPreflightIssues(quality);
  const qualityBlockers = qualityIssues.filter((issue) => issue.level === "block");
  if (qualityBlockers.length > 0) {
    return json({
      error: `Publicação bloqueada pela validação de qualidade:\n${qualityBlockers.map((issue) => `• ${issue.message}`).join("\n")}`,
      quality,
    }, 422);
  }

  const recusa = await recusaDePublicacao(kv, identidade, ["wordpress"]);
  if (recusa) return recusa;

  try {
    // Capa e taxonomias são melhorias: se falharem, o artigo ainda vale mais
    // publicado sem elas do que perdido inteiro.
    const warnings: string[] = qualityIssues
      .filter((issue) => issue.level === "warn")
      .map((issue) => issue.message);

    let featuredMediaId: number | undefined;
    if (body.featuredImageUrl) {
      try {
        featuredMediaId = await uploadFeaturedImage(site, body.featuredImageUrl, `${body.slug || "capa"}.jpg`);
      } catch (e) {
        warnings.push(`Capa não enviada: ${e instanceof Error ? e.message : "erro"}`);
      }
    }

    let categoryIds: number[] | undefined;
    let tagIds: number[] | undefined;
    try {
      if (body.categories?.length) categoryIds = await resolveTermIds(site, "categories", body.categories);
      if (body.tags?.length) tagIds = await resolveTermIds(site, "tags", body.tags);
    } catch (e) {
      warnings.push(`Categorias/tags não aplicadas: ${e instanceof Error ? e.message : "erro"}`);
    }

    // Os campos que o plugin de SEO lê. Não é o mesmo que `excerpt`: o
    // WordPress guarda um resumo, o Rank Math guarda a meta description.
    const seoMeta = buildSeoMeta({
      metaTitle: body.metaTitle,
      metaDescription: body.excerpt,
      focusKeyword: body.focusKeyword,
    });

    const post = await createPost(site, {
      title: body.title.trim(),
      content,
      status,
      excerpt: body.excerpt,
      slug: body.slug,
      dateGmt: status === "future" ? new Date(body.scheduledAt as string).toISOString().replace(/\.\d{3}Z$/, "") : undefined,
      categoryIds,
      tagIds,
      featuredMediaId,
      meta: seoMeta,
    });

    // Conferir o que de fato grudou, em vez de supor. As duas perdas silenciosas
    // desta integração acontecem AQUI: meta não registrada no REST é descartada
    // sem erro, e <script> é apagado do conteúdo pelo kses.
    let rankMathSnippet: string | undefined;
    const faltando = rankMathMetaMissing(seoMeta, post.meta);
    if (faltando.length > 0) {
      warnings.push(`${REGISTER_META_HELP} Campos perdidos: ${faltando.join(", ")}.`);
      rankMathSnippet = REGISTER_META_SNIPPET;
    }
    if (hasJsonLd(content) && post.contentRaw && !hasJsonLd(post.contentRaw)) {
      warnings.push(JSONLD_STRIPPED_HELP);
    }
    if (body.featuredImageUrl && !featuredMediaId) {
      warnings.push("O artigo foi publicado SEM imagem destacada.");
    }

    await appendHistory(kv, HISTORY_KEY, {
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      siteId: site.id,
      siteLabel: site.label,
      title: body.title,
      postId: post.id,
      url: post.link,
      status: post.status,
      scheduledAt: body.scheduledAt,
      createdAt: new Date().toISOString(),
    });

    await contarPublicacao(kv, identidade, ["wordpress"]);

    return json({
      ok: true,
      postId: post.id,
      url: post.link,
      status: post.status,
      warnings,
      featuredMediaId,
      seoMetaAplicada: faltando.length === 0 && Object.keys(seoMeta).length > 0,
      rank_math_snippet: rankMathSnippet,
      quality,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erro desconhecido";
    await appendHistory(kv, HISTORY_KEY, {
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      siteId: site.id,
      siteLabel: site.label,
      title: body.title,
      error: message,
      createdAt: new Date().toISOString(),
    });
    return json({ error: message }, 502);
  }
};
