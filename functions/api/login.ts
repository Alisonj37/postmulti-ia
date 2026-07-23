// Owner login. POST { password } → { token } when it matches APP_PASSWORD.
// Rate-limited per IP (KV-backed) since this single password gates publish
// access to every connected client account. Route: /api/login

import { signSession, timingSafeEqual } from "../../cf-shared/session";
import { clientIp, isRateLimited, recordFailedAttempt, clearAttempts, MAX_ATTEMPTS } from "../../cf-shared/rateLimit";

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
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

  const rateLimitKey = `login_attempts:${clientIp(request)}`;
  if (await isRateLimited(env.PMIA_KV, rateLimitKey)) {
    return json({ error: `Muitas tentativas incorretas (limite: ${MAX_ATTEMPTS}). Aguarde alguns minutos antes de tentar de novo.` }, 429);
  }

  let body: { password?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const password = String(body.password || "");
  if (!password || !timingSafeEqual(password, env.APP_PASSWORD)) {
    await recordFailedAttempt(env.PMIA_KV, rateLimitKey);
    return json({ error: "Senha incorreta" }, 401);
  }

  await clearAttempts(env.PMIA_KV, rateLimitKey);
  const token = await signSession(env.APP_PASSWORD, SESSION_TTL);
  return json({ token, expiresIn: SESSION_TTL });
};
