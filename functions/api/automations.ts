// Automations CRUD — config is stored in Cloudflare KV (shared, not tied to
// one browser) so the same list is visible to both the app UI and the MCP
// server's own automation tools (list_automations/create_automation/etc. in
// functions/_middleware.ts). The actual trigger logic also lives in
// cf-shared/automations.ts and runs from functions/api/late-proxy.ts (app
// publishes) and functions/_middleware.ts (MCP publishes).
// Route: /api/automations   GET | POST {automation} | PATCH {id, is_active} | DELETE {id}

import { requireSession } from "../../cf-shared/session";
import { type KVNamespace } from "../../cf-shared/kvStore";
import {
  loadAutomations,
  createAutomation,
  setAutomationActive,
  deleteAutomation,
  type AutomationAction,
  type AutomationTrigger,
} from "../../cf-shared/automations";

interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const kvConfigured = !!env.PMIA_KV;

  if (request.method === "GET") {
    const automations = await loadAutomations(env.PMIA_KV);
    return json({ kvConfigured, automations });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as {
        name?: string;
        trigger?: AutomationTrigger;
        action?: AutomationAction;
        webhookUrl?: string;
        repostAccountIds?: string[];
        is_active?: boolean;
      };
      if (!body.name || !body.trigger || !body.action) {
        return json({ error: "name, trigger e action são obrigatórios" }, 400);
      }
      const automation = await createAutomation(env.PMIA_KV!, {
        name: body.name,
        trigger: body.trigger,
        action: body.action,
        webhookUrl: body.webhookUrl,
        repostAccountIds: body.repostAccountIds,
        is_active: body.is_active,
      });
      return json({ ok: true, automation });
    }

    if (request.method === "PATCH") {
      const body = (await request.json()) as { id?: string; is_active?: boolean };
      if (!body.id) return json({ error: "id é obrigatório" }, 400);
      if (typeof body.is_active !== "boolean") return json({ error: "is_active (boolean) é obrigatório" }, 400);
      const automations = await setAutomationActive(env.PMIA_KV!, body.id, body.is_active);
      return json({ ok: true, automations });
    }

    if (request.method === "DELETE") {
      const body = (await request.json()) as { id?: string };
      if (!body.id) return json({ error: "id é obrigatório" }, 400);
      await deleteAutomation(env.PMIA_KV!, body.id);
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }

  return json({ error: "Método não suportado" }, 405);
};
