import { CONTENT_AUTOMATION_RULES_KEY, contentFingerprint, isDue, type ContentAutomationRule } from "../../../cf-shared/contentAutomation";
import { readList, writeList, type KVNamespace } from "../../../cf-shared/kvStore";

interface Env {
  PMIA_KV: KVNamespace;
  MCP_URL: string;
  MCP_ACCESS_TOKEN: string;
}

type McpResult = { content?: Array<{ type: string; text?: string }> };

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
  return payload.result || {};
}

function textOf(result: McpResult): string {
  return (result.content || []).map((item) => item.text || "").join("\n");
}

function localTime(now: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
}

function fixedSlotDue(rule: ContentAutomationRule, now: Date): boolean {
  if (rule.schedule.mode !== "fixed") return isDue(rule, now);
  if (!rule.schedule.times?.includes(localTime(now, rule.schedule.timezone))) return false;
  const last = rule.lastRunAt ? new Date(rule.lastRunAt) : null;
  return !last || now.getTime() - last.getTime() >= 50 * 60_000;
}

async function runRule(env: Env, rule: ContentAutomationRule, now: Date): Promise<ContentAutomationRule> {
  const started = now.toISOString();
  try {
    const query = rule.kind === "news"
      ? `${rule.niche} ${rule.keywords.join(" ")} últimas notícias`
      : rule.kind === "review"
        ? `${rule.niche} ${rule.keywords.join(" ")} produtos novos para review`
        : `${rule.niche} ${rule.keywords.join(" ")} guia atualizado`;
    const search = await callMcp(env, "search_web", { query, topic: rule.kind === "news" ? "news" : "web" });
    const source = textOf(search);
    const title = source.match(/(?:title|título)[:\s]+([^\n]+)/i)?.[1]?.trim() || query;
    const fingerprint = contentFingerprint(rule, title, source.match(/https?:\/\/[^\s)]+/)?.[0] || "");
    const duplicateKey = `content_studio:automation_fingerprint:${fingerprint}`;
    if (await env.PMIA_KV.get(duplicateKey)) {
      return { ...rule, lastRunAt: started, lastError: "Pauta ignorada: já foi usada neste site.", nextRunAt: null, updatedAt: started };
    }
    // Reserve before spending AI credits. A failed run expires and can retry later.
    await env.PMIA_KV.put(duplicateKey, started, { expirationTtl: 60 * 60 * 24 * 90 });
    const article = await callMcp(env, "create_article", {
      mode: rule.kind === "review" ? "review" : "article",
      topic: title,
      keyword: rule.keywords[0] || rule.niche,
      audience: rule.audience || "leitores brasileiros interessados no assunto",
      experience: "research",
      source_material: source,
      site_id: rule.siteId,
      generate_image: true,
    });
    const generated = textOf(article);
    if (rule.publishMode === "publish") {
      await callMcp(env, "publish_article", { site_id: rule.siteId, categories: rule.categories, article: generated, status: "publish" });
    }
    return { ...rule, lastRunAt: started, lastSuccessAt: new Date().toISOString(), lastError: null, nextRunAt: null, updatedAt: started };
  } catch (error) {
    return { ...rule, lastRunAt: started, lastError: error instanceof Error ? error.message : "Erro desconhecido", updatedAt: started };
  }
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil((async () => {
      const now = new Date();
      const rules = await readList<ContentAutomationRule>(env.PMIA_KV, CONTENT_AUTOMATION_RULES_KEY);
      const next = await Promise.all(rules.map((rule) => fixedSlotDue(rule, now) ? runRule(env, rule, now) : rule));
      await writeList(env.PMIA_KV, CONTENT_AUTOMATION_RULES_KEY, next);
    })());
  },
};
