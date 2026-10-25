// Endpoint para consulta, gravação e limpeza do Registro de Atividades (Activity Log)
// no escopo da conta autenticada.
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import {
  ACTIVITY_LOG_KV_KEY,
  MAX_ACTIVITY_EVENTS,
  createActivityEntry,
  readServerActivityLog,
  recordServerActivity,
  summarizeActivityLog,
  type ActivityCategory,
  type ActivityActor,
  type ActivityStatus,
} from "../../cf-shared/activityLog";
import { writeList } from "../../cf-shared/kvStore";

type Env = AcessoEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  Vary: "Origin",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  const kv = kvDoPedido(env, identidade);
  const kvConfigured = Boolean(kv);

  try {
    if (request.method === "GET") {
      const entries = await readServerActivityLog(kv);
      return json({
        kvConfigured,
        entries,
        summary: summarizeActivityLog(entries),
      });
    }

    if (request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const op = String(body.op || "record");

      if (op === "clear") {
        if (kv) await writeList(kv, ACTIVITY_LOG_KV_KEY, []);
        return json({
          ok: true,
          entries: [],
          summary: summarizeActivityLog([]),
        });
      }

      if (op === "sync_batch" && Array.isArray(body.entries)) {
        const incoming = (body.entries as Record<string, unknown>[])
          .slice(0, 50)
          .map((raw) =>
            createActivityEntry({
              id: typeof raw.id === "string" ? raw.id : undefined,
              timestamp: typeof raw.timestamp === "string" ? raw.timestamp : undefined,
              category: (raw.category as ActivityCategory) || "post_creation",
              action: String(raw.action || "event"),
              title: String(raw.title || "Ação registrada"),
              detail: typeof raw.detail === "string" ? raw.detail : "",
              status: (raw.status as ActivityStatus) || "success",
              actor: (raw.actor as ActivityActor) || "user",
              platform: typeof raw.platform === "string" ? raw.platform : undefined,
            }),
          );
        const existing = await readServerActivityLog(kv);
        const byId = new Map(existing.map((e) => [e.id, e]));
        for (const item of incoming) {
          byId.set(item.id, item);
        }
        const merged = Array.from(byId.values())
          .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
          .slice(0, MAX_ACTIVITY_EVENTS);
        if (kv) await writeList(kv, ACTIVITY_LOG_KV_KEY, merged);
        return json({
          ok: true,
          entries: merged,
          summary: summarizeActivityLog(merged),
        });
      }

      const source = (
        body.entry && typeof body.entry === "object" ? body.entry : body
      ) as Record<string, unknown>;

      const entry = await recordServerActivity(kv, {
        id: typeof source.id === "string" ? source.id : undefined,
        timestamp: typeof source.timestamp === "string" ? source.timestamp : undefined,
        category: (source.category as ActivityCategory) || "post_creation",
        action: String(source.action || "event"),
        title: String(source.title || "Ação registrada"),
        detail: typeof source.detail === "string" ? source.detail : "",
        status: (source.status as ActivityStatus) || "success",
        actor: (source.actor as ActivityActor) || "user",
        platform: typeof source.platform === "string" ? source.platform : undefined,
      });

      const entries = await readServerActivityLog(kv);
      return json({
        ok: true,
        entry,
        entries,
        summary: summarizeActivityLog(entries),
      });
    }

    if (request.method === "DELETE") {
      if (kv) await writeList(kv, ACTIVITY_LOG_KV_KEY, []);
      return json({
        ok: true,
        entries: [],
        summary: summarizeActivityLog([]),
      });
    }

    return json({ error: "Método não suportado" }, 405);
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message : "Erro ao processar registro de atividades" },
      500,
    );
  }
};
