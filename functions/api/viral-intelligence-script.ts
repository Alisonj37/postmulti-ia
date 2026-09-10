import { DEFAULT_SERVER_MODEL } from "../../cf-shared/aiModels";
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { generateServerText } from "../../cf-shared/serverAi";
import type { ViralOpportunityRecord } from "./viral-intelligence";

interface Env extends AcessoEnv { VIRAL_INTELLIGENCE_ENABLED?: string; }
type StoredKeys = { openai?: string; openrouter?: string; model?: string };
const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};
const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const clean = (value: unknown, max: number) => String(value || "").replace(/\s+/g, " ").trim().slice(0, max);

async function keysFor(kv: ReturnType<typeof kvDoPedido>): Promise<StoredKeys> {
  try { const raw = await kv?.get("api_keys"); return raw ? JSON.parse(raw) as StoredKeys : {}; } catch { return {}; }
}

function parseBrief(text: string, fallbackTitle: string) {
  const raw = text.trim().replace(/^\`\`\`(?:json)?/i, "").replace(/\`\`\`$/i, "").trim();
  let value: Record<string, unknown> = {};
  try { value = JSON.parse(raw) as Record<string, unknown>; } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) try { value = JSON.parse(match[0]) as Record<string, unknown>; } catch { /* resposta inválida abaixo */ }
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

function prompt(record: ViralOpportunityRecord): string {
  const { input, analysis } = record;
  return `Crie um briefing e roteiro ORIGINAL em português brasileiro. Não copie criadores, anúncios ou textos de referência; use apenas a oportunidade abaixo como estratégia.

OPORTUNIDADE
Tema: ${input.topic}
Nicho: ${input.niche}
País: ${input.country}
Plataforma: ${input.platform}
Score: ${analysis.score}/100
Recomendação: ${analysis.recommendation}
Ideia-base: ${analysis.ideas[0]?.title || input.topic}
Hook-base: ${analysis.ideas[0]?.hook || ""}

REGRAS
- Não invente fatos, resultados, números ou prova social. Se não houver prova verificável, deixe "proof" como uma orientação honesta.
- Crie uma abordagem própria, não uma adaptação frase a frase de qualquer conteúdo.
- Não publique, não acione mídia e não inclua chaves, URLs privadas ou instruções técnicas.
- Produza roteiro de 30 a 45 segundos, natural para narração.
- Retorne somente JSON válido:
{"title":"", "hook":"", "problem":"", "promise":"", "development":["",""], "proof":"", "cta":"", "script":"", "scenes":[{"visual":"","narration":""}]}`;
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  if (env.VIRAL_INTELLIGENCE_ENABLED !== "true") return json({ error: "Viral Intelligence está desligada no momento." }, 503);
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  if (!identidade.veredito.liberado) return json({ error: identidade.veredito.texto }, 403);
  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare." }, 503);
  const body = await request.json().catch(() => ({})) as { opportunityId?: unknown };
  const id = clean(body.opportunityId, 80);
  if (!id) return json({ error: "Informe a oportunidade salva." }, 400);
  let record: ViralOpportunityRecord | null = null;
  try { const raw = await kv.get(`viral_opportunity:${id}`); record = raw ? JSON.parse(raw) as ViralOpportunityRecord : null; } catch { /* inválido */ }
  if (!record || record.id !== id) return json({ error: "Oportunidade não encontrada." }, 404);
  const keys = await keysFor(kv);
  if (!keys.openai && !keys.openrouter) return json({ error: "Configure sua chave OpenAI ou OpenRouter em Configurações." }, 400);
  try {
    const generated = await generateServerText({ openai: keys.openai || null, openrouter: keys.openrouter || null, model: keys.model || DEFAULT_SERVER_MODEL }, prompt(record), 2200, "low", "auto");
    const brief = parseBrief(generated, record.input.topic);
    return json({ opportunityId: id, brief });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Não foi possível gerar o roteiro." }, 502);
  }
};