// Cloudflare replacement for the Supabase "whisper-transcribe" edge function.
// Transcribes a video/audio file to timestamped subtitles via OpenAI Whisper,
// using the key sent in the body (managed in Settings). Route: /api/whisper-transcribe
//
// Note: OpenAI Whisper accepts files up to ~25 MB, and Cloudflare Workers cap
// the request body (~100 MB). Large videos must be trimmed/compressed first.

import { requireSession } from "../../cf-shared/session";

interface Env {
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
    const { audioBase64, fileName, openaiApiKey } = await request.json();
    const key = (openaiApiKey || "").trim();
    if (!key) return json({ error: "Chave OpenAI não configurada. Adicione em Configurações." }, 400);
    if (!audioBase64) return json({ error: "Arquivo de áudio/vídeo é obrigatório" }, 400);

    // Decode base64 → bytes
    const binary = atob(audioBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

    const form = new FormData();
    form.append("file", new Blob([bytes], { type: "audio/mp4" }), fileName || "audio.mp4");
    form.append("model", "whisper-1");
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "segment");

    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });

    if (!res.ok) {
      const errText = await res.text();
      if (res.status === 413) return json({ error: "Vídeo muito grande para transcrever (limite ~25 MB). Use um trecho menor." }, 413);
      return json({ error: `Whisper falhou: ${res.status} – ${errText}` }, 500);
    }

    const result = await res.json();
    return json({
      segments: result.segments || [],
      language: result.language || "unknown",
      text: result.text || "",
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
