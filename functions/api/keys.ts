// Server-side API-key store so the owner's keys sync across devices (instead of
// being trapped in one browser's localStorage). Backed by a Cloudflare KV
// namespace bound as PMIA_KV. Session-protected (owner only).
// Route: /api/keys   GET (all) | POST {name,value} | DELETE {name}

import { requireSession } from "../../cf-shared/session";

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

const KV_KEY = "api_keys";

// SEM "Access-Control-Allow-Origin: *" AQUI.
//
// Esta rota devolve as chaves de API. A sessão já a protege, mas um curinga de
// CORS convida qualquer página da internet a tentar — e transforma qualquer
// vazamento futuro de token em leitura direta pelo navegador da vítima. A tela
// do PostMulti roda no MESMO domínio da função, então não precisa de curinga
// nenhum para funcionar.
const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  Vary: "Origin",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

async function readAll(env: Env): Promise<Record<string, string>> {
  if (!env.PMIA_KV) return {};
  const blob = await env.PMIA_KV.get(KV_KEY);
  if (!blob) return {};
  try {
    return JSON.parse(blob) as Record<string, string>;
  } catch {
    return {};
  }
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const kvConfigured = !!env.PMIA_KV;

  if (request.method === "GET") {
    const keys = await readAll(env);
    return json({ kvConfigured, keys });
  }

  if (!kvConfigured) {
    return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);
  }

  try {
    if (request.method === "POST") {
      const body = await request.json();
      const map = await readAll(env);
      if (body.keys && typeof body.keys === "object") {
        // Full replace
        await env.PMIA_KV!.put(KV_KEY, JSON.stringify(body.keys));
        return json({ ok: true, kvConfigured, keys: body.keys });
      }
      const name = String(body.name || "").trim();
      const value = String(body.value || "");
      if (!name) return json({ error: "name é obrigatório" }, 400);
      map[name] = value;
      await env.PMIA_KV!.put(KV_KEY, JSON.stringify(map));
      return json({ ok: true, kvConfigured, keys: map });
    }

    if (request.method === "DELETE") {
      const body = await request.json();
      const name = String(body.name || "").trim();
      const map = await readAll(env);
      if (name) delete map[name];
      await env.PMIA_KV!.put(KV_KEY, JSON.stringify(map));
      return json({ ok: true, kvConfigured, keys: map });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }

  return json({ error: "Método não suportado" }, 405);
};
