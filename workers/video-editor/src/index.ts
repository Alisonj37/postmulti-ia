// Entry point for the standalone video-editor Worker. Deployed separately
// from the Pages project (see README.md) — functions/_middleware.ts calls
// POST /jobs here to kick off an edit and reads job status straight out of
// the shared PMIA_KV namespace (no need to round-trip through this Worker
// again for that).

export { VideoJob } from "./VideoJob.js";

export interface Env {
  VIDEO_JOB: DurableObjectNamespace;
  PMIA_KV: KVNamespace;
  VIDEO_EDITOR_SECRET?: string;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}

function authorized(request: Request, env: Env): boolean {
  if (!env.VIDEO_EDITOR_SECRET) return false;
  return request.headers.get("authorization") === `Bearer ${env.VIDEO_EDITOR_SECRET}`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!authorized(request, env)) {
      return json({ error: "Não autorizado" }, 401);
    }

    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/jobs") {
      const body = await request.json<{ sourceUrl?: string; operations?: unknown[] }>();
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
        body: JSON.stringify({ jobId, sourceUrl: body.sourceUrl, operations: body.operations }),
      });

      return json({ jobId }, 202);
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
