// Tells the frontend whether a login is required (i.e. APP_PASSWORD is set)
// and, if a session token is sent, whether it is currently valid.
// Route: /api/auth-status

import { loginRequired, requireSession } from "../../cf-shared/session";

interface Env {
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const required = loginRequired(env);
  const authed = await requireSession(request, env);
  return new Response(JSON.stringify({ required, authed }), {
    headers: { ...cors, "Content-Type": "application/json" },
  });
};
