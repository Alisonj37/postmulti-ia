// "Comentário vira DM" rules CRUD — config stored in Cloudflare KV (shared,
// not tied to one browser). The actual matching/sending logic lives in
// cf-shared/commentAutomations.ts and runs from functions/api/instagram-webhook.ts
// (real-time) and functions/api/process-comment-queue.ts (delayed sends).
// Route: /api/comment-rules   GET | POST {rule} | PATCH {id, is_active} | DELETE {id}

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { type KVNamespace } from "../../cf-shared/kvStore";
import {
  loadCommentRules,
  createCommentRule,
  setCommentRuleActive,
  deleteCommentRule,
  type CommentMatchType,
} from "../../cf-shared/commentAutomations";

type Env = AcessoEnv;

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
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // As regras de comentário são do cliente.
  const kv = kvDoPedido(env, identidade);

  const kvConfigured = !!kv;

  if (request.method === "GET") {
    const rules = await loadCommentRules(kv);
    return json({ kvConfigured, rules });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as {
        name?: string;
        metaAccountId?: string;
        igUserId?: string;
        keywords?: string[];
        matchType?: CommentMatchType;
        delayMinutes?: number;
        dmMessage?: string;
        is_active?: boolean;
      };
      if (!body.name || !body.igUserId || !body.keywords || !body.dmMessage) {
        return json({ error: "name, igUserId, keywords e dmMessage são obrigatórios" }, 400);
      }
      const rule = await createCommentRule(kv!, {
        name: body.name,
        metaAccountId: body.metaAccountId || "",
        igUserId: body.igUserId,
        keywords: body.keywords,
        matchType: body.matchType,
        delayMinutes: body.delayMinutes,
        dmMessage: body.dmMessage,
        is_active: body.is_active,
      });
      return json({ ok: true, rule });
    }

    if (request.method === "PATCH") {
      const body = (await request.json()) as { id?: string; is_active?: boolean };
      if (!body.id) return json({ error: "id é obrigatório" }, 400);
      if (typeof body.is_active !== "boolean") return json({ error: "is_active (boolean) é obrigatório" }, 400);
      const rules = await setCommentRuleActive(kv!, body.id, body.is_active);
      return json({ ok: true, rules });
    }

    if (request.method === "DELETE") {
      const body = (await request.json()) as { id?: string };
      if (!body.id) return json({ error: "id é obrigatório" }, 400);
      await deleteCommentRule(kv!, body.id);
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }

  return json({ error: "Método não suportado" }, 405);
};
