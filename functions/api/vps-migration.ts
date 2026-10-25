// Endpoint de Migração para VPS (Zero Cloudflare) e Provisionamento 24/7 do Agente Hermes.
// Rota: /api/vps-migration   GET (exportar snapshot KV + scripts VPS) | POST (importar snapshot KV)

import { contasHabilitadas, identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { recordServerActivity } from "../../cf-shared/activityLog";
import {
  buildVpsDockerComposeYaml,
  buildVpsInstallScript,
  exportKvSnapshot,
  importKvSnapshot,
} from "../../cf-shared/vpsMigration";

interface Env extends AcessoEnv {
  MCP_ACCESS_TOKEN?: string;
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

  const multiContas = contasHabilitadas(env);
  const identidade = await identificar(request, env);
  if (multiContas && !identidade) {
    return json({ error: "Não autorizado — entre na sua conta." }, 401);
  }

  const meuKv = identidade ? kvDoPedido(env, identidade) : env.PMIA_KV;
  const url = new URL(request.url);
  const origin = url.origin;
  const hermesTokenParam = url.searchParams.get("hermesToken") || undefined;

  if (request.method === "GET") {
    const snapshot = await exportKvSnapshot(meuKv);
    const dockerComposeYaml = buildVpsDockerComposeYaml({
      domain: url.hostname,
      mcpAccessToken: env.MCP_ACCESS_TOKEN,
      hermesScopedToken: hermesTokenParam,
    });
    const installScriptSh = buildVpsInstallScript({
      appOrigin: origin,
      hermesToken: hermesTokenParam,
    });

    return json({
      ok: true,
      snapshot,
      dockerComposeYaml,
      installScriptSh,
    });
  }

  if (request.method === "POST") {
    if (!meuKv) {
      return json({ error: "Armazenamento (KV) não disponível neste servidor." }, 503);
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return json({ error: "Arquivo de backup JSON inválido." }, 400);
    }

    const rawEntries =
      body.entries && typeof body.entries === "object"
        ? (body.entries as Record<string, unknown>)
        : body.snapshot &&
            typeof body.snapshot === "object" &&
            (body.snapshot as Record<string, unknown>).entries
          ? ((body.snapshot as Record<string, unknown>).entries as Record<string, unknown>)
          : null;

    if (!rawEntries) {
      return json(
        { error: "O arquivo enviado não contém a estrutura 'entries' do backup do PostMulti IA." },
        400,
      );
    }

    const result = await importKvSnapshot(meuKv, rawEntries);

    await recordServerActivity(meuKv, {
      category: "account_connection",
      action: "vps_backup_restored",
      title: `Backup completo restaurado (${result.restoredKeys} chaves KV)`,
      detail: `Chaves restauradas: ${result.keys.slice(0, 8).join(", ")}`,
      status: "success",
      actor: "user",
      platform: "Servidor VPS",
    });

    return json({
      ok: true,
      restoredKeys: result.restoredKeys,
      keys: result.keys,
    });
  }

  return json({ error: "Método não suportado" }, 405);
};
