import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import {
  CONTENT_BATCHES_KEY,
  MAX_BATCH_ATTEMPTS,
  MAX_BATCH_ITEMS,
  MAX_BATCH_SOURCE_CHARS,
  batchStatusFromItems,
  validateContentBatch,
  type ContentBatch,
  type ContentBatchItem,
} from "../../cf-shared/contentBatch";

type Env = AcessoEnv;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};
const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

function createBatch(body: Record<string, unknown>): ContentBatch {
  const now = new Date().toISOString();
  const rawTopics = Array.isArray(body.topics) ? body.topics.map(String) : [];
  const items: ContentBatchItem[] = rawTopics
    .map((topic) => topic.trim())
    .filter(Boolean)
    .slice(0, MAX_BATCH_ITEMS)
    .map((topic) => ({
      id: crypto.randomUUID(),
      topic,
      keyword: body.keyword ? String(body.keyword).trim() || undefined : undefined,
      status: "queued",
      attempts: 0,
      lastError: null,
      postUrl: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
    }));

  return {
    id: crypto.randomUUID(),
    siteId: String(body.siteId || "").trim(),
    siteLabel: body.siteLabel ? String(body.siteLabel).trim() : undefined,
    kind: body.kind as ContentBatch["kind"],
    publishMode: body.publishMode as ContentBatch["publishMode"],
    categories: Array.isArray(body.categories) ? body.categories.map(String).map((item) => item.trim()).filter(Boolean).slice(0, 20) : [],
    audience: body.audience ? String(body.audience).trim() : undefined,
    sourceMaterial: body.sourceMaterial ? String(body.sourceMaterial).slice(0, MAX_BATCH_SOURCE_CHARS) : undefined,
    items,
    status: "queued",
    maxAttempts: MAX_BATCH_ATTEMPTS,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    finishedAt: null,
    lastError: null,
  };
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const batches = await readList<ContentBatch>(kv, CONTENT_BATCHES_KEY);
  if (request.method === "GET") return json({ batches: batches.slice(-50).reverse() });

  try {
    const body = await request.json() as Record<string, unknown>;
    if (request.method === "POST") {
      const batch = createBatch(body);
      const issue = validateContentBatch(batch);
      if (issue) return json({ error: issue }, 400);
      await writeList(kv, CONTENT_BATCHES_KEY, [...batches, batch].slice(-50));
      return json({ batch }, 201);
    }

    if (request.method === "PATCH") {
      const id = String(body.id || "");
      const index = batches.findIndex((item) => item.id === id);
      if (index < 0) return json({ error: "Lote não encontrado." }, 404);
      const current = batches[index];
      const action = String(body.action || "");
      if (action === "cancel") {
        const cancelled: ContentBatch = {
          ...current,
          status: "cancelled",
          updatedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          items: current.items.map((item) => item.status === "queued" ? { ...item, status: "cancelled", finishedAt: new Date().toISOString() } : item),
        };
        batches[index] = cancelled;
        await writeList(kv, CONTENT_BATCHES_KEY, batches);
        return json({ batch: cancelled });
      }
      if (action === "retry") {
        const retry: ContentBatch = {
          ...current,
          status: "queued",
          updatedAt: new Date().toISOString(),
          finishedAt: null,
          lastError: null,
          items: current.items.map((item) => item.status === "failed" && item.attempts < current.maxAttempts
            ? { ...item, status: "queued", lastError: null, finishedAt: null }
            : item),
        };
        retry.status = batchStatusFromItems(retry.items);
        batches[index] = retry;
        await writeList(kv, CONTENT_BATCHES_KEY, batches);
        return json({ batch: retry });
      }
      return json({ error: "Ação inválida. Use cancel ou retry." }, 400);
    }
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 500);
  }
  return json({ error: "Método não suportado" }, 405);
};
