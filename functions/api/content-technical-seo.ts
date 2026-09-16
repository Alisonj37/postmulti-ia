import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList } from "../../cf-shared/kvStore";
import {
  buildLlmsTxt,
  inspectTechnicalSeoHtml,
  robotsIssues,
  sameSiteUrls,
} from "../../cf-shared/technicalSeo";
import {
  getLlmsTxt,
  getRankMathOptions,
  getRobotsTxt,
  listPosts,
  normalizeSiteUrl,
  pingIndexNow,
  updateLlmsTxt,
  updateRankMathOptions,
  updateRobotsTxt,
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

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

async function fetchHomepage(site: WordPressSite): Promise<string> {
  const response = await fetch(normalizeSiteUrl(site.baseUrl), {
    signal: AbortSignal.timeout(10000),
    headers: { "User-Agent": "PostMultiIA-TechnicalSEO/1.0" },
  });
  if (!response.ok) throw new Error("Página inicial respondeu HTTP " + response.status + ".");
  return response.text();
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
    const siteId = String(body.siteId || "");
    const sites = await readList<WordPressSite>(kv, SITES_KEY);
    const site = sites.find((item) => item.id === siteId);
    if (!site) return json({ error: "Site WordPress não encontrado nesta conta." }, 404);
    const action = String(body.action || "load");

    if (action === "save_robots") return json(await updateRobotsTxt(site, String(body.content || "")));
    if (action === "save_llms") return json(await updateLlmsTxt(site, String(body.content || "")));

    if (action === "generate_llms") {
      const posts = await listPosts(site, { status: "publish", perPage: 50 });
      return json({ content: buildLlmsTxt({
        siteName: site.label,
        siteUrl: normalizeSiteUrl(site.baseUrl),
        description: String(body.description || ""),
        articles: posts.map((post) => ({ title: post.title, url: post.url })),
      }) });
    }

    if (action === "save_rankmath") {
      const config = object(body.config);
      if (!config) return json({ error: "Configuração Rank Math inválida." }, 400);
      const patch = {
        titles: object(config.titles),
        general: object(config.general),
        sitemap: object(config.sitemap),
      };
      if (!patch.titles && !patch.general && !patch.sitemap) return json({ error: "Informe titles, general ou sitemap." }, 400);
      return json({ rankMath: await updateRankMathOptions(site, patch) });
    }

    if (action === "indexnow") {
      const urls = sameSiteUrls(Array.isArray(body.urls) ? body.urls : [], site.baseUrl);
      if (!urls.length) return json({ error: "Informe ao menos uma URL HTTPS deste site." }, 400);
      return json({ urls, result: await pingIndexNow(site, urls) });
    }

    if (action === "cwv") {
      const target = sameSiteUrls([body.url || site.baseUrl], site.baseUrl, 1)[0] || normalizeSiteUrl(site.baseUrl);
      const endpoint = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile&category=performance&url=" + encodeURIComponent(target);
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) return json({ error: "PageSpeed respondeu HTTP " + response.status + ". Tente novamente mais tarde." }, 502);
      const report = await response.json() as {
        lighthouseResult?: {
          categories?: { performance?: { score?: number } };
          audits?: Record<string, { numericValue?: number; displayValue?: string }>;
        };
      };
      const audits = report.lighthouseResult?.audits || {};
      return json({
        url: target,
        performance: Math.round((report.lighthouseResult?.categories?.performance?.score || 0) * 100),
        metrics: {
          lcp: audits["largest-contentful-paint"]?.displayValue,
          cls: audits["cumulative-layout-shift"]?.displayValue,
          tbt: audits["total-blocking-time"]?.displayValue,
          fcp: audits["first-contentful-paint"]?.displayValue,
          speedIndex: audits["speed-index"]?.displayValue,
        },
      });
    }

    if (action !== "load") return json({ error: "Ação inválida." }, 400);
    const [robots, llms, rankMath, homepage] = await Promise.allSettled([
      getRobotsTxt(site),
      getLlmsTxt(site),
      getRankMathOptions(site),
      fetchHomepage(site),
    ]);
    const technicalChecks = homepage.status === "fulfilled"
      ? inspectTechnicalSeoHtml(homepage.value)
      : [{ id: "homepage", label: "Página inicial", status: "block" as const, detail: homepage.reason instanceof Error ? homepage.reason.message : "Falha ao ler página." }];
    const robotsContent = robots.status === "fulfilled" ? robots.value.content : "";
    return json({
      site: { id: site.id, label: site.label, baseUrl: normalizeSiteUrl(site.baseUrl) },
      robots: robotsContent,
      robotsChecks: robots.status === "fulfilled" ? robotsIssues(robotsContent) : [],
      robotsError: robots.status === "rejected" ? (robots.reason instanceof Error ? robots.reason.message : "Conector indisponível.") : null,
      llms: llms.status === "fulfilled" ? llms.value.content : "",
      llmsError: llms.status === "rejected" ? "Atualize o PostMulti Connector para a versão 1.5.0 para gerenciar /llms.txt." : null,
      rankMath: rankMath.status === "fulfilled" ? rankMath.value : null,
      rankMathError: rankMath.status === "rejected" ? (rankMath.reason instanceof Error ? rankMath.reason.message : "Rank Math indisponível.") : null,
      technicalChecks,
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 502);
  }
};
