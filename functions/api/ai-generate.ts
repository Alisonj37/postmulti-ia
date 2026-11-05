// Proxy autenticado para geração de texto com Isolamento Estrito de Provedor,
// Rate Limiter por Usuário e por Tipo de Tarefa, e System Prompts Dinâmicos Multi-Idioma.
import { identificar, contaDaIdentidade, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { podeHerdarChaveDoDono, resolverChaveGeminiDoMapa } from "../../cf-shared/chavesDaConta";
import {
  CONTENT_STUDIO_METRICS_KEY,
  MAX_METRIC_EVENTS,
  calculateCallEconomics,
  type ContentIntentLevel,
  type ContentStudioMetricEvent,
  type ContentStudioStage,
  type ModelTier,
} from "../../cf-shared/contentStudioPrioritization";
import { chatCompletionBody, type ChatMessage } from "../../cf-shared/openaiChat";
import type { KVNamespace } from "../../cf-shared/kvStore";
import {
  buildRateLimitHeaders,
  checkAndRecordTokenQuota,
  detectTaskKind,
  enforceTaskBudget,
  formatStrictProviderError,
  type TaskComplexityKind,
} from "../../cf-shared/tokenGuard";
import {
  buildDynamicSystemPrompt,
  type PromptTaskDomain,
} from "../../cf-shared/promptManager";

type Provider = "openai" | "openrouter" | "gemini";
interface Env extends AcessoEnv {
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
}

interface StudioMetaPayload {
  stage?: ContentStudioStage;
  mode?: "article" | "review" | "comparativo";
  topic?: string;
  intent?: ContentIntentLevel;
  seoAeoApplied?: boolean;
  requestedModel?: string;
  modelTier?: ModelTier;
  fullPromptLengthEstimate?: number;
}

const PROVIDERS: Record<Provider, { url: string; key: string }> = {
  openai: { url: "https://api.openai.com/v1/chat/completions", key: "openai" },
  openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", key: "openrouter" },
  gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", key: "gemini" },
};
const cors = {
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  Vary: "Origin",
};
const json = (value: unknown, status = 200, extraHeaders?: Record<string, string>) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { ...cors, "content-type": "application/json", ...(extraHeaders || {}) },
  });

function mapTaskKindToPromptDomain(
  taskKind: TaskComplexityKind,
  explicitDomain?: string,
): PromptTaskDomain {
  if (
    explicitDomain === "max_agent" ||
    explicitDomain === "max_chat" ||
    explicitDomain === "social_post" ||
    explicitDomain === "video_script" ||
    explicitDomain === "video_edit" ||
    explicitDomain === "article" ||
    explicitDomain === "hashtags"
  ) {
    return explicitDomain;
  }
  switch (taskKind) {
    case "video_script":
      return "video_script";
    case "article_outline":
    case "article_section":
    case "long_article":
      return "article";
    case "max_agent_simple":
    case "max_agent_complex":
      return "max_agent";
    case "simple_chat":
    case "social_post":
    default:
      return "social_post";
  }
}

async function registrarEventoDeMetrica(
  kv: KVNamespace | undefined,
  meta: StudioMetaPayload | undefined,
  params: {
    promptText: string;
    outputText: string;
    actualModel: string;
    cacheHit: boolean;
    latencyMs: number;
  },
): Promise<ContentStudioMetricEvent | null> {
  if (!meta || !meta.stage) return null;
  const requestedModel = String(meta.requestedModel || params.actualModel).trim() || params.actualModel;
  const stage: ContentStudioStage =
    meta.stage === "outline" || meta.stage === "section" || meta.stage === "social"
      ? meta.stage
      : "article";
  const mode =
    meta.mode === "review" || meta.mode === "comparativo" ? meta.mode : "article";
  const intent: ContentIntentLevel = meta.intent === "low" ? "low" : "high";
  const seoAeoApplied = meta.seoAeoApplied !== false;
  const modelTier: ModelTier =
    meta.modelTier === "free" || meta.modelTier === "economy" || meta.modelTier === "standard" || meta.modelTier === "premium"
      ? meta.modelTier
      : "economy";

  const economics = calculateCallEconomics({
    prompt: params.promptText,
    responseText: params.outputText,
    requestedModel,
    actualModel: params.actualModel,
    cacheHit: params.cacheHit,
    seoAeoApplied,
    fullPromptLengthEstimate:
      typeof meta.fullPromptLengthEstimate === "number" && meta.fullPromptLengthEstimate > 0
        ? meta.fullPromptLengthEstimate
        : undefined,
  });

  const evento: ContentStudioMetricEvent = {
    id: `cs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    stage,
    mode,
    topic: String(meta.topic || "Conteúdo editorial").slice(0, 120),
    intent,
    seoAeoApplied,
    requestedModel,
    actualModel: params.actualModel,
    modelTier,
    cacheHit: params.cacheHit,
    latencyMs: Math.max(1, Math.round(params.latencyMs)),
    ...economics,
  };

  if (kv) {
    try {
      const raw = await kv.get(CONTENT_STUDIO_METRICS_KEY);
      const lista = raw ? (JSON.parse(raw) as ContentStudioMetricEvent[]) : [];
      const atualizada = [...(Array.isArray(lista) ? lista : []), evento].slice(-MAX_METRIC_EVENTS);
      await kv.put(CONTENT_STUDIO_METRICS_KEY, JSON.stringify(atualizada));
    } catch {
      // Falha de telemetria nunca interrompe a geração de conteúdo.
    }
  }
  return evento;
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  const startedAt = Date.now();
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const model = String(body.model || "").trim();
    const prompt = String(body.prompt || "").trim();
    if (!model || !prompt) return json({ error: "Modelo e prompt são obrigatórios" }, 400);
    if (prompt.length > 60_000) return json({ error: "Prompt muito longo" }, 413);

    // Determinação estrita do provedor a partir de body.provider ou prefixo do modelo
    const provider: Provider =
      body.provider === "openrouter"
        ? "openrouter"
        : body.provider === "gemini" || /^gemini/i.test(model)
          ? "gemini"
          : body.provider === "openai"
            ? "openai"
            : model.includes("/")
              ? "openrouter"
              : "openai";

    const cacheKey = typeof body.cacheKey === "string" ? body.cacheKey.trim().slice(0, 180) : "";
    const bypassCache = body.bypassCache === true;
    const cacheTtlSeconds = Math.min(
      Math.max(Number(body.cacheTtlSeconds) || 21_600, 300),
      604_800,
    );
    const studioMeta =
      body.studioMeta && typeof body.studioMeta === "object"
        ? (body.studioMeta as StudioMetaPayload)
        : undefined;

    const kv = kvDoPedido(env, identidade);
    const userId = contaDaIdentidade(identidade) ?? "owner";

    // 1. Consulta ao cache determinístico no KV antes de gastar tokens na API externa
    if (cacheKey && !bypassCache && kv) {
      const cachedRaw = await kv.get(cacheKey);
      if (cachedRaw) {
        let cachedContent = cachedRaw;
        try {
          const parsed = JSON.parse(cachedRaw) as { content?: string };
          if (typeof parsed?.content === "string") cachedContent = parsed.content;
        } catch {
          // Valor salvo como string simples
        }
        if (cachedContent.trim()) {
          const latencyMs = Math.max(2, Date.now() - startedAt);
          const metricEvent = await registrarEventoDeMetrica(kv, studioMeta, {
            promptText: prompt,
            outputText: cachedContent,
            actualModel: model,
            cacheHit: true,
            latencyMs,
          });
          return json(
            {
              content: cachedContent,
              fromCache: true,
              latencyMs,
              metricEvent,
            },
            200,
            { "X-PMIA-Cache": "HIT" },
          );
        }
      }
    }

    const raw = await kv?.get("api_keys");
    const keysMap = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const herdarEnv = podeHerdarChaveDoDono(env, identidade);
    const geminiResolved = resolverChaveGeminiDoMapa(keysMap, env, herdarEnv, body.geminiSlot);
    const openaiKey = (keysMap.openai || (herdarEnv ? env.OPENAI_API_KEY : "") || "").trim();
    const openrouterKey = (keysMap.openrouter || (herdarEnv ? env.OPENROUTER_API_KEY : "") || "").trim();

    const isGoogleKey = (k: string) => k.startsWith("AIza") || k.startsWith("AQ.");
    const effectiveGeminiKey = geminiResolved.key;
    const effectiveOpenaiKey = isGoogleKey(openaiKey) ? "" : openaiKey;

    const keyByProvider: Record<Provider, string> = {
      gemini: effectiveGeminiKey,
      openai: effectiveOpenaiKey,
      openrouter: openrouterKey,
    };

    // ISOLAMENTO ESTRITO DE PROVEDOR:
    // Se o usuário escolheu Gemini, SÓ usa Gemini. Se escolheu OpenAI, SÓ usa OpenAI.
    // Se escolheu OpenRouter, SÓ usa OpenRouter. NUNCA troca de provedor em silêncio!
    const key = keyByProvider[provider];
    const targetUrl = PROVIDERS[provider].url;
    const targetVendor: Provider = provider;
    let targetModel = model;

    if (targetVendor === "gemini") {
      targetModel = model.replace(/^google\//, "").startsWith("gemini")
        ? model.replace(/^google\//, "")
        : "gemini-3.8-flash";
    }

    if (!key) {
      const providerLabel =
        provider === "gemini"
          ? geminiResolved.slotLabel
          : provider === "openai"
            ? "OpenAI (ChatGPT)"
            : "OpenRouter";
      return json(
        {
          error: `Chave do provedor escolhido (${providerLabel}) não configurada. Adicione sua chave em Configurações → Central de APIs (ou alterne entre Gemini 1 e Gemini 2). Nenhum outro provedor foi usado para proteger seus créditos.`,
          code: "PROVIDER_KEY_MISSING",
          provider: targetVendor,
        },
        400,
      );
    }

    // 2. Orçamento de tokens por tipo de tarefa (Post Simples vs Roteiro vs Artigo 10k-14k tokens)
    const taskKind = detectTaskKind({
      stage: studioMeta?.stage,
      promptLength: prompt.length,
      requestedMaxTokens: Number(body.maxTokens) || undefined,
    });
    const budgeted = enforceTaskBudget(prompt, Number(body.maxTokens) || undefined, taskKind);

    // 3. Rate Limit & Quota de Tokens por Usuário e por Tipo de Tarefa (com bloqueio automático)
    const quotaCheck = await checkAndRecordTokenQuota(
      kv,
      userId,
      targetVendor,
      budgeted.estimatedInputTokens + budgeted.maxTokens,
      taskKind,
    );
    const rateHeaders = buildRateLimitHeaders(quotaCheck, taskKind);
    if (!quotaCheck.allowed) {
      return json(
        {
          error: quotaCheck.reason,
          code: quotaCheck.code || "RATE_LIMIT_EXCEEDED",
          provider: targetVendor,
          taskKind,
          retryAfterSeconds: quotaCheck.retryAfterSeconds,
          usedTokens: quotaCheck.usedTokens,
          maxTokens: quotaCheck.maxTokens,
        },
        429,
        rateHeaders,
      );
    }

    // 4. Adaptação Dinâmica de System Prompt conforme o idioma ativo no IdiomaProvider
    const requestedLanguage = typeof body.language === "string" ? body.language.trim() : undefined;
    const baseSystemPrompt = typeof body.systemPrompt === "string" ? body.systemPrompt.trim() : undefined;
    const promptDomain = mapTaskKindToPromptDomain(
      taskKind,
      typeof body.taskDomain === "string" ? body.taskDomain : undefined,
    );

    const messages: ChatMessage[] = [];
    if (requestedLanguage || baseSystemPrompt) {
      const dynamicSystemPrompt = buildDynamicSystemPrompt({
        task: promptDomain,
        language: requestedLanguage,
        baseSystemPrompt,
      });
      messages.push({ role: "system", content: dynamicSystemPrompt });
    }
    messages.push({ role: "user", content: budgeted.prompt });

    const headers: Record<string, string> = {
      authorization: "Bearer " + key,
      "content-type": "application/json",
    };
    if (targetVendor === "openrouter") {
      headers["HTTP-Referer"] = new URL(request.url).origin;
      headers["X-Title"] = "PostMulti IA";
    }
    const maxTokens = budgeted.maxTokens;
    const temperature = Math.min(Math.max(Number(body.temperature) || 0.75, 0), 2);
    let response = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(
        chatCompletionBody(targetVendor, {
          model: targetModel,
          messages,
          maxTokens,
          temperature,
          reasoningEffort: targetVendor === "openai" ? "low" : undefined,
        }),
      ),
    });
    let text = await response.text();
    if (!response.ok && targetVendor === "openai" && response.status === 400 && /reasoning_effort/i.test(text)) {
      response = await fetch(targetUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(
          chatCompletionBody(targetVendor, {
            model: targetModel,
            messages,
            maxTokens,
            temperature,
          }),
        ),
      });
      text = await response.text();
    }
    // Se o alias de modelo dentro do MESMO provedor não existir (404), ajusta apenas o nome do modelo DENTRO do mesmo provedor:
    if (
      !response.ok &&
      targetVendor === "openai" &&
      (response.status === 404 || (response.status === 400 && /model_not_found|does not exist/i.test(text))) &&
      targetModel !== "gpt-4o-mini"
    ) {
      targetModel = "gpt-4o-mini";
      response = await fetch(targetUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(
          chatCompletionBody(targetVendor, {
            model: targetModel,
            messages,
            maxTokens,
            temperature,
          }),
        ),
      });
      text = await response.text();
    }
    if (!response.ok && targetVendor === "gemini" && (response.status === 404 || response.status === 400)) {
      const geminiFallbacks = ["gemini-2.5-flash", "gemini-flash-latest", "gemini-2.0-flash"].filter(
        (m) => m !== targetModel,
      );
      for (const fallbackGeminiModel of geminiFallbacks) {
        targetModel = fallbackGeminiModel;
        response = await fetch(targetUrl, {
          method: "POST",
          headers,
          body: JSON.stringify(
            chatCompletionBody(targetVendor, {
              model: targetModel,
              messages,
              maxTokens,
              temperature,
            }),
          ),
        });
        text = await response.text();
        if (response.ok) break;
      }
    }
    if (!response.ok) {
      const statusOut =
        response.status === 429 ? 429 : response.status === 401 || response.status === 402 ? 402 : 502;
      return json(
        {
          error: formatStrictProviderError(targetVendor, response.status, text),
          code: statusOut === 429 || statusOut === 402 ? "PROVIDER_QUOTA_EXCEEDED" : "PROVIDER_ERROR",
          provider: targetVendor,
          taskKind,
        },
        statusOut,
        rateHeaders,
      );
    }
    const data = JSON.parse(text) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content?.trim() || "";
    const latencyMs = Math.max(5, Date.now() - startedAt);

    if (cacheKey && content && kv) {
      try {
        await kv.put(
          cacheKey,
          JSON.stringify({ content, model, cachedAt: new Date().toISOString() }),
          { expirationTtl: cacheTtlSeconds },
        );
      } catch {
        // Ignora erro de gravação de cache
      }
    }

    const metricEvent = await registrarEventoDeMetrica(kv, studioMeta, {
      promptText: prompt,
      outputText: content,
      actualModel: model,
      cacheHit: false,
      latencyMs,
    });

    return json(
      {
        content,
        fromCache: false,
        latencyMs,
        metricEvent,
      },
      200,
      { "X-PMIA-Cache": "MISS", ...rateHeaders },
    );
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 500);
  }
};
