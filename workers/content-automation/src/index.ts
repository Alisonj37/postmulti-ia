import {
  CONTENT_AUTOMATION_RULES_KEY,
  CONTENT_AUTOMATION_RUNS_KEY,
  contentFingerprint,
  isDue,
  nextIntervalRun,
  type ContentAutomationRule,
  type ContentAutomationRun,
} from "../../../cf-shared/contentAutomation";
import { readList, writeList, type KVNamespace } from "../../../cf-shared/kvStore";

interface Env {
  PMIA_KV: KVNamespace;
  MCP_URL: string;
  MCP_ACCESS_TOKEN: string;
}

type McpResult = { content?: Array<{ type: string; text?: string }>; isError?: boolean };

async function callMcp(env: Env, name: string, args: Record<string, unknown>): Promise<McpResult> {
  const response = await fetch(env.MCP_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.MCP_ACCESS_TOKEN}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: crypto.randomUUID(), method: "tools/call", params: { name, arguments: args } }),
  });
  const raw = await response.text();
  if (!response.ok) throw new Error(`MCP ${name} falhou (${response.status}): ${raw.slice(0, 300)}`);
  const jsonLine = raw.split("\n").find((line) => line.startsWith("data: "))?.slice(6) || raw;
  const payload = JSON.parse(jsonLine) as { result?: McpResult; error?: { message?: string } };
  if (payload.error) throw new Error(payload.error.message || `MCP ${name} retornou erro`);
  if (payload.result?.isError) throw new Error(textOf(payload.result));
  return payload.result || {};
}

function textOf(result: McpResult): string {
  return (result.content || []).map((item) => item.text || "").join("\n");
}

function jsonOf<T>(result: McpResult): T {
  const text = textOf(result).trim();
  const parsed = JSON.parse(text) as T;
  if (!parsed || typeof parsed !== "object") throw new Error("O MCP devolveu uma resposta inválida.");
  return parsed;
}

function optionalJsonOf<T>(result: McpResult): T | null {
  try { return jsonOf<T>(result); } catch { return null; }
}

type SearchResponse = { results?: Array<{ title?: string; url?: string; content?: string }> };
type ProductSearchResponse = { products?: Array<{ title?: string; url?: string; asin?: string }> };
type ArticleResponse = {
  title: string; html: string; slug?: string; tags?: string[];
  meta_title?: string; meta_description?: string; focus_keyword?: string;
  featured_image_url?: string; affiliate_url?: string;
};
type PublishResponse = { url?: string; post_url?: string; link?: string };
type RuleResult = { rule: ContentAutomationRule; run?: ContentAutomationRun };

function localTime(now: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
}

function fixedSlotDue(rule: ContentAutomationRule, now: Date): boolean {
  if (rule.runRequestedAt) return true;
  // Retry a recorded failure promptly instead of waiting for the full editorial interval.
  if (rule.lastError && (!rule.lastRunAt || now.getTime() - new Date(rule.lastRunAt).getTime() >= 5 * 60_000)) return true;
  if (rule.schedule.mode !== "fixed") return isDue(rule, now);
  if (!rule.schedule.times?.includes(localTime(now, rule.schedule.timezone))) return false;
  const last = rule.lastRunAt ? new Date(rule.lastRunAt) : null;
  return !last || now.getTime() - last.getTime() >= 50 * 60_000;
}

function runRecord(rule: ContentAutomationRule, startedAt: string, trigger: "scheduled" | "manual"): ContentAutomationRun {
  return { id: crypto.randomUUID(), ruleId: rule.id, startedAt, finishedAt: null, status: "running", trigger };
}

function retryAt(now: Date): string {
  return new Date(now.getTime() + 5 * 60_000).toISOString();
}

async function runRule(env: Env, rule: ContentAutomationRule, now: Date): Promise<RuleResult> {
  const started = now.toISOString();
  const trigger = rule.runRequestedAt ? "manual" : "scheduled";
  const run = runRecord(rule, started, trigger);
  let candidate: { title?: string; url?: string; content?: string } | undefined;
  let fingerprint = "";
  try {
    const query = rule.kind === "news"
      ? `${rule.niche} ${rule.keywords.join(" ")} últimas notícias`
      : rule.kind === "review"
        ? `${rule.niche} ${rule.keywords.join(" ")} produtos novos para review`
        : `${rule.niche} ${rule.keywords.join(" ")} guia atualizado`;
    const search = jsonOf<SearchResponse>(await callMcp(env, "search_web", { query, topic: rule.kind === "news" ? "news" : "web" }));
    let duplicateKey = "";
    for (const result of search.results || []) {
      if (!result.title || !result.content) continue;
      const candidateFingerprint = contentFingerprint(rule, result.title, result.url || "");
      const candidateKey = `content_studio:automation_fingerprint:v2:${candidateFingerprint}`;
      if (!(await env.PMIA_KV.get(candidateKey))) {
        candidate = result;
        fingerprint = candidateFingerprint;
        duplicateKey = candidateKey;
        break;
      }
    }
    if (!candidate?.title) throw new Error("Nenhuma pauta nova encontrada: resultados recentes já foram usados.");

    let product: { title?: string; url?: string; asin?: string } | undefined;
    if (rule.kind === "review") {
      const productSearch = jsonOf<ProductSearchResponse>(await callMcp(env, "search_products", {
        query: `${rule.niche} ${rule.keywords.join(" ")}`.trim(),
      }));
      product = productSearch.products?.find((item) => item.title && item.url);
      if (!product?.url || !product.title) throw new Error("Nenhum produto afiliável compatível foi encontrado para este review.");
    }

    const title = rule.kind === "review" ? product!.title!.trim() : candidate.title.trim();
    const generated = jsonOf<ArticleResponse>(await callMcp(env, "create_article", {
      mode: rule.kind === "review" ? "review" : "article",
      topic: title,
      keyword: rule.keywords[0] || rule.niche,
      audience: rule.audience || "leitores brasileiros interessados no assunto",
      experience: "research",
      source_material: [candidate.title, candidate.url, candidate.content, product?.title, product?.url].filter(Boolean).join("\n\n"),
      product_url: product?.url,
      affiliate_url: product?.url,
      site_id: rule.siteId,
      generate_image: true,
    }));
    const publishResult = await callMcp(env, "publish_article", {
      site_id: rule.siteId,
      title: generated.title,
      html: generated.html,
      slug: generated.slug,
      tags: generated.tags || [],
      categories: rule.categories,
      status: rule.publishMode,
      meta_title: generated.meta_title,
      excerpt: generated.meta_description,
      focus_keyword: generated.focus_keyword,
      featured_image_url: generated.featured_image_url,
      affiliate: Boolean(product?.url || generated.affiliate_url),
      affiliate_url: product?.url || generated.affiliate_url,
      experience: "research",
    });
    const published = optionalJsonOf<PublishResponse>(publishResult);
    await env.PMIA_KV.put(duplicateKey, started, { expirationTtl: 60 * 60 * 24 * 90 });
    const finished = new Date().toISOString();
    return {
      rule: {
        ...rule,
        lastRunAt: started,
        lastSuccessAt: finished,
        lastError: null,
        nextRunAt: nextIntervalRun(rule.schedule, now),
        runRequestedAt: null,
        updatedAt: finished,
      },
      run: {
        ...run,
        finishedAt: finished,
        status: "success",
        candidateTitle: candidate.title,
        candidateUrl: candidate.url,
        fingerprint,
        postUrl: published?.post_url || published?.url || published?.link,
        message: rule.publishMode === "publish" ? "Artigo publicado automaticamente." : "Rascunho criado automaticamente.",
      },
    };
  } catch (error) {
    const finished = new Date().toISOString();
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    return {
      rule: {
        ...rule,
        lastRunAt: started,
        lastError: message,
        nextRunAt: retryAt(now),
        runRequestedAt: null,
        updatedAt: finished,
      },
      run: {
        ...run,
        finishedAt: finished,
        status: "failed",
        candidateTitle: candidate?.title,
        candidateUrl: candidate?.url,
        fingerprint: fingerprint || undefined,
        message,
      },
    };
  }
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil((async () => {
      const now = new Date();
      const rules = await readList<ContentAutomationRule>(env.PMIA_KV, CONTENT_AUTOMATION_RULES_KEY);
      const results = await Promise.all(rules.map((rule) => fixedSlotDue(rule, now) ? runRule(env, rule, now) : Promise.resolve({ rule })));
      await writeList(env.PMIA_KV, CONTENT_AUTOMATION_RULES_KEY, results.map((result) => result.rule));
      const newRuns = results.flatMap((result) => result.run ? [result.run] : []);
      if (newRuns.length) {
        const history = await readList<ContentAutomationRun>(env.PMIA_KV, CONTENT_AUTOMATION_RUNS_KEY);
        await writeList(env.PMIA_KV, CONTENT_AUTOMATION_RUNS_KEY, [...history, ...newRuns].slice(-200));
      }
    })());
  },
};
