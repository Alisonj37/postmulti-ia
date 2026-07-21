// Cloudflare replacement for the Supabase "late-oauth" edge function.
// Starts the Zernio OAuth connect flow for a platform. Route: /api/late-oauth?platform=instagram

import { connectPlatform } from "../../cf-shared/zernio";
import { requireSession } from "../../cf-shared/session";

interface Env {
  ZERNIO_API_KEY?: string;
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  if (!(await requireSession(request, env))) {
    return json({ error: "Não autorizado — faça login" }, 401);
  }
  if (!env.ZERNIO_API_KEY) {
    return json({ error: "ZERNIO_API_KEY não configurada no Cloudflare" }, 500);
  }

  const platform = new URL(request.url).searchParams.get("platform");
  if (!platform) return json({ error: "parâmetro 'platform' é obrigatório" }, 400);

  try {
    const { status, body } = await connectPlatform(env.ZERNIO_API_KEY, platform);
    if (status < 200 || status >= 300) {
      return json({ error: `Zernio retornou ${status}`, detail: body }, status);
    }
    return new Response(body, { status: 200, headers: { ...cors, "Content-Type": "application/json" } });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
