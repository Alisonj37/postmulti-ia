// Cloudflare replacement for the Supabase "max-chat" edge function.
// Streams the MAX assistant using the key sent in the body (managed in
// Settings). No DB — the frontend keeps the conversation locally.
// Route: /api/max-chat
//
// Este é o Max de BOLSO (a bolinha de chat), que só conversa. O Max que
// EXECUTA — com as ferramentas do MCP, memória e várias conversas — está em
// max-agent.ts.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { podeHerdarChaveDoDono } from "../../cf-shared/chavesDaConta";
import { chatCompletionBody, type ChatVendor } from "../../cf-shared/openaiChat";
import { DEFAULT_SERVER_MODEL, openRouterIdFor } from "../../cf-shared/aiModels";
import {
  buildMaxBrainSystemPrompt,
  type MaxAiProvider,
  type MaxCognitiveMode,
  type MaxGemId,
} from "../../cf-shared/maxChat";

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

const SYSTEM_PROMPT = `Você é MAX, o estrategista cognitivo e assistente de marketing do PostMulti IA conectado ao ChatGPT (OpenAI) e ao Google Gemini: especialista em detecção de nichos, estratégia de conteúdo, SEO/AEO/GEO, geração de imagens/vídeos, Content Studio e agendamento para TikTok, Instagram, YouTube, LinkedIn, Facebook e WordPress. Responda no idioma em que a pessoa escrever, com raciocínio estruturado, direto e criativo. Entregue sempre diagnósticos claros, planos passo a passo e materiais prontos para usar.`;

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const { messages, gemId, cognitiveMode, aiProvider, language } = (await request.json()) as {
      messages?: { role: string; content: string }[];
      gemId?: MaxGemId;
      cognitiveMode?: MaxCognitiveMode;
      aiProvider?: MaxAiProvider;
      language?: string;
    };
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return json({ error: "Mensagens são obrigatórias" }, 400);
    }
    const kv = kvDoPedido(env, identidade);
    const blob = await kv?.get("api_keys");
    const keys = blob ? (JSON.parse(blob) as Record<string, string>) : {};
    const podeHerdar = podeHerdarChaveDoDono(env, identidade);
    const rawOpenaiKey = String(keys.openai || (podeHerdar ? env.OPENAI_API_KEY || "" : "")).trim();
    const rawGeminiKey = String(keys.gemini || (podeHerdar ? env.GEMINI_API_KEY || "" : "")).trim();
    const openrouterKey = String(keys.openrouter || (podeHerdar ? env.OPENROUTER_API_KEY || "" : "")).trim();

    const isGoogleKey = (k: string) => k.startsWith("AIza") || k.startsWith("AQ.");
    const geminiKey = rawGeminiKey || (isGoogleKey(rawOpenaiKey) ? rawOpenaiKey : "");
    const openaiKey = isGoogleKey(rawOpenaiKey) ? "" : rawOpenaiKey;

    let vendor: ChatVendor = "openai";
    let url = "https://api.openai.com/v1/chat/completions";
    let key = openaiKey;
    let model = DEFAULT_SERVER_MODEL;

    if (aiProvider === "gemini" && geminiKey) {
      vendor = "gemini";
      url = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
      key = geminiKey;
      model = "gemini-2.5-flash";
    } else if (aiProvider === "openrouter" && openrouterKey) {
      vendor = "openrouter";
      url = "https://openrouter.ai/api/v1/chat/completions";
      key = openrouterKey;
      model = "openai/gpt-4o-mini";
    } else if (openaiKey) {
      vendor = "openai";
      url = "https://api.openai.com/v1/chat/completions";
      key = openaiKey;
      model = DEFAULT_SERVER_MODEL;
    } else if (geminiKey) {
      vendor = "gemini";
      url = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
      key = geminiKey;
      model = "gemini-2.5-flash";
    } else if (openrouterKey) {
      vendor = "openrouter";
      url = "https://openrouter.ai/api/v1/chat/completions";
      key = openrouterKey;
      model = openRouterIdFor("gpt-4o-mini");
    }

    if (!key) {
      return json(
        { error: "Nenhuma chave (OpenAI/ChatGPT, Google Gemini ou OpenRouter) configurada. Vá em Configurações para cadastrar." },
        400,
      );
    }

    const latestUserPrompt = [...messages]
      .reverse()
      .filter((m) => m.role === "user")
      .slice(0, 2)
      .map((m) => m.content)
      .join(" ");
    const dynamicPrompt = buildMaxBrainSystemPrompt(
      SYSTEM_PROMPT,
      gemId || "brain",
      cognitiveMode || "auto",
      latestUserPrompt,
      language,
    );

    const candidateModels =
      vendor === "gemini"
        ? [model, "gemini-2.0-flash", "gemini-flash-latest", "gemini-1.5-flash", "gemini-3.8-flash"]
        : vendor === "openrouter"
          ? [model, "google/gemini-2.0-flash-001", "meta-llama/llama-3.3-70b-instruct"]
          : [model];

    let response: Response | null = null;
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
            messages: [{ role: "system", content: dynamicPrompt }, ...messages.slice(-20)],
            stream: true,
            maxTokens: 2200,
            reasoningEffort: vendor === "openai" ? "low" : undefined,
            temperature: 0.75,
          }),
        ),
      });
      if (response.ok) break;
      if (response.status !== 400 && response.status !== 404 && response.status !== 503) break;
    }

    if (!response || !response.ok) {
      let msg = "Tive um probleminha técnico. Tenta de novo em segundos! 🔄";
      if (response?.status === 429) msg = "Muitas requisições. Aguarde um momento.";
      if (response?.status === 402 || response?.status === 401)
        msg = "Chave de IA inválida ou sem créditos. Verifique em Configurações.";
      return json({ error: msg }, response?.status || 500);
    }

    return new Response(response.body, {
      headers: { ...cors, "Content-Type": "text/event-stream" },
    });
  } catch {
    return json({ error: "Tive um probleminha técnico. Tenta de novo em segundos! 🔄" }, 500);
  }
};
