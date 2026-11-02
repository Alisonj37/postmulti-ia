// Proxy autenticado para geração de texto. O navegador escolhe provedor/modelo,
// mas a credencial é resolvida exclusivamente no KV da própria conta.
// Suporta cache determinístico por prompt+modelo e telemetria de créditos/latência
// do Content Studio em tempo real.
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { podeHerdarChaveDoDono } from "../../cf-shared/chavesDaConta";
import {
  CONTENT_STUDIO_METRICS_KEY,
  MAX_METRIC_EVENTS,
  calculateCallEconomics,
  type ContentIntentLevel,
  type ContentStudioMetricEvent,
  type ContentStudioStage,
  type ModelTier,
} from "../../cf-shared/contentStudioPrioritization";
import { chatCompletionBody } from "../../cf-shared/openaiChat";
import type { KVNamespace } from "../../cf-shared/kvStore";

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
    const provider: Provider =
      body.provider === "openrouter"
        ? "openrouter"
        : body.provider === "gemini"
          ? "gemini"
          : "openai";
    const model = String(body.model || "").trim();
    const prompt = String(body.prompt || "").trim();
    if (!model || !prompt) return json({ error: "Modelo e prompt são obrigatórios" }, 400);
    if (prompt.length > 60_000) return json({ error: "Prompt muito longo" }, 413);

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
    const geminiKey = (keysMap.gemini || (herdarEnv ? env.GEMINI_API_KEY : "") || "").trim();
    const openaiKey = (keysMap.openai || (herdarEnv ? env.OPENAI_API_KEY : "") || "").trim();
    const openrouterKey = (keysMap.openrouter || (herdarEnv ? env.OPENROUTER_API_KEY : "") || "").trim();

    const keyByProvider: Record<Provider, string> = {
      gemini: geminiKey,
      openai: openaiKey,
      openrouter: openrouterKey,
    };

    let key = keyByProvider[provider];
    let targetUrl = PROVIDERS[provider].url;
    let targetVendor: Provider = provider;
    let targetModel = model;

    const isGoogleKey = (k: string) => k.startsWith("AIza") || k.startsWith("AQ.");

    if (targetVendor === "openai" && isGoogleKey(key)) {
      key = geminiKey || key;
      targetUrl = PROVIDERS.gemini.url;
      targetVendor = "gemini";
      targetModel = model.startsWith("gemini") ? model : "gemini-2.5-flash";
    } else if (targetVendor === "gemini" && key) {
      targetUrl = PROVIDERS.gemini.url;
      targetModel = model.replace(/^google\//, "").startsWith("gemini")
        ? model.replace(/^google\//, "")
        : "gemini-2.5-flash";
    } else if (!key && geminiKey) {
      key = geminiKey;
      targetUrl = PROVIDERS.gemini.url;
      targetVendor = "gemini";
      targetModel = model.replace(/^google\//, "").startsWith("gemini")
        ? model.replace(/^google\//, "")
        : "gemini-2.5-flash";
    } else if (!key && openaiKey && !isGoogleKey(openaiKey)) {
      key = openaiKey;
      targetUrl = PROVIDERS.openai.url;
      targetVendor = "openai";
      targetModel = model.startsWith("gpt-") ? model : "gpt-4o-mini";
    } else if (!key && openrouterKey) {
      key = openrouterKey;
      targetUrl = PROVIDERS.openrouter.url;
      targetVendor = "openrouter";
      targetModel = model.includes("/") ? model : "openrouter/free";
    }

    if (!key) {
      return json(
        {
          error:
            `Chave ${provider} não configurada. Adicione sua chave (${provider === "gemini" ? "Google Gemini" : provider === "openai" ? "OpenAI" : "OpenRouter"}) em Configurações → APIs de IA.`,
        },
        400,
      );
    }

    const headers: Record<string, string> = {
      authorization: "Bearer " + key,
      "content-type": "application/json",
    };
    if (targetVendor === "openrouter") {
      headers["HTTP-Referer"] = new URL(request.url).origin;
      headers["X-Title"] = "PostMulti IA";
    }
    const maxTokens = Math.min(Math.max(Number(body.maxTokens) || 1600, 64), 16_000);
    const temperature = Math.min(Math.max(Number(body.temperature) || 0.8, 0), 2);
    let response = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(
        chatCompletionBody(targetVendor, {
          model: targetModel,
          messages: [{ role: "user", content: prompt }],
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
            messages: [{ role: "user", content: prompt }],
            maxTokens,
            temperature,
          }),
        ),
      });
      text = await response.text();
    }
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
            messages: [{ role: "user", content: prompt }],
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
              messages: [{ role: "user", content: prompt }],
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
      return json(
        { error: "[" + targetVendor + "/" + targetModel + "] HTTP " + response.status + ": " + text.slice(0, 300) },
        502,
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
      { "X-PMIA-Cache": "MISS" },
    );
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 500);
  }
};
