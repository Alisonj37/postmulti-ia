import { contasHabilitadas, identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { criarApiKey, lerMinhaApiKey, revogarApiKey } from "../../cf-shared/pmiaApiKey";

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
  if (!contasHabilitadas(env)) return json({ contas: false });

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — entre na sua conta." }, 401);
  if (!identidade.conta) {
    return json({ error: "Esta sessão não pertence a uma conta de cliente." }, 400);
  }
  if (!identidade.veredito.liberado) {
    return json({ error: identidade.veredito.texto, motivo: identidade.veredito.motivo }, 403);
  }

  const meuKv = kvDoPedido(env, identidade);

  if (request.method === "GET") {
    const atual = await lerMinhaApiKey(meuKv);
    return json({
      enabled: true,
      key: atual
        ? { prefixo: atual.prefixo, criadoEm: atual.criadoEm, scopes: atual.scopes }
        : null,
    });
  }

  if (request.method === "POST") {
    const criada = await criarApiKey(env.PMIA_KV, meuKv, identidade.conta.id, ["account:read"]);
    if (!criada) return json({ error: "Armazenamento (KV) não configurado no Cloudflare." }, 503);
    return json({
      ok: true,
      apiKey: criada.token,
      scopes: criada.registro.scopes,
      aviso: "Guarde agora. Esta chave não será exibida novamente. Gerar outra revoga a anterior.",
    });
  }

  if (request.method === "DELETE") {
    const havia = await revogarApiKey(env.PMIA_KV, meuKv);
    return json({ ok: true, revogada: havia });
  }

  return json({ error: "Método não suportado" }, 405);
};
