// Shared between the MCP tool (edit_video, in functions/_middleware.ts) and
// the UI's own endpoint (functions/api/video-edit-run.ts) — both start a job
// on the standalone video-editor Worker (workers/video-editor) the same way,
// so the validation and the burn_captions auto-transcribe convenience live
// here once instead of twice.

import { uploadVideoToCloudinary, audioUrlFor, transcribeAudio } from "./subtitles";

export const VIDEO_OPERATION_TYPES = ["trim", "burn_captions", "watermark", "concat_transition", "audio_track", "raw_filter"];

export interface VideoEditorConfig {
  videoEditorUrl: string;
  videoEditorSecret: string;
  /** Only needed if any operation is `burn_captions` without pre-supplied `words` — used to extract audio for Whisper. */
  cloudinaryCloud?: string | null;
  cloudinaryPreset?: string | null;
  openaiKey?: string | null;
}

/**
 * Fills in Whisper word timestamps for any `burn_captions` operation that
 * doesn't already have them, so a caller (AI agent or the UI's plain-text
 * field) can just ask for captions without knowing about word timestamps.
 */
export async function resolveOperations(config: VideoEditorConfig, videoUrl: string, rawOps: unknown[]): Promise<Record<string, unknown>[]> {
  let cloudinaryVideoPublicId: string | null = null;
  const operations: Record<string, unknown>[] = [];

  for (const raw of rawOps) {
    if (typeof raw !== "object" || raw === null || typeof (raw as Record<string, unknown>).type !== "string") {
      throw new Error("Cada item de 'operations' precisa de um campo 'type' string.");
    }
    const op = raw as Record<string, unknown>;
    if (!VIDEO_OPERATION_TYPES.includes(op.type as string)) {
      throw new Error(`Tipo de operação desconhecido: '${op.type}'. Use um de: ${VIDEO_OPERATION_TYPES.join(", ")}.`);
    }

    if (op.type === "burn_captions" && !Array.isArray(op.words)) {
      if (!config.cloudinaryCloud || !config.cloudinaryPreset) {
        throw new Error("Cloudinary não configurado (usado só para extrair o áudio a transcrever). Defina Cloud name + Upload preset em Configurações.");
      }
      if (!config.openaiKey) {
        throw new Error("OpenAI não configurado — é a chave usada pra transcrever a fala do vídeo. Defina em Configurações.");
      }
      if (!cloudinaryVideoPublicId) {
        cloudinaryVideoPublicId = await uploadVideoToCloudinary(config.cloudinaryCloud, config.cloudinaryPreset, videoUrl);
      }
      const { words } = await transcribeAudio(config.openaiKey, audioUrlFor(config.cloudinaryCloud, cloudinaryVideoPublicId));
      if (words.length === 0) throw new Error("Nenhuma fala foi detectada no vídeo — não há o que legendar.");
      operations.push({ ...op, words });
    } else {
      operations.push(op);
    }
  }

  return operations;
}

/** Starts a job on the video-editor Worker and returns its id. */
export async function startVideoEditJob(config: VideoEditorConfig, videoUrl: string, rawOps: unknown[]): Promise<{ jobId: string }> {
  if (!videoUrl.trim()) throw new Error("O campo 'video_url' é obrigatório (link do vídeo a editar).");
  if (!Array.isArray(rawOps) || rawOps.length === 0) {
    throw new Error("O campo 'operations' é obrigatório: lista ordenada de operações (corte, legenda, marca d'água, transição, áudio).");
  }
  if (!config.videoEditorUrl || !config.videoEditorSecret) {
    throw new Error("Editor de vídeo (ffmpeg) não configurado neste servidor — é um Worker Cloudflare separado (workers/video-editor).");
  }

  const operations = await resolveOperations(config, videoUrl, rawOps);

  const res = await fetch(`${config.videoEditorUrl.replace(/\/$/, "")}/jobs`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${config.videoEditorSecret}` },
    body: JSON.stringify({ sourceUrl: videoUrl, operations }),
  });
  const data = (await res.json()) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) {
    throw new Error(`Não consegui iniciar a edição: ${data.error || res.status}`);
  }
  return { jobId: data.jobId };
}
