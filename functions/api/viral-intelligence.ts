import { analyzeOpportunity, clampSignal, type OpportunityInput } from "../../cf-shared/viralIntelligence";
import { identificar, type AcessoEnv } from "../../cf-shared/acesso";

interface Env extends AcessoEnv {
  /** Desligado por padrão: permite rollout e rollback sem mexer no app. */
  VIRAL_INTELLIGENCE_ENABLED?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function cleanText(value: unknown, max: number): string {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const urls: string[] = [];
  for (const item of value.slice(0, 5)) {
    try {
      const url = new URL(String(item));
      if ((url.protocol === "https:" || url.protocol === "http:") && !urls.includes(url.toString())) urls.push(url.toString());
    } catch {
      // URL inválida não entra no relatório e nunca é buscada por esta rota.
    }
  }
  return urls;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  if (env.VIRAL_INTELLIGENCE_ENABLED !== "true") {
    return json({ error: "Viral Intelligence está desligada no momento." }, 503);
  }
  if (!(await identificar(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const topic = cleanText(body.topic, 180);
  const niche = cleanText(body.niche, 100);
  const country = cleanText(body.country, 80);
  const platform = cleanText(body.platform, 60);
  if (topic.length < 3 || !niche || !country || !platform) {
    return json({ error: "Informe tema, nicho, país e plataforma." }, 400);
  }

  const rawSignals = body.signals && typeof body.signals === "object" ? body.signals as Record<string, unknown> : {};
  const input: OpportunityInput = {
    topic,
    niche,
    country,
    platform,
    signals: {
      growth: clampSignal(Number(rawSignals.growth)),
      competition: clampSignal(Number(rawSignals.competition)),
      freshness: clampSignal(Number(rawSignals.freshness)),
      formatFit: clampSignal(Number(rawSignals.formatFit)),
      evidenceQuality: clampSignal(Number(rawSignals.evidenceQuality)),
    },
  };
  const sourceUrls = cleanUrls(body.sourceUrls);
  const analysis = analyzeOpportunity(input);
  return json({ ...analysis, source: "manual", sourceUrls });
};
