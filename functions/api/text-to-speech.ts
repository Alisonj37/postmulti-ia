// Text-to-speech via OpenAI's gpt-4o-mini-tts (/v1/audio/speech). Used by the
// Talking Objects page so a user can type what a character says instead of
// needing to already have a recorded audio file. Route: /api/text-to-speech
//
// Returns the raw MP3 bytes (audio/mpeg) on success, or a JSON error.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";

interface Env extends AcessoEnv {}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

const EMOTION_INSTRUCTIONS: Record<string, string> = {
  happy: "Speak in a happy, cheerful and enthusiastic tone.",
  angry: "Speak in an angry, intense and serious tone.",
  excited: "Speak in an excited, energetic and animated tone.",
  funny: "Speak in a funny, playful and lighthearted tone, as if telling a joke.",
};

const MAX_CHARS = 3000;

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const b = await request.json();
    const text: string = (b.text || "").trim();
    if (!text) return json({ error: "Digite o texto que deve ser falado" }, 400);
    if (text.length > MAX_CHARS) return json({ error: `Texto muito longo (máximo ${MAX_CHARS} caracteres)` }, 400);

    const kv = kvDoPedido(env, identidade);
    const blob = await kv?.get("api_keys");
    const openaiKey = blob ? String((JSON.parse(blob) as Record<string, string>).openai || "").trim() : "";
    if (!openaiKey) return json({ error: "Chave OpenAI não configurada. Adicione em Configurações." }, 400);

    const instructions = EMOTION_INSTRUCTIONS[b.emotion] || undefined;

    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: "alloy",
        input: text,
        response_format: "mp3",
        ...(instructions ? { instructions } : {}),
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return json({ error: `Geração de áudio falhou: ${res.status} - ${errText}` }, 502);
    }

    return new Response(res.body, { status: 200, headers: { ...cors, "Content-Type": "audio/mpeg" } });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
