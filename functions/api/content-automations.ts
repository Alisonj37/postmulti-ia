import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import {
  CONTENT_AUTOMATION_RULES_KEY,
  CONTENT_AUTOMATION_RUNS_KEY,
  nextIntervalRun,
  validateContentAutomationRule,
  type ContentAutomationRule,
  type ContentAutomationRun,
} from "../../cf-shared/contentAutomation";

type Env = AcessoEnv;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};
const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

function makeRule(input: Omit<ContentAutomationRule, "id" | "createdAt" | "updatedAt" | "lastRunAt" | "lastSuccessAt" | "nextRunAt" | "lastError">): ContentAutomationRule {
  const now = new Date().toISOString();
  return {
    ...input,
    id: crypto.randomUUID(),
    name: input.name.trim(),
    niche: input.niche.trim(),
    categories: input.categories.map((value) => value.trim()).filter(Boolean),
    keywords: input.keywords.map((value) => value.trim()).filter(Boolean),
    createdAt: now,
    updatedAt: now,
    lastRunAt: null,
    lastSuccessAt: null,
    nextRunAt: input.enabled ? nextIntervalRun(input.schedule) : null,
    lastError: null,
    runRequestedAt: null,
  };
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // As automações de conteúdo são do cliente.
  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const rules = await readList<ContentAutomationRule>(kv, CONTENT_AUTOMATION_RULES_KEY);
  if (request.method === "GET") {
    const runs = await readList<ContentAutomationRun>(kv, CONTENT_AUTOMATION_RUNS_KEY);
    return json({ rules, runs: runs.slice(-100).reverse() });
  }

  try {
    const body = await request.json() as Partial<ContentAutomationRule> & { id?: string; action?: "run_now" };
    if (request.method === "POST") {
      const issue = validateContentAutomationRule(body);
      if (issue) return json({ error: issue }, 400);
      const rule = makeRule(body as Parameters<typeof makeRule>[0]);
      await writeList(kv, CONTENT_AUTOMATION_RULES_KEY, [...rules, rule]);
      return json({ rule }, 201);
    }
    if (request.method === "PATCH") {
      const index = rules.findIndex((rule) => rule.id === body.id);
      if (index < 0) return json({ error: "Automação não encontrada" }, 404);
      const current = rules[index];
      const now = new Date().toISOString();
      if (body.action === "run_now") {
        const queued: ContentAutomationRule = {
          ...current,
          enabled: true,
          runRequestedAt: now,
          nextRunAt: now,
          lastError: null,
          updatedAt: now,
        };
        rules[index] = queued;
        await writeList(kv, CONTENT_AUTOMATION_RULES_KEY, rules);
        return json({ rule: queued, queued: true });
      }
      const enabling = body.enabled === true && !current.enabled;
      const next = {
        ...current,
        ...body,
        id: current.id,
        createdAt: current.createdAt,
        updatedAt: now,
        runRequestedAt: body.enabled === false ? null : enabling ? now : current.runRequestedAt,
        nextRunAt: body.enabled === false
          ? null
          : body.schedule
            ? nextIntervalRun(body.schedule)
            : enabling
              ? now
              : current.nextRunAt,
      } as ContentAutomationRule;
      const issue = validateContentAutomationRule(next);
      if (issue) return json({ error: issue }, 400);
      rules[index] = next;
      await writeList(kv, CONTENT_AUTOMATION_RULES_KEY, rules);
      return json({ rule: next });
    }
    if (request.method === "DELETE") {
      if (!body.id) return json({ error: "id é obrigatório" }, 400);
      await writeList(kv, CONTENT_AUTOMATION_RULES_KEY, rules.filter((rule) => rule.id !== body.id));
      return json({ ok: true });
    }
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 500);
  }
  return json({ error: "Método não suportado" }, 405);
};
