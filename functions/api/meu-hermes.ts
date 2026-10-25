// Gerenciamento do Agente Hermes (Chaves de API Restritas + Webhooks Reativos em Tempo Real).
// Rota: /api/meu-hermes   GET | POST | DELETE
//
// Funciona tanto no modo multi-conta (isolando no KV do cliente) quanto no modo
// dono único (usando o KV principal da instância).

import { contasHabilitadas, identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { HERMES_CATEGORIES, type HermesToolCategory } from "../../cf-shared/hermesAgent";
import {
  HERMES_WEBHOOK_EVENT_OPTIONS,
  createHermesScopedKey,
  createHermesWebhook,
  deleteHermesWebhook,
  dispatchHermesWebhookEvent,
  listHermesScopedKeys,
  listHermesWebhookDeliveries,
  listHermesWebhooks,
  revokeHermesScopedKey,
  toggleHermesWebhook,
  type HermesScope,
  type HermesWebhookEventType,
} from "../../cf-shared/hermesWebhooks";
import { recordServerActivity } from "../../cf-shared/activityLog";

type Env = AcessoEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const multiContas = contasHabilitadas(env);
  const identidade = await identificar(request, env);
  if (multiContas && !identidade) {
    return json({ error: "Não autorizado — entre na sua conta." }, 401);
  }

  const contaId = identidade?.conta?.id || "owner";
  const meuKv = identidade ? kvDoPedido(env, identidade) : env.PMIA_KV;
  const origin = new URL(request.url).origin;

  if (request.method === "GET") {
    const [keys, webhooks, deliveries] = await Promise.all([
      listHermesScopedKeys(meuKv),
      listHermesWebhooks(meuKv),
      listHermesWebhookDeliveries(meuKv),
    ]);

    return json({
      ok: true,
      contaId,
      endpoints: {
        hermesGateway: `${origin}/hermes-agent`,
        hermesTools: `${origin}/hermes-agent/tools`,
        hermesCall: `${origin}/hermes-agent/call`,
        mcpServer: `${origin}/mcp-server`,
      },
      keys,
      webhooks,
      deliveries,
      eventOptions: HERMES_WEBHOOK_EVENT_OPTIONS,
      categories: HERMES_CATEGORIES,
    });
  }

  if (request.method === "POST") {
    if (!env.PMIA_KV || !meuKv) {
      return json({ error: "Armazenamento (KV) não configurado no servidor." }, 503);
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return json({ error: "Corpo JSON inválido." }, 400);
    }

    const action = String(body.action || "create_key").trim();

    if (action === "create_key") {
      const label = String(body.label || body.name || "Agente Hermes").trim();
      const rawScopes = Array.isArray(body.scopes)
        ? (body.scopes as HermesScope[])
        : (["hermes:read", "hermes:write"] as HermesScope[]);
      const rawCategories = Array.isArray(body.allowedCategories)
        ? (body.allowedCategories.map(String) as HermesToolCategory[])
        : undefined;

      const created = await createHermesScopedKey(env.PMIA_KV, meuKv, {
        contaId,
        name: label,
        scopes: rawScopes,
        allowedCategories: rawCategories,
      });

      if (!created) {
        return json({ error: "Não foi possível gerar a chave restrita do Agente Hermes." }, 500);
      }

      await recordServerActivity(meuKv, {
        category: "account_connection",
        action: "hermes_key_created",
        title: `Chave de API do Agente Hermes criada: ${created.record.name}`,
        detail: `Prefixo ${created.record.prefixo} · Escopos: ${created.record.scopes.join(", ")}`,
        status: "success",
        actor: "user",
        platform: "Agente Hermes",
      });

      return json({
        ok: true,
        token: created.token,
        key: created.record,
        aviso: "Guarde agora: esta chave restrita do Agente Hermes só é exibida uma única vez.",
      });
    }

    if (action === "revoke_key") {
      const keyId = String(body.keyId || "").trim();
      if (!keyId) return json({ error: "Informe o keyId da chave a revogar." }, 400);
      const revoked = await revokeHermesScopedKey(env.PMIA_KV, meuKv, keyId);

      if (revoked) {
        await recordServerActivity(meuKv, {
          category: "account_connection",
          action: "hermes_key_revoked",
          title: "Chave de API do Agente Hermes revogada",
          detail: `ID da chave revogada: ${keyId}`,
          status: "warning",
          actor: "user",
          platform: "Agente Hermes",
        });
      }

      return json({ ok: true, revoked });
    }

    if (action === "create_webhook") {
      try {
        const { webhook, rawSecret } = await createHermesWebhook(meuKv, {
          name: String(body.name || "Webhook Agente Hermes"),
          url: String(body.url || ""),
          secret: body.secret ? String(body.secret) : undefined,
          events: Array.isArray(body.events)
            ? (body.events as HermesWebhookEventType[])
            : ["post.created", "post.scheduled", "post.failed"],
        });

        await recordServerActivity(meuKv, {
          category: "automation_trigger",
          action: "hermes_webhook_created",
          title: `Webhook de eventos do Agente Hermes registrado: ${webhook.name}`,
          detail: `Destino: ${webhook.url} · Eventos: ${webhook.events.join(", ")}`,
          status: "success",
          actor: "user",
          platform: "Agente Hermes",
        });

        return json({ ok: true, webhook, rawSecret });
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : "Erro ao criar webhook." }, 400);
      }
    }

    if (action === "toggle_webhook") {
      const webhookId = String(body.webhookId || "").trim();
      const active = Boolean(body.active);
      if (!webhookId) return json({ error: "Informe o webhookId." }, 400);
      const webhooks = await toggleHermesWebhook(meuKv, webhookId, active);
      return json({ ok: true, webhooks });
    }

    if (action === "delete_webhook") {
      const webhookId = String(body.webhookId || "").trim();
      if (!webhookId) return json({ error: "Informe o webhookId." }, 400);
      const deleted = await deleteHermesWebhook(meuKv, webhookId);
      return json({ ok: true, deleted });
    }

    if (action === "test_webhook") {
      const webhookId = body.webhookId ? String(body.webhookId).trim() : undefined;
      const deliveries = await dispatchHermesWebhookEvent(
        meuKv,
        "webhook.test",
        {
          title: "Teste de Webhook em Tempo Real (Agente Hermes)",
          detail: "Disparo manual para validar conectividade e assinatura HMAC-SHA256 com o Agente Hermes.",
          status: "success",
          actor: "hermes",
          platform: "Agente Hermes",
          action: "hermes_webhook_ping",
          category: "automation_trigger",
        },
        webhookId,
      );

      const deliveriesLog = await listHermesWebhookDeliveries(meuKv);
      const webhooks = await listHermesWebhooks(meuKv);
      return json({
        ok: true,
        dispatched: deliveries.length,
        deliveries: deliveriesLog,
        webhooks,
      });
    }

    return json({ error: `Ação desconhecida: ${action}` }, 400);
  }

  if (request.method === "DELETE") {
    if (!env.PMIA_KV || !meuKv) {
      return json({ error: "Armazenamento (KV) não configurado." }, 503);
    }
    const url = new URL(request.url);
    const keyId = url.searchParams.get("keyId");
    const webhookId = url.searchParams.get("webhookId");

    if (keyId) {
      const revoked = await revokeHermesScopedKey(env.PMIA_KV, meuKv, keyId);
      return json({ ok: true, revoked });
    }
    if (webhookId) {
      const deleted = await deleteHermesWebhook(meuKv, webhookId);
      return json({ ok: true, deleted });
    }
    return json({ error: "Informe keyId ou webhookId na query string." }, 400);
  }

  return json({ error: "Método não suportado" }, 405);
};
