import {
  CONTENT_AUTOMATION_CONTROLS_KEY,
  CONTENT_AUTOMATION_RULES_KEY,
  CONTENT_AUTOMATION_RUNS_KEY,
  applyContentAutomationControl,
  contentFingerprint,
  isContentAutomationDue,
  mergeContentAutomationRuntime,
  nextIntervalRun,
  prepareContentAutomationRuleForStorage,
  type ContentAutomationControls,
  type ContentAutomationRule,
  type ContentAutomationRun,
  TRAVA_EXECUCAO_SEGUNDOS,
  depoisDaFalha,
  textoDeDivulgacao,
  travaDaRegra,
} from "../../../cf-shared/contentAutomation";
import { CONTENT_BATCHES_KEY, batchStatusFromItems, type ContentBatch } from "../../../cf-shared/contentBatch";
import { readList, readRecord, writeList, type KVNamespace } from "../../../cf-shared/kvStore";
import { varrerEAvisar } from "../../../cf-shared/avisoDeVencimento";
import { baterOTick } from "../../../cf-shared/tickAgendado";

interface Env {
  PMIA_READ_ONLY?: string;
  PMIA_KV: KVNamespace;
  MCP_URL: string;
  MCP_ACCESS_TOKEN: string;
  // O aviso de vencimento pega carona neste gatilho em vez de ganhar um worker
  // só dele: ele já roda sozinho, já alcança o KV, e a passada se protege por
  // intervalo. Um segundo agendador seria mais uma coisa para configurar e
  // esquecer.
  RESEND_API_KEY?: string;
  EMAIL_REMETENTE?: string;
  APP_URL?: string;
  // A fila de DMs e o watcher do Instagram pegam a mesma carona. O relógio
  // deles era um workflow agendado do GitHub, que em repositório privado é
  // cobrado por minuto e, pior, disparava com horas de atraso em vez de cinco
  // minutos — ver `cf-shared/tickAgendado.ts`.
  CRON_SECRET?: string;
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

const STALE_BATCH_ITEM_MS = 30 * 60_000;

function runRecord(rule: ContentAutomationRule, startedAt: string, trigger: "scheduled" | "manual"): ContentAutomationRun {
  return { id: crypto.randomUUID(), ruleId: rule.id, startedAt, finishedAt: null, status: "running", trigger };
}

/** Sem pauta nova não é falha: é "não há o que escrever agora". */
class SemPautaNova extends Error {}

/**
 * Divulga o artigo publicado nas contas escolhidas: resumo + imagem destacada
 * + link. Só quando o artigo foi PUBLICADO (rascunho não tem link público) e
 * há contas marcadas. Falhar aqui não desfaz o artigo: vira aviso no histórico.
 */
export async function divulgarNasRedes(
  env: Env,
  rule: ContentAutomationRule,
  artigo: ArticleResponse,
  url: string | undefined,
): Promise<string> {
  const contas = (rule.shareAccountIds || []).filter(Boolean);
  if (contas.length === 0) return "";
  if (rule.publishMode !== "publish" || !url) return "Divulgação nas redes pulada: o artigo ficou como rascunho.";
  try {
    await callMcp(env, "create_post", {
      content: textoDeDivulgacao(artigo, url),
      account_ids: contas,
      ...(artigo.featured_image_url ? { media_urls: [artigo.featured_image_url] } : {}),
    });
    return `Divulgado em ${contas.length} conta${contas.length > 1 ? "s" : ""}.`;
  } catch (error) {
    return `A divulgação nas redes falhou: ${error instanceof Error ? error.message : "erro"}.`;
  }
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
    if (!candidate?.title) throw new SemPautaNova("Nenhuma pauta nova encontrada: resultados recentes já foram usados. Tenta de novo no próximo horário.");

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
    const postUrl = published?.post_url || published?.url || published?.link;
    const divulgacao = await divulgarNasRedes(env, rule, generated, postUrl);
    const finished = new Date().toISOString();
    return {
      rule: {
        ...rule,
        lastRunAt: started,
        lastSuccessAt: finished,
        lastError: null,
        nextRunAt: nextIntervalRun(rule.schedule, now),
        runRequestedAt: null,
        failedAttempts: 0,
        retryAt: null,
        updatedAt: finished,
      },
      run: {
        ...run,
        finishedAt: finished,
        status: "success",
        candidateTitle: candidate.title,
        candidateUrl: candidate.url,
        fingerprint,
        postUrl,
        message: [
          rule.publishMode === "publish" ? "Artigo publicado automaticamente." : "Rascunho criado automaticamente.",
          divulgacao,
        ].filter(Boolean).join(" "),
      },
    };
  } catch (error) {
    const finished = new Date().toISOString();
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    const semPauta = error instanceof SemPautaNova;
    const proximo = depoisDaFalha(rule, now, { semPauta });
    return {
      rule: {
        ...rule,
        lastRunAt: started,
        // Sem pauta não deixa a regra "com falha" na tela: ela só esperou.
        lastError: semPauta ? null : message,
        ...proximo,
        runRequestedAt: null,
        updatedAt: finished,
      },
      run: {
        ...run,
        finishedAt: finished,
        status: semPauta ? "skipped_duplicate" : "failed",
        candidateTitle: candidate?.title,
        candidateUrl: candidate?.url,
        fingerprint: fingerprint || undefined,
        message,
      },
    };
  }
}

function claimBatchItem(batch: ContentBatch, now: Date): { batch: ContentBatch; itemIndex: number } | null {
  if (batch.status === "cancelled") return null;
  const nowIso = now.toISOString();
  const items = batch.items.map((item) => {
    if (item.status === "running" && item.startedAt && now.getTime() - new Date(item.startedAt).getTime() > STALE_BATCH_ITEM_MS) {
      return {
        ...item,
        status: "failed" as const,
        lastError: "Execução interrompida antes da conclusão; revise e tente novamente.",
        finishedAt: nowIso,
      };
    }
    return item;
  });
  if (items.some((item) => item.status === "running")) return null;
  const itemIndex = items.findIndex((item) => item.status === "queued" && item.attempts < batch.maxAttempts);
  if (itemIndex < 0) return { batch: { ...batch, items, status: batchStatusFromItems(items), updatedAt: nowIso }, itemIndex: -1 };
  const item = items[itemIndex];
  items[itemIndex] = {
    ...item,
    status: "running",
    attempts: item.attempts + 1,
    startedAt: nowIso,
    finishedAt: null,
    lastError: null,
  };
  return {
    batch: {
      ...batch,
      items,
      status: "running",
      startedAt: batch.startedAt || nowIso,
      updatedAt: nowIso,
      finishedAt: null,
      lastError: null,
    },
    itemIndex,
  };
}

async function processContentBatches(env: Env, now: Date): Promise<void> {
  const batches = await readList<ContentBatch>(env.PMIA_KV, CONTENT_BATCHES_KEY);
  for (let index = 0; index < batches.length; index += 1) {
    const current = batches[index];
    const claimed = claimBatchItem(current, now);
    if (!claimed) continue;
    batches[index] = claimed.batch;
    await writeList(env.PMIA_KV, CONTENT_BATCHES_KEY, batches);
    if (claimed.itemIndex < 0) continue;

    const item = claimed.batch.items[claimed.itemIndex];
    try {
      const generated = jsonOf<ArticleResponse>(await callMcp(env, "create_article", {
        mode: claimed.batch.kind === "review" ? "review" : "article",
        topic: item.topic,
        keyword: item.keyword || item.topic,
        audience: claimed.batch.audience || "leitores brasileiros interessados no assunto",
        experience: "research",
        source_material: claimed.batch.sourceMaterial,
        site_id: claimed.batch.siteId,
        generate_image: true,
      }));
      const published = optionalJsonOf<PublishResponse>(await callMcp(env, "publish_article", {
        site_id: claimed.batch.siteId,
        title: generated.title,
        html: generated.html,
        slug: generated.slug,
        tags: generated.tags || [],
        categories: claimed.batch.categories,
        status: claimed.batch.publishMode,
        meta_title: generated.meta_title,
        excerpt: generated.meta_description,
        focus_keyword: generated.focus_keyword,
        featured_image_url: generated.featured_image_url,
        affiliate: claimed.batch.kind === "review",
        affiliate_url: generated.affiliate_url,
        experience: "research",
      }));
      const finished = new Date().toISOString();
      const updatedItems = claimed.batch.items.map((candidate, itemPosition) => itemPosition === claimed.itemIndex
        ? { ...candidate, status: "succeeded" as const, postUrl: published?.post_url || published?.url || published?.link || null, finishedAt: finished, lastError: null }
        : candidate);
      const status = batchStatusFromItems(updatedItems);
      batches[index] = {
        ...claimed.batch,
        items: updatedItems,
        status,
        updatedAt: finished,
        finishedAt: status === "completed" || status === "partial" || status === "failed" ? finished : null,
        lastError: null,
      };
    } catch (error) {
      const finished = new Date().toISOString();
      const message = error instanceof Error ? error.message : "Erro desconhecido";
      const updatedItems = claimed.batch.items.map((candidate, itemPosition) => itemPosition === claimed.itemIndex
        ? { ...candidate, status: "failed" as const, finishedAt: finished, lastError: message }
        : candidate);
      const status = batchStatusFromItems(updatedItems);
      batches[index] = {
        ...claimed.batch,
        items: updatedItems,
        status,
        updatedAt: finished,
        finishedAt: status === "completed" || status === "partial" || status === "failed" ? finished : null,
        lastError: message,
      };
    }
    await writeList(env.PMIA_KV, CONTENT_BATCHES_KEY, batches);
  }
}

/**
 * Uma execução leva minutos e o Cron bate a cada minuto: sem trava, a mesma
 * regra começava de novo enquanto a anterior ainda rodava — e cada começo é
 * mais uma pesquisa paga. A trava expira sozinha se a execução morrer.
 */
export async function rodarComTrava(env: Env, rule: ContentAutomationRule, now: Date): Promise<RuleResult> {
  const chave = travaDaRegra(rule.id);
  if (await env.PMIA_KV.get(chave)) return { rule };
  await env.PMIA_KV.put(chave, now.toISOString(), { expirationTtl: TRAVA_EXECUCAO_SEGUNDOS });
  try {
    return await runRule(env, rule, now);
  } finally {
    await env.PMIA_KV.delete?.(chave);
  }
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    if (env.PMIA_READ_ONLY === "true") return;
    // O aviso de vencimento vai por fora do bloco das automações, e nunca
    // lança: se ele quebrasse, as automações de conteúdo dos clientes parariam
    // junto — por causa de um e-mail.
    ctx.waitUntil(varrerEAvisar(env.PMIA_KV, env));

    // Também por fora, e pela mesma razão: nenhuma das duas pode derrubar as
    // automações de conteúdo dos clientes. `baterOTick` não lança, e ela mesma
    // decide se é a hora — este gatilho é de minuto em minuto.
    ctx.waitUntil(baterOTick(env));

    ctx.waitUntil(runContentAutomationTick(env));

  },
};


export async function runContentAutomationTick(env: Env): Promise<void> {
      const now = new Date();
      const storedRules = await readList<ContentAutomationRule>(env.PMIA_KV, CONTENT_AUTOMATION_RULES_KEY);
      const controls = (await readRecord<ContentAutomationControls>(env.PMIA_KV, CONTENT_AUTOMATION_CONTROLS_KEY)) || {};
      const rules = storedRules.map((rule) => applyContentAutomationControl(rule, controls));
      const results = await Promise.all(rules.map((rule) => isContentAutomationDue(rule, now) ? rodarComTrava(env, rule, now) : Promise.resolve({ rule })));

      // A generation can take minutes. Re-read immediately before persisting so
      // a pause/edit/delete made while it ran cannot be overwritten by the old
      // snapshot that started the job. The separate controls key is the final
      // authority even if a pause lands during this last merge window.
      const latestRules = await readList<ContentAutomationRule>(env.PMIA_KV, CONTENT_AUTOMATION_RULES_KEY);
      const latestControls = (await readRecord<ContentAutomationControls>(env.PMIA_KV, CONTENT_AUTOMATION_CONTROLS_KEY)) || {};
      const resultsById = new Map(results.map((result) => [result.rule.id, result]));
      const mergedRules = latestRules.map((latest) => {
        const controlled = applyContentAutomationControl(latest, latestControls);
        const result = resultsById.get(latest.id);
        const merged = result?.run ? mergeContentAutomationRuntime(controlled, result.rule, latestControls) : controlled;
        return prepareContentAutomationRuleForStorage(merged, latestControls);
      });
      await writeList(env.PMIA_KV, CONTENT_AUTOMATION_RULES_KEY, mergedRules);
      const newRuns = results.flatMap((result) => result.run ? [result.run] : []);
      if (newRuns.length) {
        const history = await readList<ContentAutomationRun>(env.PMIA_KV, CONTENT_AUTOMATION_RUNS_KEY);
        await writeList(env.PMIA_KV, CONTENT_AUTOMATION_RUNS_KEY, [...history, ...newRuns].slice(-200));
      }
      await processContentBatches(env, now);

}
