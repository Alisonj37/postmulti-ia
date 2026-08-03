// Shared between the MCP tool (edit_video, in functions/_middleware.ts) and
// the UI's own endpoint (functions/api/video-edit-run.ts) — both start a job
// on the standalone video-editor Worker (workers/video-editor) the same way,
// so the validation and the burn_captions auto-transcribe convenience live
// here once instead of twice.

import { uploadVideoToCloudinary, audioUrlFor, transcribeAudio } from "./subtitles";

// Adding a new operation type touches ALL of:
//  1. workers/video-editor/src/types.ts             (VideoOperation union)
//  2. workers/video-editor/src/ffmpegOps.ts          (buildFfmpegArgsForOperation case)
//  3. workers/video-editor/src/resolveJobOperation.ts (assetUrlFor + toResolvedOperation cases)
//  4. this array (the one actually enforced at runtime, imported by video-edit-plan.ts)
//  5. functions/api/video-edit-plan.ts's SYSTEM_PROMPT (prose, for the free-text AI planner)
//  6. functions/_middleware.ts's edit_video tool inputSchema.description (prose, for MCP agents)
//  7. src/pages/VideoEditorPro.tsx's OPERATION_LABELS / OpDraft / buildOperationsPayload (frontend form)
export const VIDEO_OPERATION_TYPES = [
  "trim",
  "burn_captions",
  "watermark",
  "concat_transition",
  "audio_track",
  "delogo",
  "chromakey",
  "silence_trim",
  "raw_filter",
];

export interface VideoEditorConfig {
  videoEditorUrl: string;
  videoEditorSecret: string;
  /** Only needed if any operation is `burn_captions` without pre-supplied `words` — used to extract audio for Whisper. */
  cloudinaryCloud?: string | null;
  cloudinaryPreset?: string | null;
  openaiKey?: string | null;
}

export interface TranscriptionInfo {
  language: string;
  transcript: string;
  segmentCount: number;
}

export interface ResolveOperationsResult {
  operations: Record<string, unknown>[];
  /** Set when a burn_captions operation had no pre-supplied words and this function transcribed the audio itself. */
  transcription?: TranscriptionInfo;
}

/**
 * Fills in Whisper word timestamps for any `burn_captions` operation that
 * doesn't already have them, so a caller (AI agent or the UI's plain-text
 * field) can just ask for captions without knowing about word timestamps.
 */
export async function resolveOperations(config: VideoEditorConfig, videoUrl: string, rawOps: unknown[]): Promise<ResolveOperationsResult> {
  let cloudinaryVideoPublicId: string | null = null;
  const operations: Record<string, unknown>[] = [];
  let transcription: TranscriptionInfo | undefined;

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
      const { segments, words, language, text } = await transcribeAudio(config.openaiKey, audioUrlFor(config.cloudinaryCloud, cloudinaryVideoPublicId));
      if (words.length === 0) throw new Error("Nenhuma fala foi detectada no vídeo — não há o que legendar.");
      transcription = { language, transcript: text, segmentCount: segments.length };
      operations.push({ ...op, words });
    } else {
      operations.push(op);
    }
  }

  return { operations, transcription };
}

/** Starts a job on the video-editor Worker and returns its id. */
export async function startVideoEditJob(
  config: VideoEditorConfig,
  videoUrl: string,
  rawOps: unknown[],
): Promise<{ jobId: string; transcription?: TranscriptionInfo }> {
  if (!videoUrl.trim()) throw new Error("O campo 'video_url' é obrigatório (link do vídeo a editar).");
  if (!Array.isArray(rawOps) || rawOps.length === 0) {
    throw new Error("O campo 'operations' é obrigatório: lista ordenada de operações (corte, legenda, marca d'água, transição, áudio).");
  }
  if (!config.videoEditorUrl || !config.videoEditorSecret) {
    throw new Error("Editor de vídeo (ffmpeg) não configurado neste servidor — é um Worker Cloudflare separado (workers/video-editor).");
  }

  const { operations, transcription } = await resolveOperations(config, videoUrl, rawOps);

  const res = await fetch(`${config.videoEditorUrl.replace(/\/$/, "")}/jobs`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${config.videoEditorSecret}` },
    body: JSON.stringify({ sourceUrl: videoUrl, operations }),
  });
  const data = (await res.json()) as { jobId?: string; error?: string };
  if (!res.ok || !data.jobId) {
    throw new Error(`Não consegui iniciar a edição: ${data.error || res.status}`);
  }
  return { jobId: data.jobId, transcription };
}

export interface KVReader {
  get(key: string): Promise<string | null>;
}

export interface WaitResult {
  status: "done" | "error";
  resultKey?: string;
  error?: string;
}

/**
 * Polls the same PMIA_KV the video-editor Worker's Durable Object writes to,
 * until the job is done/error or the timeout elapses. Lets a caller keep the
 * OLD synchronous contract (return the final URL in one response) on top of
 * the new async job — same pattern this codebase already uses for
 * generate_video/generate_talking_video, which also block inline for
 * 1-3 minutes instead of exposing a job id.
 */
export async function waitForVideoEditJob(kv: KVReader, jobId: string, opts: { timeoutMs?: number; pollIntervalMs?: number } = {}): Promise<WaitResult> {
  const { timeoutMs = 180_000, pollIntervalMs = 3000 } = opts;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const raw = await kv.get(`video_job:${jobId}`);
    if (raw) {
      const record = JSON.parse(raw) as { status: string; resultKey?: string; error?: string };
      if (record.status === "done") return { status: "done", resultKey: record.resultKey };
      if (record.status === "error") return { status: "error", error: record.error || "Falhou" };
    }
    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }
  return { status: "error", error: "Tempo esgotado esperando a edição terminar." };
}

/** Starts a job and blocks until it finishes, returning the final playable URL. Convenience for callers that want the old "one request, final URL back" shape. */
export async function runVideoEditJobAndWait(
  config: VideoEditorConfig,
  kv: KVReader,
  origin: string,
  videoUrl: string,
  rawOps: unknown[],
  opts: { timeoutMs?: number; pollIntervalMs?: number } = {},
): Promise<{ videoUrl: string; transcription?: TranscriptionInfo }> {
  const { jobId, transcription } = await startVideoEditJob(config, videoUrl, rawOps);
  const result = await waitForVideoEditJob(kv, jobId, opts);
  if (result.status === "error") throw new Error(`A edição de vídeo falhou: ${result.error}`);
  return { videoUrl: `${origin.replace(/\/$/, "")}/media/${result.resultKey}`, transcription };
}
