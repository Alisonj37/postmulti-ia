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
  // Precisa ser MAIOR que CONTAINER_TIMEOUT_MS abaixo. Com "5m" — menos que o
  // próprio teto do job — o Container podia dormir no meio de uma edição longa
  // e a requisição em curso morria sem virar erro: na tela, a barra girando
  // sem fim. Continua liberando a máquina entre jobs, só que depois do job.
  sleepAfter = "15m";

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
        // Corrida explícita em vez de confiar só no AbortSignal: se o fetch do
        // Container ignorar o sinal (ele é um proxy, não um fetch comum), a
        // promessa nunca resolve — e o job fica em "processing" para sempre,
        // que na tela é a barra girando sem fim. Com a corrida, SEMPRE existe
        // um caminho que termina.
        result = await Promise.race([
          super.fetch(containerRequest),
          new Promise<never>((_, reject) =>
            setTimeout(
              () =>
                reject(
                  new Error(
                    `O Container não respondeu em ${CONTAINER_TIMEOUT_MS / 1000}s — o vídeo pode ser grande demais ou a edição pode ter travado. Tente com menos clipes ou clipes mais curtos.`,
                  ),
                ),
              CONTAINER_TIMEOUT_MS,
            ),
          ),
        ]);
      } finally {
        clearTimeout(timeoutId);
      }

      if (!result.ok) {
        const errorBody = await result.text().catch(() => "");
        throw new Error(`Container falhou (${result.status}): ${errorBody}`);
      }

      stage = "uploading";
      await setStatus(this.env, jobId, { status: "processing", stage, step: "salvando o vídeo" });
      const resultKey = `video-editor/${jobId}.mp4`;

      // STREAMING, não arrayBuffer(). Um Durable Object tem 128 MB de memória;
      // `await result.arrayBuffer()` materializava o vídeo inteiro ali dentro e
      // o R2 ainda precisava de mais uma cópia. Um resultado de 70s em
      // 1080x1920 passa fácil de 40 MB, e o dobro disso estoura o limite — e
      // quando o isolate é derrubado por memória o `catch` abaixo NÃO roda:
      // o KV fica parado em "processing" e a tela gira para sempre, sem erro
      // nenhum. Passando o corpo direto, o pico de memória deixa de depender
      // do tamanho do vídeo.
      if (!result.body) throw new Error("O Container respondeu sem corpo — o vídeo final não chegou.");
      // O Container manda `content-length` (server.mjs faz stat() do arquivo
      // antes de responder), mas o proxy do binding Container perde a marca
      // de "fixed length" do stream ao repassar a resposta — R2.put() então
      // rejeita com "Provided readable stream must have a known length".
      // Reembrulhar em FixedLengthStream é o jeito documentado da Cloudflare
      // de dar essa garantia de volta sem materializar o vídeo inteiro em
      // memória (mesma razão do streaming acima).
      const contentLength = result.headers.get("content-length");
      const body = contentLength
        ? result.body.pipeThrough(new FixedLengthStream(Number(contentLength)))
        : result.body;
      await this.env.PMIA_MEDIA.put(resultKey, body, { httpMetadata: { contentType: "video/mp4" } });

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
