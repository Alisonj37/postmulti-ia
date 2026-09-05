// Polls connected Instagram accounts for posts published outside the app and
// fires the "instagram_post_detected" automation trigger for them.
//
// Meta has no webhook for the account owner publishing their own media, so
// this has to run on a schedule; like the DM queue, it's driven by the
// GitHub Actions cron and protected by a shared secret rather than a session
// (a scheduled job has no logged-in user).
// Route: /api/watch-instagram   POST  (header: X-Cron-Secret)

import { watchInstagramAccounts } from "../../cf-shared/instagramWatcher";
import { timingSafeEqual } from "../../cf-shared/session";
import { type AcessoEnv } from "../../cf-shared/acesso";
import { emCadaConta } from "../../cf-shared/varredura";

interface Env extends AcessoEnv {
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
    // O agendador não tem sessão: a varredura passa por cada conta liberada, e
    // cada uma vigia as contas de Instagram dela.
    const { resultados, erros } = await emCadaConta(env, (kv) => watchInstagramAccounts(kv, env.ZERNIO_API_KEY));
    const result = resultados.reduce(
      (soma, r) => ({
        accountsChecked: soma.accountsChecked + (r?.accountsChecked || 0),
        seeded: soma.seeded + (r?.seeded || 0),
        detected: soma.detected + (r?.detected || 0),
        skippedOwn: soma.skippedOwn + (r?.skippedOwn || 0),
      }),
      { accountsChecked: 0, seeded: 0, detected: 0, skippedOwn: 0 },
    );
    return json({ ok: true, ...result, contas: resultados.length, erros });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
