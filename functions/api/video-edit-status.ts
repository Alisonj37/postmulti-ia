// Polls a video-editor job's status. The job itself runs in the
// standalone video-editor Worker (workers/video-editor); this endpoint
// endpoint just reads the status the Worker's Durable Object wrote to the
// SAME PMIA_KV namespace, so it doesn't need to call that Worker again.
// Route: /api/video-edit-status   Body: { jobId }

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";

interface KVNamespace {
  get(key: string): Promise<string | null>;
}
type Env = AcessoEnv;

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
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // O trabalho de vídeo é do cliente.
  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ error: "KV não configurado" }, 500);

  try {
    const { jobId } = await request.json();
    if (!jobId) return json({ error: "Campo obrigatório: jobId" }, 400);

    const raw = await kv.get(`video_job:${jobId}`);
    if (!raw) return json({ status: "error", error: "Job não encontrado (pode ter expirado)" }, 404);

    const record = JSON.parse(raw) as { status: string; step?: string; resultKey?: string; error?: string };
    if (record.status === "done" && record.resultKey) {
      const origin = new URL(request.url).origin;
      return json({ status: "done", videoUrl: `${origin}/media/${record.resultKey}` });
    }
    if (record.status === "error") return json({ status: "error", error: record.error || "Falhou" });
    return json({ status: record.status, step: record.step });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
