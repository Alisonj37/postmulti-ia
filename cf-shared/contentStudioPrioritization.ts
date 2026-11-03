// Sistema de cache, classificação de intenção e priorização de modelos de IA
// do Content Studio.
//
// POR QUE ISTO EXISTE:
//
// Nem todo conteúdo exige o mesmo peso de prompt nem o mesmo modelo:
// 1. Conteúdos de ALTA INTENÇÃO (reviews de produtos, comparativos de compra e
//    artigos comerciais/transacionais ou guias decisivos) precisam da pilha
//    completa de SEO + AEO (resposta destacada de 40–60 palavras, cabeçalhos
//    em pergunta, pontos-chave autossuficientes, FAQ estruturada) e de um
//    modelo forte no planejamento da pauta.
// 2. Conteúdos de BAIXA INTENÇÃO (notícias rápidas, notas informativas curtas,
//    atualizações casuais sem intenção de compra/decisão) gastavam milhares de
//    tokens extras de entrada e de raciocínio invisível gerando blocos AEO/GEO
//    pesados e rodando em modelos caros (Terra, Sol, Claude).
// 3. Mesmo num artigo longo de alta intenção, a PAUTA decide a estrutura, as
//    notas e a FAQ; as seções intermediárias já recebem o ângulo mastigado e
//    podem rodar num modelo rápido e econômico sem perda de qualidade.
// 4. Briefings repetidos (ou retentativas de seções idênticas) batiam na API
//    toda vez, consumindo tokens e créditos mensais do plano à toa.

import type { ContentBrief, ContentMode } from "./contentStudio";

export type ContentIntentLevel = "high" | "low";
export type PrioritizationMode = "smart" | "max_saver" | "manual";
export type SeoAeoPolicy = "high_intent_only" | "always";
export type ContentStudioStage = "article" | "outline" | "section" | "social";
export type ModelTier = "free" | "economy" | "standard" | "premium";

export interface ContentStudioPolicy {
  prioritizationMode: PrioritizationMode;
  seoAeoPolicy: SeoAeoPolicy;
  cacheEnabled: boolean;
  cacheTtlSeconds: number;
  /** Incrementado ao limpar o cache para invalidar chaves antigas instantaneamente. */
  cacheVersion: number;
  updatedAt: string;
}

export const CONTENT_STUDIO_POLICY_KEY = "content_studio:policy:v1";
export const CONTENT_STUDIO_METRICS_KEY = "content_studio:metrics_events:v1";
export const CONTENT_STUDIO_CACHE_PREFIX = "content_studio:ai_cache:v1:";
export const MAX_METRIC_EVENTS = 120;

export const DEFAULT_CONTENT_STUDIO_POLICY: ContentStudioPolicy = {
  prioritizationMode: "smart",
  seoAeoPolicy: "high_intent_only",
  cacheEnabled: true,
  cacheTtlSeconds: 6 * 60 * 60, // 6 horas
  cacheVersion: 1,
  updatedAt: "2026-10-01T00:00:00.000Z",
};

export interface IntentAnalysis {
  intent: ContentIntentLevel;
  /** Pontuação de intenção comercial/busca de 0 a 100. */
  score: number;
  /** Motivos legíveis que justificam a classificação. */
  reasons: string[];
  /** Define se a pilha completa de SEO/AEO/GEO deve ser injetada no prompt. */
  seoAeoEnabled: boolean;
}

export interface ModelPricingSpec {
  id: string;
  provider: "openai" | "openrouter" | "gemini";
  label: string;
  tier: ModelTier;
  /** US$ por 1 milhão de tokens de entrada. */
  inputUsdPer1M: number;
  /** US$ por 1 milhão de tokens de saída. */
  outputUsdPer1M: number;
}

export const MODEL_CATALOG_PRICING: Record<string, ModelPricingSpec> = {
  "gemini-2.5-flash": {
    id: "gemini-2.5-flash",
    provider: "gemini",
    label: "Gemini 2.5 Flash",
    tier: "economy",
    inputUsdPer1M: 0.15,
    outputUsdPer1M: 0.6,
  },
  "gemini-2.5-pro": {
    id: "gemini-2.5-pro",
    provider: "gemini",
    label: "Gemini 2.5 Pro",
    tier: "premium",
    inputUsdPer1M: 1.25,
    outputUsdPer1M: 5.0,
  },
  "gemini-3.8-flash": {
    id: "gemini-3.8-flash",
    provider: "gemini",
    label: "Gemini 3.8 Flash",
    tier: "economy",
    inputUsdPer1M: 0.15,
    outputUsdPer1M: 0.6,
  },
  "openrouter/free": {
    id: "openrouter/free",
    provider: "openrouter",
    label: "OpenRouter Grátis",
    tier: "free",
    inputUsdPer1M: 0,
    outputUsdPer1M: 0,
  },
  "gpt-5.6-luna": {
    id: "gpt-5.6-luna",
    provider: "openai",
    label: "GPT-5.6 Luna",
    tier: "economy",
    inputUsdPer1M: 0.2,
    outputUsdPer1M: 1.2,
  },
  "google/gemini-3.6-flash": {
    id: "google/gemini-3.6-flash",
    provider: "openrouter",
    label: "Gemini 3.6 Flash",
    tier: "economy",
    inputUsdPer1M: 0.15,
    outputUsdPer1M: 0.6,
  },
  "meta-llama/llama-4-maverick": {
    id: "meta-llama/llama-4-maverick",
    provider: "openrouter",
    label: "Llama 4 Maverick",
    tier: "economy",
    inputUsdPer1M: 0.25,
    outputUsdPer1M: 0.85,
  },
  "deepseek/deepseek-v4-pro": {
    id: "deepseek/deepseek-v4-pro",
    provider: "openrouter",
    label: "DeepSeek V4 Pro",
    tier: "standard",
    inputUsdPer1M: 0.55,
    outputUsdPer1M: 2.19,
  },
  "openrouter/auto": {
    id: "openrouter/auto",
    provider: "openrouter",
    label: "OpenRouter Auto",
    tier: "standard",
    inputUsdPer1M: 1.0,
    outputUsdPer1M: 4.0,
  },
  "gpt-5.4": {
    id: "gpt-5.4",
    provider: "openai",
    label: "GPT-5.4",
    tier: "standard",
    inputUsdPer1M: 1.25,
    outputUsdPer1M: 5.0,
  },
  "gpt-5.5": {
    id: "gpt-5.5",
    provider: "openai",
    label: "GPT-5.5",
    tier: "premium",
    inputUsdPer1M: 2.0,
    outputUsdPer1M: 8.0,
  },
  "gpt-5.6-terra": {
    id: "gpt-5.6-terra",
    provider: "openai",
    label: "GPT-5.6 Terra",
    tier: "premium",
    inputUsdPer1M: 2.0,
    outputUsdPer1M: 12.0,
  },
  "anthropic/claude-sonnet-5": {
    id: "anthropic/claude-sonnet-5",
    provider: "openrouter",
    label: "Claude Sonnet 5",
    tier: "premium",
    inputUsdPer1M: 3.0,
    outputUsdPer1M: 15.0,
  },
  "gpt-5.5-pro": {
    id: "gpt-5.5-pro",
    provider: "openai",
    label: "GPT-5.5 Pro",
    tier: "premium",
    inputUsdPer1M: 3.5,
    outputUsdPer1M: 14.0,
  },
  "gpt-5.6-sol": {
    id: "gpt-5.6-sol",
    provider: "openai",
    label: "GPT-5.6 Sol",
    tier: "premium",
    inputUsdPer1M: 5.0,
    outputUsdPer1M: 20.0,
  },
};

const HIGH_INTENT_PATTERNS: { pattern: RegExp; weight: number; reason: string }[] = [
  {
    pattern: /\b(vale a pena|compensa|é bom|e bom|funciona mesmo|é confiável|e confiavel)\b/i,
    weight: 45,
    reason: "Busca de decisão de compra (\"vale a pena / funciona\")",
  },
  {
    pattern: /\b(melhor|melhores|top\s+\d+|ranking|qual escolher|como escolher|qual comprar|onde comprar)\b/i,
    weight: 45,
    reason: "Intenção comercial de escolha ou comparação",
  },
  {
    pattern: /\b(preço|preco|custo|custo-benef[íi]cio|barato|promo[çc][ãa]o|desconto|cupom|comprar)\b/i,
    weight: 35,
    reason: "Intenção transacional focada em preço/custo-benefício",
  },
  {
    pattern: /\b(vs\.?|versus|comparativo|diferen[çc]a entre|ou\b.*\?)\b/i,
    weight: 40,
    reason: "Comparação direta entre alternativas",
  },
  {
    pattern: /\b(review|an[áa]lise completa|ficha t[ée]cnica|pr[óo]s e contras|vantagens e desvantagens)\b/i,
    weight: 40,
    reason: "Busca por análise aprofundada de produto ou serviço",
  },
  {
    pattern: /\b(guia completo|passo a passo|como fazer|como configurar|tutorial|definitivo)\b/i,
    weight: 30,
    reason: "Busca de alta intenção por resposta estruturada (AEO)",
  },
];

const LOW_INTENT_PATTERNS: { pattern: RegExp; penalty: number; reason: string }[] = [
  {
    pattern: /\b(not[íi]cia|ultimas noticias|últimas notícias|hoje|ontem|anunciou|lan[çc]amento r[áa]pido|resumo do dia|curiosidade|meme|agenda)\b/i,
    penalty: 25,
    reason: "Conteúdo efêmero/noticioso de giro rápido",
  },
  {
    pattern: /\b(aviso|comunicado|nota r[áa]pida|atualiza[çc][ãa]o breve|bastidores)\b/i,
    penalty: 25,
    reason: "Nota informativa curta sem intenção transacional",
  },
];

export function sanitizePolicy(raw: Partial<ContentStudioPolicy> | null | undefined): ContentStudioPolicy {
  const mode = raw?.prioritizationMode;
  const seoPolicy = raw?.seoAeoPolicy;
  const ttl = Number(raw?.cacheTtlSeconds);
  const validTtl = Number.isFinite(ttl) && ttl >= 300 && ttl <= 7 * 86400 ? Math.round(ttl) : DEFAULT_CONTENT_STUDIO_POLICY.cacheTtlSeconds;
  const version = Number(raw?.cacheVersion);
  return {
    prioritizationMode: mode === "smart" || mode === "max_saver" || mode === "manual" ? mode : DEFAULT_CONTENT_STUDIO_POLICY.prioritizationMode,
    seoAeoPolicy: seoPolicy === "high_intent_only" || seoPolicy === "always" ? seoPolicy : DEFAULT_CONTENT_STUDIO_POLICY.seoAeoPolicy,
    cacheEnabled: raw?.cacheEnabled !== undefined ? Boolean(raw.cacheEnabled) : DEFAULT_CONTENT_STUDIO_POLICY.cacheEnabled,
    cacheTtlSeconds: validTtl,
    cacheVersion: Number.isInteger(version) && version >= 1 ? version : 1,
    updatedAt: typeof raw?.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
  };
}

/**
 * Classifica a intenção do conteúdo a partir do briefing.
 *
 * - Reviews e comparativos são sempre de alta intenção (o leitor está decidindo
 *   uma compra).
 * - Artigos comuns ganham alta intenção quando trazem sinais transacionais,
 *   comparativos, dúvidas de decisão ("vale a pena", "melhor", "como escolher",
 *   "guia completo", "como fazer"), palavra-chave comercial ou CTA configurada.
 * - Artigos informativos rápidos ou sem sinais de busca competitiva entram como
 *   baixa intenção para economizar tokens de entrada e saída.
 */
export function classifyContentIntent(
  brief: Pick<ContentBrief, "mode" | "topic" | "keyword" | "audience" | "ctaUrl" | "product" | "products">,
  seoAeoPolicy: SeoAeoPolicy = "high_intent_only",
): IntentAnalysis {
  const reasons: string[] = [];
  let score = 20;

  if (brief.mode === "review") {
    score = 92;
    reasons.push("Modo Review de produto (alta intenção de compra)");
  } else if (brief.mode === "comparativo") {
    score = 95;
    reasons.push("Modo Comparativo de produtos (decisão direta de compra)");
  } else {
    const combined = `${brief.topic || ""} ${brief.keyword || ""} ${brief.audience || ""}`.trim();

    for (const rule of HIGH_INTENT_PATTERNS) {
      if (rule.pattern.test(combined)) {
        score += rule.weight;
        reasons.push(rule.reason);
      }
    }

    for (const rule of LOW_INTENT_PATTERNS) {
      if (rule.pattern.test(combined)) {
        score -= rule.penalty;
        reasons.push(rule.reason);
      }
    }

    if (brief.ctaUrl?.trim() || brief.product?.name?.trim() || (brief.products && brief.products.length > 0)) {
      score += 35;
      reasons.push("Possui produto ou CTA de conversão associado");
    }

    const kwWords = (brief.keyword || "").trim().split(/\s+/).filter(Boolean).length;
    if (kwWords >= 3) {
      score += 20;
      reasons.push("Palavra-chave de cauda longa (busca específica)");
    } else if (kwWords >= 2) {
      score += 10;
    }
  }

  const clampedScore = Math.max(5, Math.min(100, score));
  const intent: ContentIntentLevel = clampedScore >= 50 ? "high" : "low";

  if (reasons.length === 0) {
    reasons.push(
      intent === "high"
        ? "Conteúdo com potencial de ranqueamento em busca e resposta direta"
        : "Conteúdo informacional direto — sem sinais de intenção comercial/transacional",
    );
  }

  const seoAeoEnabled = seoAeoPolicy === "always" ? true : intent === "high";

  return {
    intent,
    score: clampedScore,
    reasons,
    seoAeoEnabled,
  };
}

export function getModelPricing(modelId: string): ModelPricingSpec {
  const clean = (modelId || "").trim();
  if (MODEL_CATALOG_PRICING[clean]) return MODEL_CATALOG_PRICING[clean];
  const withoutPrefix = clean.replace(/^openai\//i, "");
  if (MODEL_CATALOG_PRICING[withoutPrefix]) return MODEL_CATALOG_PRICING[withoutPrefix];
  if (/^gemini/i.test(clean)) {
    return {
      id: clean,
      provider: "gemini",
      label: clean,
      tier: /pro/i.test(clean) ? "premium" : "economy",
      inputUsdPer1M: /pro/i.test(clean) ? 1.25 : 0.15,
      outputUsdPer1M: /pro/i.test(clean) ? 5.0 : 0.6,
    };
  }
  return {
    id: clean || "gpt-5.6-luna",
    provider: clean.includes("/") ? "openrouter" : "openai",
    label: clean || "GPT-5.6 Luna",
    tier: "economy",
    inputUsdPer1M: 0.25,
    outputUsdPer1M: 1.25,
  };
}

export interface PrioritizedModelDecision {
  requestedModel: string;
  actualModel: string;
  provider: "openai" | "openrouter" | "gemini";
  tier: ModelTier;
  downgraded: boolean;
  maxTokens: number;
  baseMaxTokens: number;
  seoAeoEnabled: boolean;
  reason: string;
}

/**
 * Seleciona o modelo ideal e o teto de tokens para uma etapa do Content Studio,
 * reduzindo custos sem sacrificar a qualidade onde há alta intenção.
 * IMPORTANTE: Mantém estritamente o mesmo provedor do modelo solicitado (sem fallback entre provedores).
 */
export function selectPrioritizedModel(params: {
  requestedModel: string;
  stage: ContentStudioStage;
  intent: ContentIntentLevel;
  baseMaxTokens: number;
  policy?: Partial<ContentStudioPolicy>;
}): PrioritizedModelDecision {
  const policy = sanitizePolicy(params.policy);
  const requestedSpec = getModelPricing(params.requestedModel);
  const seoAeoEnabled = policy.seoAeoPolicy === "always" ? true : params.intent === "high";

  // Em conteúdos sem SEO/AEO pesado (baixa intenção), o orçamento de saída pode
  // ser reduzido em 30% porque não há FAQ longa, tabela GEO nem pontos-chave extensos.
  const tokenMultiplier = seoAeoEnabled ? 1 : 0.7;
  const adjustedMaxTokens = Math.max(500, Math.round(params.baseMaxTokens * tokenMultiplier));

  if (policy.prioritizationMode === "manual") {
    return {
      requestedModel: requestedSpec.id,
      actualModel: requestedSpec.id,
      provider: requestedSpec.provider,
      tier: requestedSpec.tier,
      downgraded: false,
      maxTokens: adjustedMaxTokens,
      baseMaxTokens: params.baseMaxTokens,
      seoAeoEnabled,
      reason: "Modo manual: mantendo exatamente o modelo selecionado pelo usuário.",
    };
  }

  const economyForProvider = (provider: "openai" | "openrouter" | "gemini"): ModelPricingSpec => {
    if (provider === "gemini") return MODEL_CATALOG_PRICING["gemini-2.5-flash"];
    if (provider === "openai") return MODEL_CATALOG_PRICING["gpt-5.6-luna"];
    return MODEL_CATALOG_PRICING["google/gemini-3.6-flash"];
  };

  if (policy.prioritizationMode === "max_saver") {
    const target =
      requestedSpec.provider === "openrouter"
        ? MODEL_CATALOG_PRICING["openrouter/free"]
        : requestedSpec.provider === "gemini"
          ? MODEL_CATALOG_PRICING["gemini-2.5-flash"]
          : MODEL_CATALOG_PRICING["gpt-5.6-luna"];
    return {
      requestedModel: requestedSpec.id,
      actualModel: target.id,
      provider: target.provider,
      tier: target.tier,
      downgraded: target.id !== requestedSpec.id,
      maxTokens: adjustedMaxTokens,
      baseMaxTokens: params.baseMaxTokens,
      seoAeoEnabled,
      reason: `Máxima economia: usando ${target.label} para minimizar consumo de tokens e créditos.`,
    };
  }

  // Modo "smart" (Economia Inteligente):
  // 1. Se a intenção for BAIXA ("low"), nunca queima modelo premium/standard:
  //    cai direto para o modelo econômico do mesmo provedor.
  if (params.intent === "low") {
    if (requestedSpec.tier === "premium" || requestedSpec.tier === "standard") {
      const target = economyForProvider(requestedSpec.provider);
      return {
        requestedModel: requestedSpec.id,
        actualModel: target.id,
        provider: target.provider,
        tier: target.tier,
        downgraded: target.id !== requestedSpec.id,
        maxTokens: adjustedMaxTokens,
        baseMaxTokens: params.baseMaxTokens,
        seoAeoEnabled,
        reason: `Baixa intenção detectada: priorizando ${target.label} e modo enxuto (sem sobrecarga AEO/GEO).`,
      };
    }
    return {
      requestedModel: requestedSpec.id,
      actualModel: requestedSpec.id,
      provider: requestedSpec.provider,
      tier: requestedSpec.tier,
      downgraded: false,
      maxTokens: adjustedMaxTokens,
      baseMaxTokens: params.baseMaxTokens,
      seoAeoEnabled,
      reason: "Baixa intenção: mantendo modelo econômico com orçamento de tokens reduzido.",
    };
  }

  // 2. Se a intenção for ALTA ("high"):
  //    - Etapas "section" (seções intermediárias já pautadas) e "social" (post
  //      derivado do artigo pronto) rodam no modelo econômico do provedor.
  if (params.stage === "section" || params.stage === "social") {
    if (requestedSpec.tier === "premium" || requestedSpec.tier === "standard") {
      const target = economyForProvider(requestedSpec.provider);
      return {
        requestedModel: requestedSpec.id,
        actualModel: target.id,
        provider: target.provider,
        tier: target.tier,
        downgraded: target.id !== requestedSpec.id,
        maxTokens: adjustedMaxTokens,
        baseMaxTokens: params.baseMaxTokens,
        seoAeoEnabled,
        reason:
          params.stage === "section"
            ? `Seção pautada: usando ${target.label} (a estrutura SEO/AEO já foi travada na pauta).`
            : `Post social derivado: usando ${target.label} para economizar tokens.`,
      };
    }
  }

  //    - Etapas "outline" e "article" de alta intenção: se o usuário deixou em
  //      "openrouter/auto" (que pode escolher modelo caro sem aviso), fixa em
  //      DeepSeek V4 Pro (alta qualidade SEO/AEO por fração do preço). Caso
  //      contrário, respeita o modelo escolhido pelo usuário para a pauta/artigo.
  if (requestedSpec.id === "openrouter/auto") {
    const target = MODEL_CATALOG_PRICING["deepseek/deepseek-v4-pro"];
    return {
      requestedModel: requestedSpec.id,
      actualModel: target.id,
      provider: target.provider,
      tier: target.tier,
      downgraded: true,
      maxTokens: adjustedMaxTokens,
      baseMaxTokens: params.baseMaxTokens,
      seoAeoEnabled: true,
      reason: `Alta intenção: fixando ${target.label} para SEO/AEO completo com custo previsível.`,
    };
  }

  return {
    requestedModel: requestedSpec.id,
    actualModel: requestedSpec.id,
    provider: requestedSpec.provider,
    tier: requestedSpec.tier,
    downgraded: false,
    maxTokens: adjustedMaxTokens,
    baseMaxTokens: params.baseMaxTokens,
    seoAeoEnabled: true,
    reason: `Alta intenção: SEO/AEO completo ativo com ${requestedSpec.label}.`,
  };
}

/** Estimativa determinística de tokens (~3,8 caracteres por token em português + HTML). */
export function estimateTokens(text: string): number {
  const clean = (text || "").trim();
  if (!clean) return 0;
  return Math.max(1, Math.ceil(clean.length / 3.8));
}

/**
 * Gera chave determinística de cache para um prompt + modelo + versão de cache.
 * Normaliza espaços em branco para que pequenas diferenças de formatação não
 * gerem cache miss.
 */
export function buildPromptCacheKey(params: {
  prompt: string;
  model: string;
  cacheVersion?: number;
}): string {
  const normalizedPrompt = (params.prompt || "").trim().replace(/\s+/g, " ");
  const normalizedModel = (params.model || "").trim().toLowerCase();
  const version = params.cacheVersion ?? 1;
  const payload = `v${version}|${normalizedModel}|${normalizedPrompt}`;

  // Hash FNV-1a duplo (64-bit em hex) síncrono e determinístico em qualquer runtime (Browser + Worker).
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const hex2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${CONTENT_STUDIO_CACHE_PREFIX}v${version}_${hex1}${hex2}_${payload.length}`;
}

export interface ContentStudioMetricEvent {
  id: string;
  timestamp: string;
  stage: ContentStudioStage;
  mode: ContentMode;
  topic: string;
  intent: ContentIntentLevel;
  seoAeoApplied: boolean;
  requestedModel: string;
  actualModel: string;
  modelTier: ModelTier;
  cacheHit: boolean;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  tokensSaved: number;
  costUsd: number;
  savedUsd: number;
}

export interface ContentStudioMetricsSummary {
  totalRequests: number;
  cacheHits: number;
  cacheMisses: number;
  /** De 0 a 100. */
  cacheHitRate: number;
  avgLatencyMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokensUsed: number;
  totalTokensSaved: number;
  totalCostUsd: number;
  totalSavedUsd: number;
  highIntentCount: number;
  lowIntentCount: number;
  seoAeoActiveCount: number;
  seoAeoSkippedCount: number;
  byModelTier: Record<ModelTier, number>;
  byStage: Record<ContentStudioStage, number>;
  recentEvents: ContentStudioMetricEvent[];
}

/**
 * Calcula o custo real e a economia obtida por cache, redução de prompt (baixa
 * intenção) e priorização de modelo mais barato.
 */
export function calculateCallEconomics(params: {
  prompt: string;
  responseText: string;
  requestedModel: string;
  actualModel: string;
  cacheHit: boolean;
  seoAeoApplied: boolean;
  fullPromptLengthEstimate?: number;
}): {
  inputTokens: number;
  outputTokens: number;
  tokensSaved: number;
  costUsd: number;
  savedUsd: number;
} {
  const promptTokens = estimateTokens(params.prompt);
  const responseTokens = estimateTokens(params.responseText);

  const requestedSpec = getModelPricing(params.requestedModel);
  const actualSpec = getModelPricing(params.actualModel);

  // Quanto teria custado no modelo originalmente pedido e sem otimização de prompt:
  const unoptimizedInputTokens =
    !params.seoAeoApplied && params.fullPromptLengthEstimate && params.fullPromptLengthEstimate > params.prompt.length
      ? estimateTokens("x".repeat(params.fullPromptLengthEstimate))
      : !params.seoAeoApplied
        ? Math.round(promptTokens * 1.38)
        : promptTokens;

  const unoptimizedOutputTokens = !params.seoAeoApplied
    ? Math.round(responseTokens * 1.35)
    : responseTokens;

  const baselineCostUsd =
    (unoptimizedInputTokens / 1_000_000) * requestedSpec.inputUsdPer1M +
    (unoptimizedOutputTokens / 1_000_000) * requestedSpec.outputUsdPer1M;

  if (params.cacheHit) {
    return {
      inputTokens: 0,
      outputTokens: 0,
      tokensSaved: unoptimizedInputTokens + unoptimizedOutputTokens,
      costUsd: 0,
      savedUsd: Math.round(baselineCostUsd * 10000) / 10000,
    };
  }

  const actualCostUsd =
    (promptTokens / 1_000_000) * actualSpec.inputUsdPer1M +
    (responseTokens / 1_000_000) * actualSpec.outputUsdPer1M;

  const tokensSaved = Math.max(
    0,
    unoptimizedInputTokens + unoptimizedOutputTokens - (promptTokens + responseTokens),
  );
  const savedUsd = Math.max(0, baselineCostUsd - actualCostUsd);

  return {
    inputTokens: promptTokens,
    outputTokens: responseTokens,
    tokensSaved,
    costUsd: Math.round(actualCostUsd * 10000) / 10000,
    savedUsd: Math.round(savedUsd * 10000) / 10000,
  };
}

export function summarizeContentStudioMetrics(events: ContentStudioMetricEvent[]): ContentStudioMetricsSummary {
  const valid = Array.isArray(events) ? events : [];
  const totalRequests = valid.length;
  let cacheHits = 0;
  let totalLatencyMs = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalTokensSaved = 0;
  let totalCostUsd = 0;
  let totalSavedUsd = 0;
  let highIntentCount = 0;
  let lowIntentCount = 0;
  let seoAeoActiveCount = 0;
  let seoAeoSkippedCount = 0;

  const byModelTier: Record<ModelTier, number> = {
    free: 0,
    economy: 0,
    standard: 0,
    premium: 0,
  };
  const byStage: Record<ContentStudioStage, number> = {
    article: 0,
    outline: 0,
    section: 0,
    social: 0,
  };

  for (const ev of valid) {
    if (ev.cacheHit) cacheHits++;
    totalLatencyMs += Math.max(0, Number(ev.latencyMs) || 0);
    totalInputTokens += Math.max(0, Number(ev.inputTokens) || 0);
    totalOutputTokens += Math.max(0, Number(ev.outputTokens) || 0);
    totalTokensSaved += Math.max(0, Number(ev.tokensSaved) || 0);
    totalCostUsd += Math.max(0, Number(ev.costUsd) || 0);
    totalSavedUsd += Math.max(0, Number(ev.savedUsd) || 0);

    if (ev.intent === "high") highIntentCount++;
    else lowIntentCount++;

    if (ev.seoAeoApplied) seoAeoActiveCount++;
    else seoAeoSkippedCount++;

    if (ev.modelTier in byModelTier) byModelTier[ev.modelTier]++;
    if (ev.stage in byStage) byStage[ev.stage]++;
  }

  const cacheMisses = totalRequests - cacheHits;
  const cacheHitRate = totalRequests > 0 ? Math.round((cacheHits / totalRequests) * 100) : 0;
  const avgLatencyMs = totalRequests > 0 ? Math.round(totalLatencyMs / totalRequests) : 0;

  return {
    totalRequests,
    cacheHits,
    cacheMisses,
    cacheHitRate,
    avgLatencyMs,
    totalInputTokens,
    totalOutputTokens,
    totalTokensUsed: totalInputTokens + totalOutputTokens,
    totalTokensSaved,
    totalCostUsd: Math.round(totalCostUsd * 10000) / 10000,
    totalSavedUsd: Math.round(totalSavedUsd * 10000) / 10000,
    highIntentCount,
    lowIntentCount,
    seoAeoActiveCount,
    seoAeoSkippedCount,
    byModelTier,
    byStage,
    recentEvents: valid.slice(-25).reverse(),
  };
}
