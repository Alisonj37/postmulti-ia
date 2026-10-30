// Starts a video-editor job from the app's own UI (VideoEditorPro.tsx) — the
// same startVideoEditJob the MCP tool edit_video uses, so the manual builder
// and an AI agent calling the MCP tool behave identically. Cloudinary
// cloud/preset come from the same server-side "api_keys" KV blob Settings
// writes to (functions/api/keys.ts) — not the request body — so a key saved
// once in Settings just works here too, same as it already does for the MCP
// tool. The OpenAI key too: the frontend no longer sends keys in the body, so
// reading it only from there made every caption job fail with "OpenAI não
// configurado" even with the key saved (chaveOpenaiDoPedido).
// Route: /api/video-edit-run   Body: { videoUrl, operations, openaiApiKey }

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { startVideoEditJob } from "../../cf-shared/videoEditor";
import { chaveOpenaiDoPedido } from "../../cf-shared/chavesDaConta";

/** O KV já no escopo da conta — é o que estas funções auxiliares recebem. */
type KVDoPedido =
  | {
      get(key: string): Promise<string | null>;
      put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
    }
  | undefined;

interface KVNamespace {
  get(key: string): Promise<string | null>;
}
interface Env extends AcessoEnv {
  VIDEO_EDITOR_URL?: string;
  VIDEO_EDITOR_SECRET?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

async function getStoredKey(kv: KVDoPedido, name: string): Promise<string | null> {
  if (!kv) return null;
  try {
    const blob = await kv.get("api_keys");
    if (!blob) return null;
    const map = JSON.parse(blob) as Record<string, string>;
    return map[name] || null;
  } catch {
    return null;
  }
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // O trabalho de vídeo é do cliente.
  const kv = kvDoPedido(env, identidade);

  try {
    const body = await request.json();
    const videoUrl: string = typeof body.videoUrl === "string" ? body.videoUrl : "";
    const operations: unknown[] = Array.isArray(body.operations) ? body.operations : [];
    const openaiKey = (await chaveOpenaiDoPedido(request, env, body.openaiApiKey)) || null;

    const [cloudinaryCloud, cloudinaryPreset] = await Promise.all([
      getStoredKey(kv, "cloudinary_cloud"),
      getStoredKey(kv, "cloudinary_preset"),
    ]);

    const { jobId } = await startVideoEditJob(
      {
        videoEditorUrl: env.VIDEO_EDITOR_URL || "",
        videoEditorSecret: env.VIDEO_EDITOR_SECRET || "",
        tenantId: identidade.conta?.id,
        cloudinaryCloud,
        cloudinaryPreset,
        openaiKey,
      },
      videoUrl,
      operations,
    );

    return json({ jobId });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};

