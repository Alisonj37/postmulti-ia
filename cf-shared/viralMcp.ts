import { DEFAULT_SERVER_MODEL } from "./aiModels";
import { analyzeOpportunity, type OpportunityInput, type OpportunityAnalysis } from "./viralIntelligence";
import { generateServerText } from "./serverAi";

export interface ViralOpportunityRecord {
  id: string;
  createdAt: number;
  input: OpportunityInput;
  analysis: OpportunityAnalysis;
  source: "manual";
  sourceUrls: string[];
}

interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  list?: (options: { prefix: string }) => Promise<{ keys: Array<{ name: string }> }>;
}

type StoredKeys = { openai?: string; openrouter?: string; model?: string };

const clean = (value: unknown, max: number) => String(value || "").replace(/\s+/g, " ").trim().slice(0, max);

function normalizeInput(value: Record<string, unknown>): OpportunityInput {
  const signals = (value.signals && typeof value.signals === "object" ? value.signals : {}) as Record<string, unknown>;
  return {
    topic: clean(value.topic, 180),
    niche: clean(value.niche, 120),
    country: clean(value.country, 80),
    platform: clean(value.platform, 80),
    signals: {
      growth: Number(signals.growth) || 0,
      competition: Number(signals.competition) || 0,
      freshness: Number(signals.freshness) || 0,
      formatFit: Number(signals.formatFit) || 0,
      evidenceQuality: Number(signals.evidenceQuality) || 0,
    },
  };
}

function parseBrief(text: string, fallbackTitle: string) {
  const raw = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  let value: Record<string, unknown> = {};
  try { value = JSON.parse(raw) as Record<string, unknown>; } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) try { value = JSON.parse(match[0]) as Record<string, unknown>; } catch { /* invalid response */ }
  }
  const scenes = Array.isArray(value.scenes) ? value.scenes.slice(0, 6).map((scene) => {
    const item = scene && typeof scene === "object" ? scene as Record<string, unknown> : {};
    return { visual: clean(item.visual, 240), narration: clean(item.narration, 360) };
  }).filter((scene) => scene.visual || scene.narration) : [];
  const development = Array.isArray(value.development) ? value.development.slice(0, 4).map((item) => clean(item, 240)).filter(Boolean) : [];
  const result = {
    title: clean(value.title, 120) || fallbackTitle,
    hook: clean(value.hook, 260),
    problem: clean(value.problem, 360),
    promise: clean(value.promise, 360),
    development,
    proof: clean(value.proof, 360),
    cta: clean(value.cta, 220),
    script: clean(value.script, 2600),
    scenes,
  };
  if (!result.hook || !result.script || result.scenes.length === 0) throw new Error("A IA respondeu sem uma estrutura de roteiro válida. Tente novamente.");
  return result;
}

function scriptPrompt(record: ViralOpportunityRecord): string {
  const { input, analysis } = record;
  return `Crie um briefing e roteiro ORIGINAL em português brasileiro. Não copie criadores, anúncios ou textos de referência; use apenas a oportunidade abaixo como estratégia.

Tema: ${input.topic}
Nicho: ${input.niche}
País: ${input.country}
Plataforma: ${input.platform}
Score: ${analysis.score}/100
Recomendação: ${analysis.recommendation}
Ideia-base: ${analysis.ideas[0]?.title || input.topic}
Hook-base: ${analysis.ideas[0]?.hook || ""}

Regras:
- Não invente fatos, resultados, números ou prova social. Se não houver prova verificável, deixe "proof" como uma orientação honesta.
- Crie uma abordagem própria, não uma adaptação frase a frase.
- Não publique, não acione mídia e não inclua chaves, URLs privadas ou instruções técnicas.
- Produza roteiro de 30 a 45 segundos, natural para narração.
- Retorne somente JSON válido:
{"title":"","hook":"","problem":"","promise":"","development":["",""],"proof":"","cta":"","script":"","scenes":[{"visual":"","narration":""}]}`;
}

async function storedKeys(kv: KvLike): Promise<StoredKeys> {
  try {
    const raw = await kv.get("api_keys");
    return raw ? JSON.parse(raw) as StoredKeys : {};
  } catch { return {}; }
}

export async function analyzeViralForMcp(kv: KvLike, value: Record<string, unknown>, sourceUrls: string[] = []) {
  const input = normalizeInput(value);
  if (!input.topic || !input.niche || !input.country || !input.platform) throw new Error("topic, niche, country e platform são obrigatórios.");
  const analysis = analyzeOpportunity(input);
  const record: ViralOpportunityRecord = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    input,
    analysis,
    source: "manual",
    sourceUrls: sourceUrls.filter((url) => /^https:\/\//i.test(url)).slice(0, 8),
  };
  await kv.put(`viral_opportunity:${record.id}`, JSON.stringify(record));
  return { ...analysis, source: record.source, sourceUrls: record.sourceUrls, record };
}

export async function listViralForMcp(kv: KvLike) {
  if (!kv.list) return [];
  const listed = await kv.list({ prefix: "viral_opportunity:" });
  const records: ViralOpportunityRecord[] = [];
  for (const key of listed.keys.slice(0, 30)) {
    const raw = await kv.get(key.name);
    if (!raw) continue;
    try {
      const record = JSON.parse(raw) as ViralOpportunityRecord;
      if (record.id && record.input && record.analysis) records.push(record);
    } catch { /* ignore malformed history item */ }
  }
  return records.sort((a, b) => b.createdAt - a.createdAt);
}

export async function generateViralBriefForMcp(kv: KvLike, opportunityId: string) {
  const raw = await kv.get(`viral_opportunity:${opportunityId}`);
  if (!raw) throw new Error("Oportunidade não encontrada.");
  const record = JSON.parse(raw) as ViralOpportunityRecord;
  const keys = await storedKeys(kv);
  if (!keys.openai && !keys.openrouter) throw new Error("Configure sua chave OpenAI ou OpenRouter em Configurações.");
  const generated = await generateServerText(
    { openai: keys.openai || null, openrouter: keys.openrouter || null, model: keys.model || DEFAULT_SERVER_MODEL },
    scriptPrompt(record),
    2200,
    "low",
    "auto",
  );
  return { opportunityId, brief: parseBrief(generated, record.input.topic) };
}
