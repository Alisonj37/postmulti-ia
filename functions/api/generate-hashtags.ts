// Cloudflare replacement for the Supabase "generate-hashtags" edge function.
// Generates 5 hashtags for a post via OpenAI, using the key saved in Settings (or sent in the body)
// (managed in Settings). Route: /api/generate-hashtags

import { chaveOpenaiDoPedido, podeHerdarChaveDoDono, resolverChaveGeminiDoMapa } from "../../cf-shared/chavesDaConta";
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { requireSession } from "../../cf-shared/session";
import { chatCompletionBody } from "../../cf-shared/openaiChat";
import { DEFAULT_SERVER_MODEL } from "../../cf-shared/aiModels";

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

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const b = await request.json();
    const content: string = b.content;
    const language: string | undefined = typeof b.language === "string" ? b.language.trim() : undefined;
    if (!content || typeof content !== "string" || content.trim().length < 10) {
      return json({ hashtags: [] });
    }

    const identidade = await identificar(request, env);
    const kv = kvDoPedido(env, identidade);
    const rawKeys = await kv?.get("api_keys");
    const keysMap = rawKeys ? (JSON.parse(rawKeys) as Record<string, string>) : {};
    const herdarEnv = podeHerdarChaveDoDono(env, identidade);

    const openaiKey =
      (await chaveOpenaiDoPedido(request, env, b.openaiApiKey)) ||
      (herdarEnv ? env.OPENAI_API_KEY || "" : "").trim();
    const geminiKey = resolverChaveGeminiDoMapa(keysMap, env, herdarEnv, b.geminiSlot).key;
    const openrouterKey = (keysMap.openrouter || (herdarEnv ? env.OPENROUTER_API_KEY : "") || "").trim();

    let apiUrl = "https://api.openai.com/v1/chat/completions";
    let apiKey = openaiKey;
    let vendor: "openai" | "gemini" | "openrouter" = "openai";
    let model = DEFAULT_SERVER_MODEL;

    const isGoogleKey = (k: string) => k.startsWith("AIza") || k.startsWith("AQ.");

    if (apiKey && isGoogleKey(apiKey)) {
      apiKey = geminiKey || apiKey;
      apiUrl = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
      vendor = "gemini";
      model = "gemini-2.5-flash";
    } else if (!apiKey && geminiKey) {
      apiKey = geminiKey;
      apiUrl = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
      vendor = "gemini";
      model = "gemini-2.5-flash";
    } else if (!apiKey && openrouterKey) {
      apiKey = openrouterKey;
      apiUrl = "https://openrouter.ai/api/v1/chat/completions";
      vendor = "openrouter";
      model = "openrouter/free";
    }

    if (!apiKey) {
      return json(
        { error: "Nenhuma chave de IA (OpenAI, Gemini ou OpenRouter) configurada em Configurações.", hashtags: [] },
        400,
      );
    }

    const langHint = language
      ? `Generate the hashtags in the same language as the post (target language code: ${language}).`
      : "Generate the hashtags in the exact same language as the user's post.";

    const response = await fetch(apiUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(
        chatCompletionBody(vendor, {
          model,
          messages: [
            {
              role: "system",
              content:
                `You generate exactly 5 relevant hashtags for social media posts. ${langHint} Return ONLY the hashtags separated by spaces. Example: #marketing #socialmedia #growth #content #strategy`,
            },
            { role: "user", content },
          ],
          maxTokens: 800,
          temperature: 0.7,
        })
      ),
    });

    if (!response.ok) {
      if (response.status === 429) return json({ error: "Limite de uso atingido", hashtags: [] }, 429);
      return json({ hashtags: [] });
    }

    const data = await response.json();
    const raw = data.choices?.[0]?.message?.content?.trim() ?? "";
    const hashtags = raw.split(/\s+/).filter((t: string) => t.startsWith("#")).slice(0, 5);
    return json({ hashtags });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido", hashtags: [] }, 500);
  }
};
