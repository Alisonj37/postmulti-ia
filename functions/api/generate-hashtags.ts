// Cloudflare replacement for the Supabase "generate-hashtags" edge function.
// Generates 5 hashtags for a post via OpenAI, using the key saved in Settings (or sent in the body)
// (managed in Settings). Route: /api/generate-hashtags

import { chaveOpenaiDoPedido } from "../../cf-shared/chavesDaConta";
import { type AcessoEnv } from "../../cf-shared/acesso";
import { requireSession } from "../../cf-shared/session";
import { chatCompletionBody } from "../../cf-shared/openaiChat";
import { DEFAULT_SERVER_MODEL } from "../../cf-shared/aiModels";

interface Env extends AcessoEnv {
  APP_PASSWORD?: string;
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
    if (!content || typeof content !== "string" || content.trim().length < 10) {
      return json({ hashtags: [] });
    }
    const openaiKey = await chaveOpenaiDoPedido(request, env, b.openaiApiKey);
    if (!openaiKey) return json({ error: "Chave OpenAI não configurada. Adicione em Configurações.", hashtags: [] }, 400);

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(
        chatCompletionBody("openai", {
          model: DEFAULT_SERVER_MODEL,
          messages: [
            {
              role: "system",
              content:
                "You generate exactly 5 relevant hashtags for social media posts. Return ONLY the hashtags separated by spaces. Example: #marketing #socialmedia #growth #content #strategy",
            },
            { role: "user", content },
          ],
          // Five hashtags need almost nothing, but reasoning tokens share
          // this budget — 100 was being spent before any output appeared.
          maxTokens: 800,
          temperature: 0.7,
        })
      ),
    });

    if (!response.ok) {
      if (response.status === 429) return json({ error: "Limite de uso atingido (OpenAI)", hashtags: [] }, 429);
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
