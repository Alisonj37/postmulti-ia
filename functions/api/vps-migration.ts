// Endpoint de Migração para VPS (Zero Cloudflare) e Provisionamento 24/7 do Agente Hermes.
// Rota: /api/vps-migration   GET (exportar snapshot KV + scripts VPS) | POST (importar snapshot KV)

import { identificar, type AcessoEnv } from "../../cf-shared/acesso";
import {
  buildVpsDockerComposeYaml,
  buildVpsInstallScript,
  exportKvSnapshot,
} from "../../cf-shared/vpsMigration";

interface Env extends AcessoEnv {
  MCP_ACCESS_TOKEN?: string;
  PMIA_MEDIA?: {
    list(o: { cursor?: string; limit?: number }): Promise<unknown>;
    get(key: string): Promise<{ body: ReadableStream; size: number; httpMetadata?: { contentType?: string } } | null>;
  };
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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

  const identidade = await identificar(request, env);
  if (!identidade) {
    return json({ error: "Não autorizado — entre na sua conta." }, 401);
  }

  if (!identidade.dono) return json({ error: "Migração exclusiva do proprietário." }, 403);
  const meuKv = env.PMIA_KV;
  const url = new URL(request.url);
  const origin = url.origin;

  if (request.method === "GET") {
    const part = url.searchParams.get("part");
    if (part === "media-list") {
      if (!env.PMIA_MEDIA) return json({ error: "Armazenamento de mídia indisponível" }, 503);
      return json(await env.PMIA_MEDIA.list({ cursor: url.searchParams.get("cursor") || undefined, limit: 1000 }));
    }
    if (part === "media") {
      const object = await env.PMIA_MEDIA?.get(url.searchParams.get("key") || "");
      if (!object) return json({ error: "Arquivo não encontrado" }, 404);
      return new Response(object.body, { headers: { "content-type": object.httpMetadata?.contentType || "application/octet-stream", "content-length": String(object.size), "cache-control": "no-store" } });
    }
    const snapshot = await exportKvSnapshot(meuKv);
    const dockerComposeYaml = buildVpsDockerComposeYaml({
      domain: url.hostname,


    });
    const installScriptSh = buildVpsInstallScript({
      appOrigin: origin,

    });

    return json({
      ok: true,
      readOnly: env.PMIA_READ_ONLY === "true",
      snapshot,
      dockerComposeYaml,
      installScriptSh,
    });
  }

  if (request.method === "POST") {
    return json({ error: "Restaure offline com scripts/vps-import.mjs em uma pasta vazia." }, 409);
  }

  return json({ error: "Método não suportado" }, 405);
};

