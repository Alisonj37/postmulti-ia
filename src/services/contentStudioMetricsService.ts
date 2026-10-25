import { apiFetch } from "@/lib/apiClient";
import { AI_MODELS, generateRaw } from "@/services/aiService";
import type { ContentBrief } from "../../cf-shared/contentStudio";
import {
  DEFAULT_CONTENT_STUDIO_POLICY,
  MAX_METRIC_EVENTS,
  buildPromptCacheKey,
  calculateCallEconomics,
  classifyContentIntent,
  sanitizePolicy,
  selectPrioritizedModel,
  summarizeContentStudioMetrics,
  type ContentStudioMetricEvent,
  type ContentStudioMetricsSummary,
  type ContentStudioPolicy,
  type ContentStudioStage,
  type IntentAnalysis,
  type PrioritizedModelDecision,
} from "../../cf-shared/contentStudioPrioritization";

const LOCAL_POLICY_KEY = "pmia_cs_prioritization_policy_v1";
const LOCAL_EVENTS_KEY = "pmia_cs_metrics_events_v1";
const LOCAL_CACHE_PREFIX = "pmia_cs_prompt_cache_v1:";
const REALTIME_EVENT_NAME = "pmia:content-studio-metrics-updated";
const BROADCAST_CHANNEL_NAME = "pmia_content_studio_metrics_channel";

export interface ContentStudioQuotaSnapshot {
  mes: string;
  faixa: string;
  usado: number;
  teto: number | null;
  postsPorRede: Record<string, number>;
  tetoPosts: number | null;
}

export interface ContentStudioControlSnapshot {
  policy: ContentStudioPolicy;
  summary: ContentStudioMetricsSummary;
  quota: ContentStudioQuotaSnapshot;
}

interface LocalCachedPromptEntry {
  content: string;
  modelId: string;
  modelLabel: string;
  expiresAt: number;
}

function readLocalPolicy(): ContentStudioPolicy {
  if (typeof window === "undefined") return { ...DEFAULT_CONTENT_STUDIO_POLICY };
  try {
    const raw = window.localStorage.getItem(LOCAL_POLICY_KEY);
    if (!raw) return { ...DEFAULT_CONTENT_STUDIO_POLICY };
    return sanitizePolicy(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_CONTENT_STUDIO_POLICY };
  }
}

function writeLocalPolicy(policy: ContentStudioPolicy): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_POLICY_KEY, JSON.stringify(policy));
  } catch {
    // ignore storage quota errors
  }
}

function readLocalEvents(): ContentStudioMetricEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_EVENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ContentStudioMetricEvent[]) : [];
  } catch {
    return [];
  }
}

function writeLocalEvents(events: ContentStudioMetricEvent[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LOCAL_EVENTS_KEY,
      JSON.stringify(events.slice(-MAX_METRIC_EVENTS)),
    );
  } catch {
    // ignore storage quota errors
  }
}

function mergeEvents(
  serverEvents: ContentStudioMetricEvent[],
  localEvents: ContentStudioMetricEvent[],
): ContentStudioMetricEvent[] {
  const byId = new Map<string, ContentStudioMetricEvent>();
  for (const ev of [...localEvents, ...serverEvents]) {
    if (ev && ev.id) {
      byId.set(ev.id, ev);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .slice(-MAX_METRIC_EVENTS);
}

function notifyMetricsUpdated(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(REALTIME_EVENT_NAME));
  try {
    if ("BroadcastChannel" in window) {
      const bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      bc.postMessage({ updatedAt: Date.now() });
      bc.close();
    }
  } catch {
    // BroadcastChannel pode não estar disponível em ambientes restritos
  }
}

export function subscribeToContentStudioMetrics(onUpdate: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => onUpdate();
  window.addEventListener(REALTIME_EVENT_NAME, handler);
  let bc: BroadcastChannel | null = null;
  try {
    if ("BroadcastChannel" in window) {
      bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      bc.onmessage = () => onUpdate();
    }
  } catch {
    bc = null;
  }
  return () => {
    window.removeEventListener(REALTIME_EVENT_NAME, handler);
    if (bc) bc.close();
  };
}

export function getActivePrioritizationPolicy(): ContentStudioPolicy {
  return readLocalPolicy();
}

export function previewStudioPrioritization(
  brief: ContentBrief,
  requestedModel: string,
  policy: ContentStudioPolicy = readLocalPolicy(),
): {
  intent: IntentAnalysis;
  outlineDecision: PrioritizedModelDecision;
  sectionDecision: PrioritizedModelDecision;
  articleDecision: PrioritizedModelDecision;
} {
  const intent = classifyContentIntent(brief, policy.seoAeoPolicy);
  const outlineDecision = selectPrioritizedModel({
    requestedModel,
    stage: "outline",
    intent: intent.intent,
    baseMaxTokens: 2200,
    policy,
  });
  const sectionDecision = selectPrioritizedModel({
    requestedModel,
    stage: "section",
    intent: intent.intent,
    baseMaxTokens: 1200,
    policy,
  });
  const articleDecision = selectPrioritizedModel({
    requestedModel,
    stage: "article",
    intent: intent.intent,
    baseMaxTokens: 4000,
    policy,
  });
  return { intent, outlineDecision, sectionDecision, articleDecision };
}

export async function fetchContentStudioControlData(): Promise<ContentStudioControlSnapshot> {
  const localPolicy = readLocalPolicy();
  const localEvents = readLocalEvents();
  try {
    const res = await apiFetch("/api/content-studio-metrics", { method: "GET" });
    if (res.ok) {
      const data = (await res.json()) as Partial<ContentStudioControlSnapshot>;
      const policy = data.policy
        ? sanitizePolicy(data.policy)
        : localPolicy;
      writeLocalPolicy(policy);
      const serverEvents = data.summary?.recentEvents ?? [];
      const merged = mergeEvents(serverEvents, localEvents);
      writeLocalEvents(merged);
      const summary = summarizeContentStudioMetrics(merged);
      return {
        policy,
        summary,
        quota: data.quota ?? {
          mes: new Date().toISOString().slice(0, 7),
          faixa: "starter",
          usado: Math.max(0, summary.totalRequests - summary.cacheHits),
          teto: 80,
          postsPorRede: {},
          tetoPosts: 60,
        },
      };
    }
  } catch {
    // Em modo preview/offline usa os dados locais sincronizados
  }

  const summary = summarizeContentStudioMetrics(localEvents);
  return {
    policy: localPolicy,
    summary,
    quota: {
      mes: new Date().toISOString().slice(0, 7),
      faixa: "starter",
      usado: Math.max(0, summary.totalRequests - summary.cacheHits),
      teto: 80,
      postsPorRede: {},
      tetoPosts: 60,
    },
  };
}

export async function updateContentStudioPolicy(
  partial: Partial<ContentStudioPolicy>,
): Promise<ContentStudioPolicy> {
  const current = readLocalPolicy();
  const updated = sanitizePolicy({
    ...current,
    ...partial,
    cacheVersion: current.cacheVersion,
    updatedAt: new Date().toISOString(),
  });
  writeLocalPolicy(updated);
  notifyMetricsUpdated();

  try {
    const res = await apiFetch("/api/content-studio-metrics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update_policy", policy: updated }),
    });
    if (res.ok) {
      const data = (await res.json()) as { policy?: ContentStudioPolicy };
      if (data.policy) {
        const synced = sanitizePolicy(data.policy);
        writeLocalPolicy(synced);
        notifyMetricsUpdated();
        return synced;
      }
    }
  } catch {
    // Mantém política salva no navegador se a rede falhar
  }
  return updated;
}

export async function clearContentStudioCache(): Promise<ContentStudioPolicy> {
  if (typeof window !== "undefined") {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith(LOCAL_CACHE_PREFIX)) {
          keysToRemove.push(key);
        }
      }
      for (const k of keysToRemove) window.localStorage.removeItem(k);
    } catch {
      // ignore
    }
  }

  const current = readLocalPolicy();
  const bumped: ContentStudioPolicy = {
    ...current,
    cacheVersion: current.cacheVersion + 1,
    updatedAt: new Date().toISOString(),
  };
  writeLocalPolicy(bumped);
  notifyMetricsUpdated();

  try {
    const res = await apiFetch("/api/content-studio-metrics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear_cache" }),
    });
    if (res.ok) {
      const data = (await res.json()) as { policy?: ContentStudioPolicy };
      if (data.policy) {
        const synced = sanitizePolicy(data.policy);
        writeLocalPolicy(synced);
        notifyMetricsUpdated();
        return synced;
      }
    }
  } catch {
    // Mantém versão incrementada localmente
  }
  return bumped;
}

export async function resetContentStudioMetrics(): Promise<void> {
  writeLocalEvents([]);
  notifyMetricsUpdated();
  try {
    await apiFetch("/api/content-studio-metrics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset_metrics" }),
    });
  } catch {
    // ignore
  }
}

function readLocalPromptCache(cacheKey: string): LocalCachedPromptEntry | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_CACHE_PREFIX + cacheKey);
    if (!raw) return null;
    const entry = JSON.parse(raw) as LocalCachedPromptEntry;
    if (!entry || typeof entry.content !== "string" || Date.now() > entry.expiresAt) {
      window.localStorage.removeItem(LOCAL_CACHE_PREFIX + cacheKey);
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}

function writeLocalPromptCache(
  cacheKey: string,
  entry: { content: string; modelId: string; modelLabel: string; ttlSeconds: number },
): void {
  if (typeof window === "undefined") return;
  try {
    const payload: LocalCachedPromptEntry = {
      content: entry.content,
      modelId: entry.modelId,
      modelLabel: entry.modelLabel,
      expiresAt: Date.now() + entry.ttlSeconds * 1000,
    };
    window.localStorage.setItem(LOCAL_CACHE_PREFIX + cacheKey, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export interface StudioPrioritizedCallParams {
  brief: ContentBrief;
  stage: ContentStudioStage;
  prompt: string;
  fullPromptLengthEstimate?: number;
  requestedModel: string;
  baseMaxTokens: number;
  bypassCache?: boolean;
}

export interface StudioPrioritizedCallResult {
  content: string;
  model_used: string;
  fromCache: boolean;
  latencyMs: number;
  decision: PrioritizedModelDecision;
  intent: IntentAnalysis;
}

export async function generatePrioritizedStudioText(
  params: StudioPrioritizedCallParams,
): Promise<StudioPrioritizedCallResult> {
  const policy = readLocalPolicy();
  const intent = classifyContentIntent(params.brief, policy.seoAeoPolicy);
  const decision = selectPrioritizedModel({
    requestedModel: params.requestedModel,
    stage: params.stage,
    intent: intent.intent,
    baseMaxTokens: params.baseMaxTokens,
    policy,
  });

  const cacheEnabled = policy.cacheEnabled && !params.bypassCache;
  const cacheKey = cacheEnabled
    ? buildPromptCacheKey({
        prompt: params.prompt,
        model: decision.actualModel,
        cacheVersion: policy.cacheVersion,
      })
    : undefined;

  // 1. Verifica cache local instantâneo (0ms de rede e 0 tokens gastos)
  if (cacheKey) {
    const localHit = readLocalPromptCache(cacheKey);
    if (localHit && localHit.content.trim()) {
      const economics = calculateCallEconomics({
        prompt: params.prompt,
        responseText: localHit.content,
        requestedModel: params.requestedModel,
        actualModel: localHit.modelId,
        cacheHit: true,
        seoAeoApplied: decision.seoAeoEnabled,
        fullPromptLengthEstimate: params.fullPromptLengthEstimate,
      });
      const event: ContentStudioMetricEvent = {
        id: `cs_loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        stage: params.stage,
        mode: params.brief.mode,
        topic: (params.brief.topic || "Conteúdo editorial").slice(0, 120),
        intent: intent.intent,
        seoAeoApplied: decision.seoAeoEnabled,
        requestedModel: params.requestedModel,
        actualModel: localHit.modelId,
        modelTier: decision.tier,
        cacheHit: true,
        latencyMs: 3,
        ...economics,
      };
      const updatedEvents = [...readLocalEvents(), event].slice(-MAX_METRIC_EVENTS);
      writeLocalEvents(updatedEvents);
      notifyMetricsUpdated();

      void apiFetch("/api/content-studio-metrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "record_event", event }),
      }).catch(() => {});

      return {
        content: localHit.content,
        model_used: `${localHit.modelLabel} (cache)`,
        fromCache: true,
        latencyMs: 3,
        decision,
        intent,
      };
    }
  }

  // 2. Chama o servidor (que também verifica o cache no KV antes de acionar OpenAI/OpenRouter)
  const result = await generateRaw(params.prompt, decision.actualModel, decision.maxTokens, {
    cacheKey,
    cacheTtlSeconds: policy.cacheTtlSeconds,
    bypassCache: !cacheEnabled,
    studioMeta: {
      stage: params.stage,
      mode: params.brief.mode,
      topic: (params.brief.topic || "Conteúdo editorial").slice(0, 120),
      intent: intent.intent,
      seoAeoApplied: decision.seoAeoEnabled,
      requestedModel: params.requestedModel,
      modelTier: decision.tier,
      fullPromptLengthEstimate: params.fullPromptLengthEstimate,
    },
  });

  if (cacheKey && result.content) {
    const modelLabel =
      AI_MODELS.find((m) => m.id === result.model_id)?.label ?? result.model_used;
    writeLocalPromptCache(cacheKey, {
      content: result.content,
      modelId: result.model_id,
      modelLabel,
      ttlSeconds: policy.cacheTtlSeconds,
    });
  }

  const economics = calculateCallEconomics({
    prompt: params.prompt,
    responseText: result.content,
    requestedModel: params.requestedModel,
    actualModel: result.model_id,
    cacheHit: result.fromCache,
    seoAeoApplied: decision.seoAeoEnabled,
    fullPromptLengthEstimate: params.fullPromptLengthEstimate,
  });

  const localEvent: ContentStudioMetricEvent = {
    id: `cs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    stage: params.stage,
    mode: params.brief.mode,
    topic: (params.brief.topic || "Conteúdo editorial").slice(0, 120),
    intent: intent.intent,
    seoAeoApplied: decision.seoAeoEnabled,
    requestedModel: params.requestedModel,
    actualModel: result.model_id,
    modelTier: decision.tier,
    cacheHit: result.fromCache,
    latencyMs: result.latencyMs,
    ...economics,
  };

  writeLocalEvents([...readLocalEvents(), localEvent].slice(-MAX_METRIC_EVENTS));
  notifyMetricsUpdated();

  return {
    content: result.content,
    model_used: result.fromCache ? `${result.model_used} (cache)` : result.model_used,
    fromCache: result.fromCache,
    latencyMs: result.latencyMs,
    decision,
    intent,
  };
}
