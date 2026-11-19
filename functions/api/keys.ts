// Server-side API-key store so the owner's keys sync across devices (instead of
// being trapped in one browser's localStorage). Backed by a Cloudflare KV
// namespace bound as PMIA_KV. Session-protected (owner only).
// Route: /api/keys   GET (all) | POST {name,value} | DELETE {name}

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}
type Env = AcessoEnv;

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

async function readAll(kv: KVNamespace | undefined): Promise<Record<string, string>> {
  if (!kv) return {};
  const blob = await kv.get(KV_KEY);
  if (!blob) return {};
  try {
    return JSON.parse(blob) as Record<string, string>;
  } catch {
    return {};
  }
}

// Estes valores são configuração pública/identificadores, não credenciais.
// Somente eles podem voltar ao navegador. Todo o restante permanece no KV.
const CLIENT_READABLE = new Set([
  "amazon_associate_tag", "ml_matt_word", "ml_matt_tool", "ml_auto_link",
  "amazon_scraped_images", "modelo_servidor", "rapidapi_host",
  "markupgo_template", "markupgo_template_cover", "markupgo_template_content",
  "markupgo_template_cta", "cloudinary_cloud", "cloudinary_preset",
  "byteplus_image_model", "byteplus_video_model", "gemini_active_slot",
  "linkedin_client_id", "teto_gasto_usd",
]);

const FORBIDDEN_KEY_NAMES = new Set(["__proto__", "constructor", "prototype"]);

function isSafeKeyName(name: string): boolean {
  return Boolean(name) && !FORBIDDEN_KEY_NAMES.has(name) && /^[a-zA-Z0-9_.-]{1,64}$/.test(name);
}

/**
 * Impede que marcadores de presença do navegador ("__configured_on_server__")
 * ou máscaras visuais ("••••••••abcd") sobrescrevam a chave real no KV por acidente.
 */
function isMaskedPlaceholder(value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  if (v === "__configured_on_server__") return true;
  if (v.includes("••••")) return true;
  return false;
}

function publicState(keys: Record<string, string>) {
  return {
    configured: Object.fromEntries(
      Object.entries(keys)
        .filter(([name]) => isSafeKeyName(name))
        .map(([name, value]) => [name, Boolean(value)]),
    ),
    values: Object.fromEntries(
      Object.entries(keys).filter(([name]) => isSafeKeyName(name) && CLIENT_READABLE.has(name)),
    ),
  };
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // AS CHAVES DE API SÃO DE QUEM AS CADASTROU. Este `kv` só enxerga o pedaço
  // da conta de quem pediu — é a linha que impede o cliente A de ler (e gastar)
  // a chave da OpenAI do cliente B.
  const kv = kvDoPedido(env, identidade);
  const kvConfigured = !!kv;

  if (request.method === "GET") {
    const keys = await readAll(kv);
    return json({ kvConfigured, ...publicState(keys) });
  }

  if (!kvConfigured) {
    return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);
  }

  try {
    if (request.method === "POST") {
      const body = await request.json();
      const map = await readAll(kv);
      if (body.keys && typeof body.keys === "object" && !Array.isArray(body.keys)) {
        const sanitized: Record<string, string> = Object.create(null);
        for (const [rawKey, rawVal] of Object.entries(body.keys as Record<string, unknown>)) {
          const k = String(rawKey || "").trim();
          if (!isSafeKeyName(k) || typeof rawVal !== "string") continue;
          if (isMaskedPlaceholder(rawVal)) {
            if (map[k]) sanitized[k] = map[k];
            continue;
          }
          sanitized[k] = rawVal;
        }
        await kv!.put(KV_KEY, JSON.stringify(sanitized));
        return json({ ok: true, kvConfigured, ...publicState(sanitized) });
      }
      const name = String(body.name || "").trim();
      const value = String(body.value || "");
      if (!isSafeKeyName(name)) return json({ error: "name inválido ou obrigatório" }, 400);
      if (isMaskedPlaceholder(value)) {
        return json({ error: "Valor mascarado ou marcador de presença não pode substituir a chave real" }, 400);
      }
      map[name] = value;
      await kv!.put(KV_KEY, JSON.stringify(map));
      return json({ ok: true, kvConfigured, ...publicState(map) });
    }

    if (request.method === "DELETE") {
      const body = await request.json();
      const name = String(body.name || "").trim();
      const map = await readAll(kv);
      if (isSafeKeyName(name)) delete map[name];
      await kv!.put(KV_KEY, JSON.stringify(map));
      return json({ ok: true, kvConfigured, ...publicState(map) });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }

  return json({ error: "Método não suportado" }, 405);
};
