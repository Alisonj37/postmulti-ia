// Durable Object that owns one video-editing job and the Container running
// ffmpeg for it. One DO instance per job (see index.ts's idFromName(jobId)),
// so the Container's lifecycle is naturally scoped to a single job.
//
// @cloudflare/containers is a fast-moving beta package — the exact name of
// the "proxy this request straight through to the container process" call
// (here, `super.fetch(...)`) is the one piece of this file most likely to
// need adjusting against whatever version ends up installed; the job
// orchestration around it (KV status updates, R2 upload) doesn't depend on
// which exact method that turns out to be.

import { Container } from "@cloudflare/containers";
import type { VideoJobRecord, JobStage } from "./types.js";

export interface Env {
  PMIA_KV: KVNamespace;
  PMIA_MEDIA: R2Bucket;
  VIDEO_EDITOR_SECRET?: string;
}

interface StartPayload {
  jobId: string;
  sourceUrl: string;
  operations: unknown[];
  /** This Worker's own public origin, so the Container can ping real per-step progress back at /jobs/:jobId/progress. Omitted (progress just won't be pinged) rather than required, since the Worker still works without it. */
  selfOrigin?: string;
  /** Só presente quando há burn_captions sem `words`: a transcrição roda no Container (que tem ffmpeg para extrair o áudio), não na Pages Function. */
  openaiKey?: string;
}

const JOB_TTL_SECONDS = 60 * 60 * 24; // job records don't need to outlive a day
// Without a ceiling, a Container that hangs (stuck ffmpeg process, dead
// network connection) left the job at "processing" in KV forever — nothing
// ever tripped runJob's catch block, so it never flipped to "error". The UI
// gives up polling after ~10 minutes either way; timing out server-side a
// bit before that turns a silent stall into a real, visible failure instead
// of a job that just never finishes.
const CONTAINER_TIMEOUT_MS = 8 * 60 * 1000;

async function setStatus(env: Env, jobId: string, patch: Partial<VideoJobRecord>): Promise<void> {
  const key = `video_job:${jobId}`;
  const raw = await env.PMIA_KV.get(key);
  const current: Partial<VideoJobRecord> = raw ? JSON.parse(raw) : { createdAt: Date.now() };
  const next: VideoJobRecord = {
    status: "queued",
    createdAt: Date.now(),
    ...current,
    ...patch,
    updatedAt: Date.now(),
  } as VideoJobRecord;
  await env.PMIA_KV.put(key, JSON.stringify(next), { expirationTtl: JOB_TTL_SECONDS });
}

export class VideoJob extends Container<Env> {
  defaultPort = 8080;
  // Let the container spin down between jobs instead of staying resident —
  // jobs are sporadic, not a steady stream, and idle containers still incur
  // memory/disk billing while resident.
  sleepAfter = "5m";

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/start") {
      const payload = await request.json<StartPayload>();
      // Scheduled via waitUntil so it keeps running after this handler
      // returns 202 — the caller (index.ts) doesn't wait for the job to finish.
      this.ctx.waitUntil(this.runJob(payload));
      return new Response(null, { status: 202 });
    }
    return new Response("not found", { status: 404 });
  }

  private async runJob(payload: StartPayload): Promise<void> {
    const { jobId, sourceUrl, operations, selfOrigin, openaiKey } = payload;
    // A etapa em que estamos, para o erro poder dizer ONDE quebrou em vez de
    // deixar o job parado num "processing" indistinguível de lentidão.
    let stage: JobStage = "queued";
    try {
      stage = "downloading";
      await setStatus(this.env, jobId, { status: "processing", stage, step: "iniciando" });

      const abortController = new AbortController();
      const timeoutId = setTimeout(() => abortController.abort(), CONTAINER_TIMEOUT_MS);
      const containerRequest = new Request("http://container/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jobId,
          sourceUrl,
          operations,
          openaiKey,
          ...(selfOrigin
            ? { progressCallbackUrl: `${selfOrigin}/jobs/${jobId}/progress`, progressCallbackSecret: this.env.VIDEO_EDITOR_SECRET }
            : {}),
        }),
        signal: abortController.signal,
      });

      let result: Response;
      try {
        result = await super.fetch(containerRequest);
      } catch (e) {
        if (abortController.signal.aborted) {
          throw new Error(`O Container não respondeu em ${CONTAINER_TIMEOUT_MS / 1000}s — o vídeo pode ser grande demais ou a edição pode ter travado. Tente novamente com um vídeo menor ou menos operações.`);
        }
        throw e;
      } finally {
        clearTimeout(timeoutId);
      }

      if (!result.ok) {
        const errorBody = await result.text().catch(() => "");
        throw new Error(`Container falhou (${result.status}): ${errorBody}`);
      }

      stage = "uploading";
      await setStatus(this.env, jobId, { status: "processing", stage, step: "salvando o vídeo" });
      const videoBuffer = await result.arrayBuffer();
      const resultKey = `video-editor/${jobId}.mp4`;
      await this.env.PMIA_MEDIA.put(resultKey, videoBuffer, { httpMetadata: { contentType: "video/mp4" } });

      await setStatus(this.env, jobId, { status: "done", stage: "completed", step: "concluído", resultKey });
    } catch (e) {
      // `failedStage` é o que transforma "falhou" em "falhou baixando o
      // vídeo" / "falhou transcrevendo" — e o status final encerra o polling
      // da UI em vez de deixá-la girando para sempre.
      await setStatus(this.env, jobId, {
        status: "error",
        stage: "failed",
        failedStage: stage,
        error: e instanceof Error ? e.message : "Erro desconhecido",
      });
    }
  }
}
