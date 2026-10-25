// Cloudflare replacement for the Supabase "whisper-transcribe" edge function.
// Transcribes audio/video to timestamped subtitles via OpenAI Whisper, using
// the key sent in the body (managed in Settings). Route: /api/whisper-transcribe
//
// Two input modes:
//   - audioUrl: fetched server-side (e.g. a Cloudinary-extracted .mp3 URL) —
//     preferred, since it avoids sending huge base64 payloads from mobile
//     browsers (which was flaky/slow) and always yields a Whisper-supported
//     format regardless of the original video's container.
//   - audioBase64: legacy path, still accepted for direct uploads.
//
// Note: OpenAI Whisper accepts files up to ~25 MB.

import { chaveOpenaiDoPedido } from "../../cf-shared/chavesDaConta";
import { type AcessoEnv } from "../../cf-shared/acesso";
import { fetchPublic } from "../../cf-shared/mediaStore";
import { requireSession } from "../../cf-shared/session";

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

// OpenAI only accepts these containers; anything else (e.g. .mov) is rejected
// even if the audio codec inside would decode fine.
const WHISPER_EXT = new Set(["mp3", "mp4", "mpeg", "mpga", "m4a", "wav", "webm"]);

function guessNameAndType(fileName: string | undefined): { name: string; type: string } {
  const ext = (fileName || "").split(".").pop()?.toLowerCase() || "";
  if (WHISPER_EXT.has(ext)) {
    const types: Record<string, string> = { mp3: "audio/mpeg", mp4: "audio/mp4", mpeg: "audio/mpeg", mpga: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", webm: "audio/webm" };
    return { name: fileName!, type: types[ext] };
  }
  // Unknown/unsupported extension (e.g. .mov) — relabel as mp4 and hope the
  // container is compatible; callers should prefer audioUrl for reliability.
  return { name: "audio.mp4", type: "audio/mp4" };
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const { audioUrl, audioBase64, fileName, openaiApiKey } = await request.json();
    const key = await chaveOpenaiDoPedido(request, env, openaiApiKey);
    if (!key) return json({ error: "Chave OpenAI não configurada. Adicione em Configurações." }, 400);
    if (!audioUrl && !audioBase64) return json({ error: "Arquivo ou URL de áudio/vídeo é obrigatório" }, 400);

    const form = new FormData();

    if (audioUrl) {
      let upstream: Response;
      try {
        upstream = await fetchPublic(String(audioUrl));
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : "URL de áudio inválida ou bloqueada" }, 400);
      }
      if (!upstream.ok) return json({ error: `Não foi possível baixar o áudio para transcrever (${upstream.status})` }, 502);
      const buf = await upstream.arrayBuffer();
      if (buf.byteLength > 25 * 1024 * 1024) {
        return json({ error: "Áudio muito grande para transcrever (limite ~25 MB)." }, 413);
      }
      form.append("file", new Blob([buf], { type: "audio/mpeg" }), "audio.mp3");
    } else {
      const binary = atob(audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const { name, type } = guessNameAndType(fileName);
      form.append("file", new Blob([bytes], { type }), name);
    }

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
