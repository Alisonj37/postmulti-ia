// Entry point for the standalone video-editor Worker. Deployed separately
// from the Pages project (see README.md) — functions/_middleware.ts calls
// POST /jobs here to kick off an edit and reads job status straight out of
// the shared PMIA_KV namespace (no need to round-trip through this Worker
// again for that).

export { VideoJob } from "./VideoJob.js";

export interface Env {
  PMIA_READ_ONLY?: string;
  VIDEO_JOB: DurableObjectNamespace;
  PMIA_KV: KVNamespace;
  VIDEO_EDITOR_SECRET?: string;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

function authorized(request: Request, env: Env): boolean {
  if (!env.VIDEO_EDITOR_SECRET) return false;
  const enviado = request.headers.get("authorization") || "";
  // Comparação em tempo constante: `===` sai no primeiro byte diferente, e
  // essa diferença de tempo, medida muitas vezes, entrega o segredo byte a
  // byte. O aplicativo já faz assim nas outras portas.
  return tempoConstante(enviado, `Bearer ${env.VIDEO_EDITOR_SECRET}`);
}

/** Compara sem vazar, pelo tempo, em qual byte as strings diferem. */
function tempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!authorized(request, env)) {
      return json({ error: "Não autorizado" }, 401);
    }

    const url = new URL(request.url);
    if(env.PMIA_READ_ONLY === "true" && request.method === "POST" && ["/render", "/jobs", "/tts"].includes(url.pathname)) return json({ error: "Manutenção para migração" }, 503);

    if (request.method === "POST" && url.pathname === "/jobs") {
      const body = await request.json<{ sourceUrl?: string; operations?: unknown[]; openaiKey?: string }>();
      if (!body.sourceUrl || !Array.isArray(body.operations) || body.operations.length === 0) {
        return json({ error: "sourceUrl e operations (não vazio) são obrigatórios" }, 400);
      }

      const jobId = crypto.randomUUID();
      const now = Date.now();
      await env.PMIA_KV.put(
        `video_job:${jobId}`,
        JSON.stringify({ status: "queued", createdAt: now, updatedAt: now }),
        { expirationTtl: 60 * 60 * 24 },
      );

      const stub = env.VIDEO_JOB.get(env.VIDEO_JOB.idFromName(jobId));
      await stub.fetch("https://video-job/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // selfOrigin lets the Container ping real per-step progress back at
        // this same Worker (see the /jobs/:jobId/progress route below) —
        // without it VideoJob.ts has no public URL to hand the Container.
        // openaiKey só viaja quando alguma operação burn_captions veio sem
        // `words` — é o que permite a transcrição acontecer AQUI, dentro do
        // job assíncrono, em vez de bloquear a Pages Function que cria o job.
        body: JSON.stringify({
          jobId,
          sourceUrl: body.sourceUrl,
          operations: body.operations,
          selfOrigin: url.origin,
          openaiKey: body.openaiKey,
        }),
      });

      return json({ jobId }, 202);
    }

    // Per-step progress ping from the Container, relayed through the
    // Durable Object's containerRequest — see VideoJob.ts's runJob(). Mostly
    // patches `step`, but also carries the transcript once a burn_captions
    // operation finishes transcribing — the Container's /run response is
    // pure video bytes, so this ping is the only channel back for that text
    // before the job's final "done" write (which the Durable Object does
    // itself, and which must not clobber this field — see setStatus's spread
    // of the current record).
    const progressMatch = url.pathname.match(/^\/jobs\/([^/]+)\/progress$/);
    if (request.method === "POST" && progressMatch) {
      const jobId = progressMatch[1];
      const payload = await request.json<{
        step?: string;
        stage?: string;
        transcription?: { language: string; transcript: string; segmentCount: number };
      }>();
      const key = `video_job:${jobId}`;
      const raw = await env.PMIA_KV.get(key);
      if (raw) {
        const record = JSON.parse(raw);
        if (record.status !== "done" && record.status !== "error") {
          await env.PMIA_KV.put(
            key,
            JSON.stringify({
              ...record,
              step: payload.step,
              ...(payload.stage ? { stage: payload.stage } : {}),
              ...(payload.transcription ? { transcription: payload.transcription } : {}),
              updatedAt: Date.now(),
            }),
            { expirationTtl: 60 * 60 * 24 },
          );
        }
      }
      return new Response(null, { status: 204 });
    }

    if (request.method === "GET" && url.pathname.startsWith("/jobs/")) {
      const jobId = url.pathname.slice("/jobs/".length);
      const raw = await env.PMIA_KV.get(`video_job:${jobId}`);
      if (!raw) return json({ error: "job não encontrado" }, 404);
      return json({ jobId, ...JSON.parse(raw) });
    }

    return json({ error: "not found" }, 404);
  },
};

