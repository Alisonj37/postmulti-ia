// Adapts an existing photo to each platform's aspect ratio via Cloudinary's
// content-aware crop (g_auto) — same feature the MCP tool reformat_image
// exposes, wired here for the app's own Biblioteca de Mídia.
// Route: /api/reformat-image   Body: { imageUrl, formats? }

import { requireSession } from "../../cf-shared/session";
import { SMART_CROP_FORMATS, buildSmartCropUrl } from "../../cf-shared/smartCrop";

interface KVNamespace {
  get(key: string): Promise<string | null>;
}
interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

async function getStoredKey(env: Env, name: string): Promise<string | null> {
  if (!env.PMIA_KV) return null;
  try {
    const blob = await env.PMIA_KV.get("api_keys");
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
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const body = await request.json();
    const imageUrl: string = typeof body.imageUrl === "string" ? body.imageUrl.trim() : "";
    if (!imageUrl) return json({ error: "Campo obrigatório: imageUrl" }, 400);

    const requested: string[] = Array.isArray(body.formats) && body.formats.length > 0 ? body.formats : Object.keys(SMART_CROP_FORMATS);
    const badFormat = requested.filter((id) => !SMART_CROP_FORMATS[id]);
    if (badFormat.length > 0) {
      return json({ error: `Formato desconhecido: ${badFormat.join(", ")}` }, 400);
    }

    const cloud = await getStoredKey(env, "cloudinary_cloud");
    if (!cloud) return json({ error: "Cloudinary não configurado. Defina Cloud name em Configurações." }, 400);

    const images = requested.map((id) => {
      const spec = SMART_CROP_FORMATS[id];
      return { format: id, label: spec.label, width: spec.width, height: spec.height, url: buildSmartCropUrl(cloud, imageUrl, id) };
    });

    return json({ images });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
