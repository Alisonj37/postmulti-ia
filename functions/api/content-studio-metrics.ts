// Endpoint de telemetria, cache e política de priorização de modelos do Content Studio.
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import {
  CONTENT_STUDIO_METRICS_KEY,
  CONTENT_STUDIO_POLICY_KEY,
  DEFAULT_CONTENT_STUDIO_POLICY,
  MAX_METRIC_EVENTS,
  sanitizePolicy,
  summarizeContentStudioMetrics,
  type ContentStudioMetricEvent,
} from "../../cf-shared/contentStudioPrioritization";
import { lerUso, limitesDaConta, mesDe } from "../../cf-shared/limitesDoPlano";
import { planoEfetivo } from "../../cf-shared/recursosDoPlano";

type Env = AcessoEnv;

const cors = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  Vary: "Origin",
};

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { ...cors, "content-type": "application/json", "Cache-Control": "no-store" },
  });

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  const kv = kvDoPedido(env, identidade);
  const plano = planoEfetivo(identidade);
  const limites = limitesDaConta(plano);

  try {
    const rawPolicy = await kv?.get(CONTENT_STUDIO_POLICY_KEY);
    let policy = rawPolicy
      ? sanitizePolicy(JSON.parse(rawPolicy))
      : { ...DEFAULT_CONTENT_STUDIO_POLICY };

    const rawEvents = await kv?.get(CONTENT_STUDIO_METRICS_KEY);
    let events: ContentStudioMetricEvent[] = [];
    if (rawEvents) {
      try {
        const parsed = JSON.parse(rawEvents);
        if (Array.isArray(parsed)) events = parsed as ContentStudioMetricEvent[];
      } catch {
        events = [];
      }
    }

    if (request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const action = String(body.action || "update_policy");

      if (action === "update_policy") {
        const nextPolicy = sanitizePolicy({
          ...policy,
          ...(body.policy && typeof body.policy === "object" ? (body.policy as Record<string, unknown>) : {}),
          cacheVersion: policy.cacheVersion,
          updatedAt: new Date().toISOString(),
        });
        policy = nextPolicy;
        await kv?.put(CONTENT_STUDIO_POLICY_KEY, JSON.stringify(policy));
      } else if (action === "clear_cache") {
        policy = {
          ...policy,
          cacheVersion: policy.cacheVersion + 1,
          updatedAt: new Date().toISOString(),
        };
        await kv?.put(CONTENT_STUDIO_POLICY_KEY, JSON.stringify(policy));
      } else if (action === "reset_metrics") {
        events = [];
        await kv?.put(CONTENT_STUDIO_METRICS_KEY, JSON.stringify(events));
      } else if (action === "record_event" && body.event && typeof body.event === "object") {
        const ev = body.event as ContentStudioMetricEvent;
        if (ev.id && ev.stage) {
          events = [...events.filter((item) => item.id !== ev.id), ev].slice(-MAX_METRIC_EVENTS);
          await kv?.put(CONTENT_STUDIO_METRICS_KEY, JSON.stringify(events));
        }
      } else {
        return json({ error: "Ação inválida" }, 400);
      }
    } else if (request.method !== "GET") {
      return json({ error: "Método não suportado" }, 405);
    }

    const uso = await lerUso(kv);
    const summary = summarizeContentStudioMetrics(events);

    return json({
      policy,
      summary,
      quota: {
        mes: mesDe(),
        faixa: limites.faixa,
        usado: uso.ia,
        teto: limites.ia,
        postsPorRede: uso.posts,
        tetoPosts: limites.posts,
      },
    });
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message : "Erro ao processar métricas do Content Studio" },
      500,
    );
  }
};
