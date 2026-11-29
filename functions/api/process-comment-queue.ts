// Flushes due delayed DMs from the "Comentário vira DM" queue. Cloudflare
// Pages Functions have no cron/scheduled handler of their own, so this
// endpoint exists to be pinged periodically by an external scheduler — see
// .github/workflows/process-comment-queue.yml, which calls it every 5
// minutes via GitHub Actions' own cron. No user session is available to a
// scheduled job, so this is protected by a shared secret header instead.
// Route: /api/process-comment-queue   POST  (header: X-Cron-Secret)

import { processDueDms } from "../../cf-shared/commentAutomations";
import { processDueScheduledPosts } from "../../cf-shared/scheduledDirectPosts";
import { timingSafeEqual } from "../../cf-shared/session";
import { recordUptimeSample } from "../../cf-shared/statusStore";
import { type AcessoEnv } from "../../cf-shared/acesso";
import { emCadaConta } from "../../cf-shared/varredura";
import { varrerVencimentosWhatsapp } from "../../cf-shared/whatsappAutomacao";
import { type WhatsappApiEnv } from "../../cf-shared/whatsappApi";

interface Env extends AcessoEnv, WhatsappApiEnv {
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
    // A fila de cada cliente é a fila dele. O agendador não tem sessão, então a
    // varredura passa por cada conta liberada — e a suspensa fica de fora, que
    // é o que faz a suspensão valer também para a automação.
    const { resultados, erros } = await emCadaConta(env, async (kv) => {
      const dms = await processDueDms(kv);
      const scheduled = await processDueScheduledPosts(kv);
      return { dms, scheduled };
    });
    const result = resultados.reduce(
      (soma, r) => ({
        processed: soma.processed + (r?.dms?.processed || 0),
        remaining: soma.remaining + (r?.dms?.remaining || 0),
        scheduledProcessed: soma.scheduledProcessed + (r?.scheduled?.processed || 0),
        scheduledFailed: soma.scheduledFailed + (r?.scheduled?.failed || 0),
        scheduledRemaining: soma.scheduledRemaining + (r?.scheduled?.remaining || 0),
      }),
      { processed: 0, remaining: 0, scheduledProcessed: 0, scheduledFailed: 0, scheduledRemaining: 0 },
    );
    // A amostra de disponibilidade é da INSTALAÇÃO, não de um cliente: vai no
    // KV global de propósito.
    await recordUptimeSample(env.PMIA_KV, true);
    // O aviso de vencimento pelo WhatsApp pega carona neste relógio (Pages),
    // e não no Worker: assim não depende de publicar o Worker pelo GitHub
    // Actions. Ele mesmo limita a uma passada por hora e nunca lança.
    const whatsapp = await varrerVencimentosWhatsapp(env.PMIA_KV, env);
    return new Response(JSON.stringify({ ok: true, ...result, contas: resultados.length, erros, whatsapp }), {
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
