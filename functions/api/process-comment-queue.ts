// Flushes due delayed DMs from the "Comentário vira DM" queue. Cloudflare
// Pages Functions have no cron/scheduled handler of their own, so this
// endpoint exists to be pinged periodically by an external scheduler — see
// .github/workflows/process-comment-queue.yml, which calls it every 5
// minutes via GitHub Actions' own cron. No user session is available to a
// scheduled job, so this is protected by a shared secret header instead.
// Route: /api/process-comment-queue   POST  (header: X-Cron-Secret)

import { type KVNamespace } from "../../cf-shared/kvStore";
import { processDueDms } from "../../cf-shared/commentAutomations";
import { timingSafeEqual } from "../../cf-shared/session";
import { recordUptimeSample } from "../../cf-shared/statusStore";

interface Env {
  PMIA_KV?: KVNamespace;
  CRON_SECRET?: string;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  if (!env.CRON_SECRET) {
    return new Response(JSON.stringify({ error: "CRON_SECRET não configurado no Cloudflare" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }

  const provided = request.headers.get("X-Cron-Secret") || "";
  if (!timingSafeEqual(provided, env.CRON_SECRET)) {
    return new Response("Forbidden", { status: 403 });
  }

  // This tick is the app's only regular heartbeat, so it doubles as the
  // uptime sampler for the Painel de Status — a failure here means the
  // Functions runtime or KV is unhealthy, which is exactly what uptime
  // should reflect.
  try {
    const result = await processDueDms(env.PMIA_KV);
    await recordUptimeSample(env.PMIA_KV, true);
    return new Response(JSON.stringify({ ok: true, ...result }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    await recordUptimeSample(env.PMIA_KV, false);
    return new Response(
      JSON.stringify({ ok: false, error: e instanceof Error ? e.message : "Erro desconhecido" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
};
