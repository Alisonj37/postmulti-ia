// Cloudflare replacement for the Supabase "late-proxy" edge function.
// Generic passthrough to the Zernio API using the user's ZERNIO_API_KEY
// (set as a Cloudflare environment variable). Route: /api/late-proxy?path=...

import { zernioProxy } from "../../cf-shared/zernio";
import { requireSession } from "../../cf-shared/session";

interface Env {
  ZERNIO_API_KEY?: string;
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(typeof payload === "string" ? payload : JSON.stringify(payload), {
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

  const url = new URL(request.url);
  const path = url.searchParams.get("path") || "accounts";
  const method = (request.method === "GET" ? "GET" : request.method) as "GET" | "POST" | "PUT";

  try {
    const body = method !== "GET" ? await request.text() : undefined;
    const { status, body: respBody } = await zernioProxy(env.ZERNIO_API_KEY, path, method, body);
    return new Response(respBody, {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
