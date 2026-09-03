// Polls a single InVideo job status (one subrequest per call) — the frontend
// loops on this. Route: /api/invideo-status  Body: { jobId, invideoApiKey }

import { requireSession } from "../../cf-shared/session";

interface Env {
  APP_PASSWORD?: string;
  /** Rollback-only switch. The InVideo UI is intentionally hidden. */
  INVIDEO_ENABLED?: string;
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
  if (env.INVIDEO_ENABLED !== "true") {
    return json({ error: "A integração InVideo está desativada. Use o Estúdio de Vídeo." }, 410);
  }

  try {
    const { jobId, invideoApiKey } = await request.json();
    if (!jobId || !invideoApiKey) return json({ error: "Campos obrigatórios: jobId, invideoApiKey" }, 400);

    const res = await fetch(`https://api.invideo.io/v1/videos/${jobId}`, {
      headers: { Authorization: `Bearer ${invideoApiKey}` },
    });
    if (!res.ok) return json({ status: "processing" });

    const data = await res.json();
    if (data.status === "completed" && data.download_url) return json({ status: "done", videoUrl: data.download_url });
    if (data.status === "done" && data.result_url) return json({ status: "done", videoUrl: data.result_url });
    if (data.status === "failed" || data.status === "error") {
      return json({ status: "failed", error: data.error || "Processamento falhou" });
    }
    return json({ status: "processing" });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
