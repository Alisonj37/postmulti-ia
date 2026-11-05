// Cloudflare replacement for the Supabase "max-chat" edge function.
// Streams the MAX assistant using the key of the strictly selected provider.
// Route: /api/max-chat

import { identificar, contaDaIdentidade, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { podeHerdarChaveDoDono, resolverChaveGeminiDoMapa } from "../../cf-shared/chavesDaConta";
import { chatCompletionBody, type ChatVendor } from "../../cf-shared/openaiChat";
import { DEFAULT_SERVER_MODEL, openRouterIdFor } from "../../cf-shared/aiModels";
import {
  buildMaxBrainSystemPrompt,
  type MaxAiProvider,
  type MaxCognitiveMode,
  type MaxGemId,
} from "../../cf-shared/maxChat";
import {
  TASK_TOKEN_BUDGETS,
  buildRateLimitHeaders,
  checkAndRecordTokenQuota,
  estimateTokensFromChars,
  formatStrictProviderError,
} from "../../cf-shared/tokenGuard";
import { buildDynamicSystemPrompt } from "../../cf-shared/promptManager";

type Env = AcessoEnv & {
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
};

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const SYSTEM_PROMPT = `Você é MAX, o estrategista cognitivo e assistente de marketing do PostMulti IA: especialista em detecção de nichos, estratégia de conteúdo, SEO/AEO/GEO, geração de imagens/vídeos, Content Studio e agendamento para TikTok, Instagram, YouTube, LinkedIn, Facebook e WordPress. Responda no idioma solicitado de forma direta, prática e econômica.`;

function json(payload: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", ...(extraHeaders || {}) },
  });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const { messages, gemId, cognitiveMode, aiProvider, language, geminiSlot } = (await request.json()) as {
      messages?: { role: string; content: string }[];
      gemId?: MaxGemId;
      cognitiveMode?: MaxCognitiveMode;
      aiProvider?: MaxAiProvider;
      language?: string;
      geminiSlot?: string;
    };
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return json({ error: "Mensagens são obrigatórias" }, 400);
    }
    const kv = kvDoPedido(env, identidade);
    const userId = contaDaIdentidade(identidade) ?? "owner";
    const blob = await kv?.get("api_keys");
    const keys = blob ? (JSON.parse(blob) as Record<string, string>) : {};
    const podeHerdar = podeHerdarChaveDoDono(env, identidade);
    const rawOpenaiKey = String(keys.openai || (podeHerdar ? env.OPENAI_API_KEY || "" : "")).trim();
    const geminiResolved = resolverChaveGeminiDoMapa(keys, env, podeHerdar, geminiSlot);
    const openrouterKey = String(keys.openrouter || (podeHerdar ? env.OPENROUTER_API_KEY || "" : "")).trim();

    const isGoogleKey = (k: string) => k.startsWith("AIza") || k.startsWith("AQ.");
    const geminiKey = geminiResolved.key;
    const openaiKey = isGoogleKey(rawOpenaiKey) ? "" : rawOpenaiKey;

    // ISOLAMENTO ESTRITO DE PROVEDOR:
    // Se o usuário escolheu Gemini, NUNCA faz fallback para OpenAI ou OpenRouter.
    // Se escolheu OpenRouter, NUNCA faz fallback para OpenAI ou Gemini.
    // Se escolheu OpenAI, usa apenas OpenAI.
    const requestedProvider: MaxAiProvider =
      aiProvider === "gemini" || aiProvider === "openrouter" || aiProvider === "openai"
        ? aiProvider
        : geminiKey
          ? "gemini"
          : openrouterKey
            ? "openrouter"
            : "openai";

    let vendor: ChatVendor = requestedProvider;
    let url = "https://api.openai.com/v1/chat/completions";
    let key = "";
    let model = DEFAULT_SERVER_MODEL;

    if (requestedProvider === "gemini") {
      vendor = "gemini";
      url = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
      key = geminiKey;
      model = "gemini-3.8-flash";
      if (!key) {
        return json(
          {
            error:
              `Você selecionou ${geminiResolved.slotLabel}, mas essa chave não está configurada em Configurações → Central de APIs (ou alterne entre Gemini 1 e Gemini 2). Nenhum outro provedor foi acionado para proteger seus créditos.`,
            code: "PROVIDER_KEY_MISSING",
            provider: "gemini",
          },
          400,
        );
      }
    } else if (requestedProvider === "openrouter") {
      vendor = "openrouter";
      url = "https://openrouter.ai/api/v1/chat/completions";
      key = openrouterKey;
      model = openRouterIdFor("gpt-4o-mini");
      if (!key) {
        return json(
          {
            error:
              "Você selecionou OpenRouter, mas a chave OpenRouter não está configurada em Configurações. Nenhum outro provedor (como OpenAI) foi acionado para proteger seus créditos.",
            code: "PROVIDER_KEY_MISSING",
            provider: "openrouter",
          },
          400,
        );
      }
    } else {
      vendor = "openai";
      url = "https://api.openai.com/v1/chat/completions";
      key = openaiKey;
      model = DEFAULT_SERVER_MODEL;
      if (!key) {
        return json(
          {
            error:
              "Você selecionou ChatGPT (OpenAI), mas a chave OpenAI não está configurada em Configurações. Cadastre sua chave ou mude o provedor para Gemini/OpenRouter.",
            code: "PROVIDER_KEY_MISSING",
            provider: "openai",
          },
          400,
        );
      }
    }

    const budget = TASK_TOKEN_BUDGETS.simple_chat;
    const recentMessages = messages.slice(-8).map((m) => ({
      role: m.role,
      content: String(m.content || "").slice(0, budget.maxInputChars),
    }));

    const latestUserPrompt = [...recentMessages]
      .reverse()
      .filter((m) => m.role === "user")
      .slice(0, 1)
      .map((m) => m.content)
      .join(" ");
    const brainPrompt = buildMaxBrainSystemPrompt(
      SYSTEM_PROMPT,
      gemId || "brain",
      cognitiveMode || "auto",
      latestUserPrompt,
      language,
    ).slice(0, budget.maxSystemChars);
    const dynamicPrompt = buildDynamicSystemPrompt({
      task: "max_chat",
      language,
      baseSystemPrompt: brainPrompt,
    });

    const estimatedTokens =
      estimateTokensFromChars(dynamicPrompt.length + recentMessages.reduce((s, m) => s + m.content.length, 0)) +
      budget.maxOutputTokens;

    const quota = await checkAndRecordTokenQuota(
      kv,
      userId,
      vendor,
      estimatedTokens,
      "simple_chat",
    );
    const rateHeaders = buildRateLimitHeaders(quota, "simple_chat");
    if (!quota.allowed) {
      return json(
        {
          error: quota.reason,
          code: quota.code || "RATE_LIMIT_EXCEEDED",
          provider: vendor,
          taskKind: "simple_chat",
          retryAfterSeconds: quota.retryAfterSeconds,
        },
        429,
        rateHeaders,
      );
    }

    const candidateModels =
      vendor === "gemini"
        ? [model, "gemini-2.0-flash", "gemini-flash-latest"]
        : vendor === "openrouter"
          ? [model, "google/gemini-2.0-flash-001"]
          : [model];

    let response: Response | null = null;
    let lastErrorText = "";
    for (const candidateModel of candidateModels) {
      response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          ...(vendor === "openrouter" ? { "HTTP-Referer": "https://postmulti.ia", "X-Title": "PostMulti IA" } : {}),
        },
        body: JSON.stringify(
          chatCompletionBody(vendor, {
            model: candidateModel,
            messages: [{ role: "system", content: dynamicPrompt }, ...recentMessages],
            stream: true,
            maxTokens: budget.maxOutputTokens,
            reasoningEffort: vendor === "openai" ? "none" : undefined,
            temperature: 0.7,
          }),
        ),
      });
      if (response.ok) break;
      lastErrorText = await response.text().catch(() => "");
      if (response.status !== 400 && response.status !== 404 && response.status !== 503) break;
    }

    if (!response || !response.ok) {
      const statusOut =
        response?.status === 429 ? 429 : response?.status === 401 || response?.status === 402 ? 402 : 502;
      const msg = formatStrictProviderError(vendor, response?.status || 500, lastErrorText);
      return json(
        {
          error: msg,
          code: statusOut === 429 || statusOut === 402 ? "PROVIDER_QUOTA_EXCEEDED" : "PROVIDER_ERROR",
          provider: vendor,
        },
        statusOut,
        rateHeaders,
      );
    }

    return new Response(response.body, {
      headers: { ...cors, "Content-Type": "text/event-stream", ...rateHeaders },
    });
  } catch {
    return json({ error: "Tive um probleminha técnico. Tenta de novo em segundos! 🔄" }, 500);
  }
};
