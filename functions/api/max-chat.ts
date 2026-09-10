// Cloudflare replacement for the Supabase "max-chat" edge function.
// Streams the MAX assistant using the key sent in the body (managed in
// Settings). No DB — the frontend keeps the conversation locally.
// Route: /api/max-chat
//
// Este é o Max de BOLSO (a bolinha de chat), que só conversa. O Max que
// EXECUTA — com as ferramentas do MCP, memória e várias conversas — está em
// max-agent.ts.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { chatCompletionBody } from "../../cf-shared/openaiChat";
import { DEFAULT_SERVER_MODEL } from "../../cf-shared/aiModels";

interface Env extends AcessoEnv {}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const SYSTEM_PROMPT = `Você é MAX, o assistente de IA mais avançado do PostMulti IA: estrategista de marketing digital, especialista em conteúdo viral, roteirista de vídeos curtos e expert em TikTok, Instagram, YouTube, LinkedIn, Facebook e X. Você SEMPRE responde em português BR, com tom inteligente, direto, criativo e empolgante. Dê ideias CONCRETAS, detalhadas e prontas para usar — nunca respostas genéricas.`;

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const { messages } = await request.json();
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return json({ error: "Mensagens são obrigatórias" }, 400);
    }
    const kv = kvDoPedido(env, identidade);
    const blob = await kv?.get("api_keys");
    const key = blob ? String((JSON.parse(blob) as Record<string, string>).openai || "").trim() : "";
    if (!key) return json({ error: "Chave OpenAI não configurada. Vá em Configurações para cadastrar." }, 400);

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(
        chatCompletionBody("openai", {
          // Estava cravado em gpt-5.5, um modelo caro, numa bolinha de chat
          // que só bate papo — e sem o dono ter escolhido isso em lugar
          // nenhum. Conversa vai no modelo barato como todo o resto.
          model: DEFAULT_SERVER_MODEL,
          messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages.slice(-20)],
          stream: true,
          maxTokens: 1600,
          reasoningEffort: "low",
          temperature: 0.8,
        })
      ),
    });

    if (!response.ok) {
      let msg = "Tive um probleminha técnico. Tenta de novo em segundos! 🔄";
      if (response.status === 429) msg = "Muitas requisições. Aguarde um momento.";
      if (response.status === 402 || response.status === 401) msg = "Chave OpenAI inválida ou sem créditos. Verifique em Configurações.";
      return json({ error: msg }, response.status);
    }

    // Pass the OpenAI SSE stream straight through to the client.
    return new Response(response.body, {
      headers: { ...cors, "Content-Type": "text/event-stream" },
    });
  } catch {
    return json({ error: "Tive um probleminha técnico. Tenta de novo em segundos! 🔄" }, 500);
  }
};
