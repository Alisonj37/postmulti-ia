import { analyzeOpportunity, clampSignal, type OpportunityAnalysis, type OpportunityInput } from "../../cf-shared/viralIntelligence";
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";

interface Env extends AcessoEnv {
  /** Desligado por padrão: permite rollout e rollback sem mexer no app. */
  VIRAL_INTELLIGENCE_ENABLED?: string;
}

export interface ViralOpportunityRecord {
  id: string;
  createdAt: number;
  input: OpportunityInput;
  analysis: OpportunityAnalysis;
  source: "manual";
  sourceUrls: string[];
}

const RECORD_PREFIX = "viral_opportunity:";
const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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
      // Referências de pesquisa são exibidas ao usuário. HTTPS evita registrar
      // uma origem alterável em trânsito; esta rota nunca busca essas URLs.
      if (url.protocol === "https:" && !urls.includes(url.toString())) urls.push(url.toString());
    } catch {
      // URL inválida não entra no relatório e nunca é buscada por esta rota.
    }
  }
  return urls;
}

function isRecord(value: unknown): value is ViralOpportunityRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<ViralOpportunityRecord>;
  return typeof record.id === "string" && typeof record.createdAt === "number"
    && record.source === "manual" && !!record.input && !!record.analysis;
}

async function listRecords(kv: NonNullable<ReturnType<typeof kvDoPedido>>): Promise<ViralOpportunityRecord[]> {
  if (!kv.list) return [];
  const listed = await kv.list({ prefix: RECORD_PREFIX });
  const entries = await Promise.all(
    listed.keys.slice(0, 100).map(async ({ name }) => {
      try {
        const raw = await kv.get(name);
        const parsed = raw ? JSON.parse(raw) : null;
        return isRecord(parsed) ? parsed : null;
      } catch {
        return null;
      }
    }),
  );
  return entries.filter((entry): entry is ViralOpportunityRecord => !!entry)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 30);
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  if (env.VIRAL_INTELLIGENCE_ENABLED !== "true") {
    return json({ error: "Viral Intelligence está desligada no momento." }, 503);
  }

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  if (!identidade.veredito.liberado) return json({ error: identidade.veredito.texto }, 403);

  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare." }, 503);
  if (request.method === "GET") return json({ opportunities: await listRecords(kv) });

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
  const record: ViralOpportunityRecord = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    input,
    analysis,
    source: "manual",
    sourceUrls,
  };
  // Um registro por chave evita colisão e perda de escrita concorrente do KV.
  await kv.put(RECORD_PREFIX + record.id, JSON.stringify(record));
  return json({ ...analysis, source: "manual", sourceUrls, record }, 201);
};
