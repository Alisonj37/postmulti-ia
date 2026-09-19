import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, readRecord, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import {
  CONTENT_AUTOMATION_CONTROLS_KEY,
  CONTENT_AUTOMATION_RULES_KEY,
  CONTENT_AUTOMATION_RUNS_KEY,
  applyContentAutomationControl,
  nextIntervalRun,
  prepareContentAutomationRuleForStorage,
  validateContentAutomationRule,
  type ContentAutomationControls,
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
  const controls = (await readRecord<ContentAutomationControls>(kv, CONTENT_AUTOMATION_CONTROLS_KEY)) || {};
  if (request.method === "GET") {
    const runs = await readList<ContentAutomationRun>(kv, CONTENT_AUTOMATION_RUNS_KEY);
    const publicRules = rules.map((rule) => applyContentAutomationControl(rule, controls));
    const storageRules = publicRules.map((rule) => prepareContentAutomationRuleForStorage(rule, controls));
    if (storageRules.some((rule, index) => JSON.stringify(rule) !== JSON.stringify(rules[index]))) {
      // Self-heal a stale runtime write from a Worker version that predates the
      // separate manual controls. The panel polls this route every 30 seconds.
      await writeList(kv, CONTENT_AUTOMATION_RULES_KEY, storageRules);
    }
    return json({ rules: publicRules, runs: runs.slice(-100).reverse() });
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
      const current = applyContentAutomationControl(rules[index], controls);
      const now = new Date().toISOString();
      if (body.action === "run_now") {
        if (!current.enabled) return json({ error: "Ative a automação antes de executar agora." }, 409);
        const queued: ContentAutomationRule = {
          ...current,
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
      if (typeof body.enabled === "boolean") {
        controls[current.id] = body.enabled
          ? { enabled: true, updatedAt: now }
          : { enabled: false, updatedAt: now, schedule: current.schedule, lastError: current.lastError };
        await kv.put(CONTENT_AUTOMATION_CONTROLS_KEY, JSON.stringify(controls));
      } else if (!current.enabled && body.schedule) {
        controls[current.id] = { ...controls[current.id], enabled: false, updatedAt: now, schedule: body.schedule };
        await kv.put(CONTENT_AUTOMATION_CONTROLS_KEY, JSON.stringify(controls));
      }
      rules[index] = prepareContentAutomationRuleForStorage(next, controls);
      await writeList(kv, CONTENT_AUTOMATION_RULES_KEY, rules);
      return json({ rule: applyContentAutomationControl(rules[index], controls) });
    }
    if (request.method === "DELETE") {
      if (!body.id) return json({ error: "id é obrigatório" }, 400);
      await writeList(kv, CONTENT_AUTOMATION_RULES_KEY, rules.filter((rule) => rule.id !== body.id));
      if (controls[body.id]) {
        delete controls[body.id];
        await kv.put(CONTENT_AUTOMATION_CONTROLS_KEY, JSON.stringify(controls));
      }
      return json({ ok: true });
    }
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 500);
  }
  return json({ error: "Método não suportado" }, 405);
};
