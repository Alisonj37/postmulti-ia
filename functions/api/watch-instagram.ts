// Polls connected Instagram accounts for posts published outside the app and
// fires the "instagram_post_detected" automation trigger for them.
//
// Meta has no webhook for the account owner publishing their own media, so
// this has to run on a schedule; like the DM queue, it's driven by the
// GitHub Actions cron and protected by a shared secret rather than a session
// (a scheduled job has no logged-in user).
// Route: /api/watch-instagram   POST  (header: X-Cron-Secret)

import { type KVNamespace } from "../../cf-shared/kvStore";
import { watchInstagramAccounts } from "../../cf-shared/instagramWatcher";
import { timingSafeEqual } from "../../cf-shared/session";

interface Env {
  PMIA_KV?: KVNamespace;
  CRON_SECRET?: string;
  ZERNIO_API_KEY?: string;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  if (!env.CRON_SECRET) return json({ error: "CRON_SECRET não configurado no Cloudflare" }, 503);
  if (!timingSafeEqual(request.headers.get("X-Cron-Secret") || "", env.CRON_SECRET)) {
    return new Response("Forbidden", { status: 403 });
  }
  if (!env.ZERNIO_API_KEY) return json({ error: "ZERNIO_API_KEY não configurada" }, 503);

  try {
    const result = await watchInstagramAccounts(env.PMIA_KV, env.ZERNIO_API_KEY);
    return json({ ok: true, ...result });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
