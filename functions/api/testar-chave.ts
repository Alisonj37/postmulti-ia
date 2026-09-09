// "Essa chave funciona?" Rota: /api/testar-chave   POST { nome }
//
// O corpo traz só o NOME do campo, nunca o valor. A chave é lida do KV já
// escopado da conta — ver testarChave.ts. Mandar a chave de volta ao servidor
// para testá-la exporia em trânsito algo que hoje nunca sai do armazenamento,
// e o navegador só enxerga a versão mascarada de qualquer forma.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { podeTestar, testarChaveGuardada } from "../../cf-shared/testarChave";

type Env = AcessoEnv;

// Sem curinga de CORS, pela mesma razão de /api/keys: esta rota fala sobre as
// chaves de quem está logado, e a tela roda no mesmo domínio.
const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  Vary: "Origin",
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
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  let corpo: { nome?: string };
  try {
    corpo = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const nome = String(corpo.nome || "").trim();
  if (!nome) return json({ error: "Informe qual campo testar." }, 400);
  // A lista de testáveis é fechada, e é conferida AQUI também: sem isto, um
  // nome qualquer no corpo faria a rota buscar uma chave que não existe e
  // devolver um resultado sem sentido.
  if (!podeTestar(nome)) return json({ testavel: false, ok: false, motivo: "nao-testavel" });

  // O KV escopado: uma conta nunca testa a chave de outra.
  const resultado = await testarChaveGuardada(kvDoPedido(env, identidade), nome);
  return json(resultado);
};
