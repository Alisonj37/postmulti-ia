// Adapts an existing photo to each platform's aspect ratio via Cloudinary's
// content-aware crop (g_auto) — same feature the MCP tool reformat_image
// exposes, wired here for the app's own Biblioteca de Mídia.
// Route: /api/reformat-image   Body: { imageUrl, formats }

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { reformatImage } from "../../cf-shared/smartCrop";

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
type Env = AcessoEnv;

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

  // A imagem e a chave são do cliente.
  const kv = kvDoPedido(env, identidade);

  try {
    const body = await request.json();
    const imageUrl: string = typeof body.imageUrl === "string" ? body.imageUrl.trim() : "";
    if (!imageUrl) return json({ error: "Campo obrigatório: imageUrl" }, 400);

    const formats: string[] = Array.isArray(body.formats) && body.formats.length > 0 ? body.formats : [];
    if (formats.length === 0) return json({ error: "Escolha ao menos um formato." }, 400);

    const [cloud, preset] = await Promise.all([getStoredKey(kv, "cloudinary_cloud"), getStoredKey(kv, "cloudinary_preset")]);
    if (!cloud || !preset) return json({ error: "Cloudinary não configurado. Defina Cloud name + Upload preset em Configurações." }, 400);

    const images = await reformatImage(cloud, preset, imageUrl, formats);
    return json({ images });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
