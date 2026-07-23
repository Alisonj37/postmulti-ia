// Read-only publish history for the LinkedIn Direto feature. Written by
// linkedin-publish.ts, read here. Session-protected. Route: /api/linkedin-history

import { requireSession } from "../../cf-shared/session";

interface KVNamespace {
  get(key: string): Promise<string | null>;
}
interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

const HISTORY_KEY = "linkedin_post_history";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  if (!env.PMIA_KV) return json({ history: [] });
  const blob = await env.PMIA_KV.get(HISTORY_KEY);
  let history: unknown[] = [];
  try {
    history = blob ? JSON.parse(blob) : [];
  } catch {
    history = [];
  }
  return json({ history });
};
