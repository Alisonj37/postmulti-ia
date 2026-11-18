// Translates a plain-language edit request into a structured operations[] list for edit_video
// Route: /api/video-edit-plan

import { identificar, contaDaIdentidade, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { podeHerdarChaveDoDono, resolverChaveGeminiDoMapa } from "../../cf-shared/chavesDaConta";
import { chatCompletionBody, type ChatVendor } from "../../cf-shared/openaiChat";
import { DEFAULT_SERVER_MODEL, openRouterIdFor } from "../../cf-shared/aiModels";
import { VIDEO_OPERATION_TYPES } from "../../cf-shared/videoEditor";
import {
  buildRateLimitHeaders,
  checkAndRecordTokenQuota,
  estimateTokensFromChars,
  formatStrictProviderError,
} from "../../cf-shared/tokenGuard";
import { buildDynamicSystemPrompt } from "../../cf-shared/promptManager";

interface Env extends AcessoEnv {
  APP_PASSWORD?: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", ...(extraHeaders || {}) },
  });
}

const SYSTEM_PROMPT = `Você traduz um pedido de edição de vídeo para uma lista JSON de operações ffmpeg estruturadas.

Responda APENAS com um objeto JSON no formato {"operations": [...]}, sem texto fora do JSON.

Cada operação tem um campo "type" e campos específicos:
- {"type":"trim","start":number,"end":number} — corta o vídeo, em segundos.
- {"type":"burn_captions","style":{"fontSize":number,"color":"#hex","highlightColor":"#hex","maxWords":number}} — queima legenda com karaokê; "style" é opcional, omita campos que o usuário não pediu.
- {"type":"watermark","imageUrl":string,"position":"north"|"south"|"east"|"west"|"center"|"northeast"|"northwest"|"southeast"|"southwest","opacity":number} — marca d'água; se o usuário não deu uma URL de imagem, deixe imageUrl como "" e avise no campo "notes" da resposta.
- {"type":"concat_transition","nextClipUrl":string,"transition":"cut"|"fade"|"wipeleft"|"wiperight","durationSec":number,"currentDurationSec":number,"nextClipIsImage":boolean,"nextClipImageDurationSec":number} — junta outro clipe (ou uma imagem, se nextClipIsImage for true — vira um clipe parado de nextClipImageDurationSec segundos, padrão 3); currentDurationSec é obrigatório quando transition não é "cut" (duração em segundos do resultado acumulado até aqui).
- {"type":"audio_track","audioUrl":string,"mode":"mix"|"replace","volume":number} — adiciona/troca áudio.
- {"type":"delogo","x":number,"y":number,"width":number,"height":number} — remove um logotipo/marca d'água fixa borrando a região; se o usuário não especificou a região exata, deixe os campos como 0 e avise em "notes".
- {"type":"chromakey","keyColor":"0x00FF00","similarity":number,"blend":number,"backgroundColor":"#hex ou nome de cor"} — remove fundo verde/azul (chroma key) e troca por uma cor sólida; todos os campos são opcionais.
- {"type":"silence_trim","thresholdDb":number,"minSilenceDurationSec":number,"paddingSec":number} — detecta e corta trechos silenciosos automaticamente; todos os campos são opcionais.
- {"type":"raw_filter","ffmpegArgs":string[]} — só para pedidos muito específicos que não se encaixam nas opções acima.

Só inclua os campos que fazem sentido pro pedido; não invente valores para coisas que o usuário não mencionou. Se o pedido for ambíguo ou faltar uma URL necessária (imagem, próximo clipe, áudio), ainda monte a operação com o campo vazio e explique o que falta em um campo "notes" (string) no nível raiz do JSON, junto de "operations".`;

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const description: string = typeof body.description === "string" ? body.description.trim() : "";
    if (!description) return json({ error: "Campo obrigatório: description (descreva a edição que você quer)." }, 400);

    const kv = kvDoPedido(env, identidade);
    const userId = contaDaIdentidade(identidade) ?? "owner";
    const rawKeys = JSON.parse((await kv?.get("api_keys")) || "{}") as Record<string, string>;
    const herdarEnv = podeHerdarChaveDoDono(env, identidade);

    const rawOpenaiKey = (
      (typeof body.openaiApiKey === "string" && body.openaiApiKey.trim()) ||
      rawKeys.openai ||
      (herdarEnv ? env.OPENAI_API_KEY : "") ||
      ""
    ).trim();
    const openrouterKey = (rawKeys.openrouter || (herdarEnv ? env.OPENROUTER_API_KEY : "") || "").trim();
    const isGoogleKey = (k: string) => k.startsWith("AIza") || k.startsWith("AQ.");
    const geminiKey =
      resolverChaveGeminiDoMapa(
        rawKeys,
        env,
        herdarEnv,
        typeof body.geminiSlot === "string" ? body.geminiSlot : undefined,
      ).key || (isGoogleKey(rawOpenaiKey) ? rawOpenaiKey : "");
    const openaiKey = isGoogleKey(rawOpenaiKey) ? "" : rawOpenaiKey;

    const requestedProvider: ChatVendor =
      body.provider === "gemini" || body.provider === "openrouter" || body.provider === "openai"
        ? body.provider
        : geminiKey
          ? "gemini"
          : openrouterKey
            ? "openrouter"
            : "openai";

    const keyByProvider: Record<ChatVendor, string> = {
      gemini: geminiKey,
      openrouter: openrouterKey,
      openai: openaiKey,
    };
    const urlByProvider: Record<ChatVendor, string> = {
      gemini: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      openrouter: "https://openrouter.ai/api/v1/chat/completions",
      openai: "https://api.openai.com/v1/chat/completions",
    };

    const activeKey = keyByProvider[requestedProvider];
    if (!activeKey) {
      const label =
        requestedProvider === "gemini"
          ? "Google Gemini"
          : requestedProvider === "openrouter"
            ? "OpenRouter"
            : "OpenAI";
      return json(
        {
          error: `Chave ${label} não configurada em Configurações. Nenhum outro provedor foi acionado.`,
          code: "PROVIDER_KEY_MISSING",
          provider: requestedProvider,
        },
        400,
      );
    }

    const language = typeof body.language === "string" ? body.language : undefined;
    const dynamicSystemPrompt = buildDynamicSystemPrompt({
      task: "video_edit",
      language,
      baseSystemPrompt: SYSTEM_PROMPT,
      preserveJsonKeys: true,
    });

    const maxTokens = 1400;
    const estimatedTokens =
      estimateTokensFromChars(dynamicSystemPrompt.length + description.length) + maxTokens;

    const quota = await checkAndRecordTokenQuota(
      kv,
      userId,
      requestedProvider,
      estimatedTokens,
      "video_script",
    );
    const rateHeaders = buildRateLimitHeaders(quota, "video_script");
    if (!quota.allowed) {
      return json(
        {
          error: quota.reason,
          code: quota.code || "RATE_LIMIT_EXCEEDED",
          provider: requestedProvider,
          taskKind: "video_script",
          retryAfterSeconds: quota.retryAfterSeconds,
        },
        429,
        rateHeaders,
      );
    }

    const activeModel =
      requestedProvider === "gemini"
        ? "gemini-2.5-flash"
        : requestedProvider === "openrouter"
          ? openRouterIdFor(DEFAULT_SERVER_MODEL)
          : DEFAULT_SERVER_MODEL;

    const response = await fetch(urlByProvider[requestedProvider], {
      method: "POST",
      headers: {
        Authorization: `Bearer ${activeKey}`,
        "Content-Type": "application/json",
        ...(requestedProvider === "openrouter"
          ? { "HTTP-Referer": "https://postmulti.ia", "X-Title": "PostMulti IA" }
          : {}),
      },
      body: JSON.stringify({
        ...chatCompletionBody(requestedProvider, {
          model: activeModel,
          messages: [
            { role: "system", content: dynamicSystemPrompt },
            { role: "user", content: description },
          ],
          maxTokens,
        }),
        ...(requestedProvider === "openai" ? { response_format: { type: "json_object" } } : {}),
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      const statusOut =
        response.status === 429 ? 429 : response.status === 401 || response.status === 402 ? 402 : 502;
      return json(
        {
          error: formatStrictProviderError(requestedProvider, response.status, detail),
          code: statusOut === 429 || statusOut === 402 ? "PROVIDER_QUOTA_EXCEEDED" : "PROVIDER_ERROR",
          provider: requestedProvider,
        },
        statusOut,
        rateHeaders,
      );
    }

    const data = await response.json();
    const raw = String(data.choices?.[0]?.message?.content ?? "{}")
      .trim()
      .replace(/^```(?:json)?/i, "")
      .replace(/```$/i, "")
      .trim();
    let parsed: { operations?: unknown; notes?: string };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return json(
        { error: "A IA não devolveu um JSON válido — tente descrever a edição de outro jeito." },
        502,
        rateHeaders,
      );
    }

    const operations = Array.isArray(parsed.operations) ? parsed.operations : [];
    const valid = operations.filter(
      (op) => op && typeof op === "object" && VIDEO_OPERATION_TYPES.includes((op as { type?: unknown }).type as string),
    );

    return json(
      {
        operations: valid,
        notes: typeof parsed.notes === "string" ? parsed.notes : undefined,
        provider: requestedProvider,
      },
      200,
      rateHeaders,
    );
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
