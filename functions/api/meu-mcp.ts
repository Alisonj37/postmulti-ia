// O token de MCP do cliente. Rota: /api/meu-mcp   GET | POST (gerar) | DELETE (revogar)
//
// O token aparece UMA vez, na resposta do POST. Depois disso nem o servidor
// consegue mostrá-lo: o que fica guardado é a impressão dele. Quem perder o
// token gera outro — o antigo morre no mesmo ato, porque dois tokens vivos para
// a mesma conta seriam um deles esquecido em algum lugar, valendo para sempre.

import { contasHabilitadas, identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { criarTokenDaConta, lerMeuToken, revogarTokenDaConta } from "../../cf-shared/mcpDaConta";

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
    // A sessão do dono por APP_PASSWORD não pertence a conta nenhuma, e o
    // token dele é o MCP_ACCESS_TOKEN, que vive no Cloudflare.
    return json({ error: "Esta sessão não tem conta. Entre com o e-mail da sua conta." }, 400);
  }

  const meuKv = kvDoPedido(env, identidade);
  const url = `${new URL(request.url).origin}/mcp-server`;

  if (request.method === "GET") {
    const atual = await lerMeuToken(meuKv);
    return json({
      contas: true,
      url,
      // Nunca o token: só o suficiente para a pessoa reconhecer qual é.
      token: atual ? { prefixo: atual.prefixo, criadoEm: atual.criadoEm } : null,
    });
  }

  if (request.method === "POST") {
    const criado = await criarTokenDaConta(env.PMIA_KV, meuKv, identidade.conta.id);
    if (!criado) return json({ error: "Armazenamento (KV) não configurado no Cloudflare." }, 503);
    return json({
      ok: true,
      url,
      token: criado.token,
      aviso: "Guarde agora: este token não aparece de novo. Se perder, gere outro.",
    });
  }

  if (request.method === "DELETE") {
    const havia = await revogarTokenDaConta(env.PMIA_KV, meuKv);
    return json({ ok: true, revogado: havia });
  }

  return json({ error: "Método não suportado" }, 405);
};
