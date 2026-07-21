// Owner login. POST { password } → { token } when it matches APP_PASSWORD.
// Route: /api/login

import { signSession, timingSafeEqual } from "../../cf-shared/session";

interface Env {
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const SESSION_TTL = 60 * 60 * 24 * 30; // 30 days

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);

  if (!env.APP_PASSWORD) {
    // App not locked down yet — no login needed.
    return json({ error: "APP_PASSWORD não configurado", loginRequired: false }, 400);
  }

  let body: { password?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const password = String(body.password || "");
  if (!password || !timingSafeEqual(password, env.APP_PASSWORD)) {
    return json({ error: "Senha incorreta" }, 401);
  }

  const token = await signSession(env.APP_PASSWORD, SESSION_TTL);
  return json({ token, expiresIn: SESSION_TTL });
};
