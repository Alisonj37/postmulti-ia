// Read-only publish history for the Meta Business Direto feature — the Zernio
// path has list_posts, but direct Graph API publishes had no record anywhere
// in the app. Written by meta-publish.ts, read here. Session-protected.
// Route: /api/meta-history

import { requireSession } from "../../cf-shared/session";
import { readHistory, pruneHistory, type KVNamespace } from "../../cf-shared/historyStore";

interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

export const HISTORY_KEY = "meta_post_history";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  if (request.method === "DELETE") {
    // Apagar aqui limpa só o REGISTRO no aplicativo. Uma tentativa que falhou
    // não publicou nada, então não há o que remover na rede — e o registro de
    // uma publicação parcial é mantido de propósito por pruneHistory.
    const body = (await request.json().catch(() => ({}))) as { ids?: unknown; onlyFailed?: unknown };
    const ids = Array.isArray(body.ids) ? body.ids.filter((i): i is string => typeof i === "string") : [];
    const onlyFailed = body.onlyFailed === true;
    if (ids.length === 0 && !onlyFailed) return json({ error: "Informe 'ids' ou 'onlyFailed'." }, 400);
    const { items, removed } = await pruneHistory(env.PMIA_KV, HISTORY_KEY, { ids, onlyFailed });
    return json({ history: items, removed });
  }

  const history = await readHistory(env.PMIA_KV, HISTORY_KEY);
  return json({ history });
};
