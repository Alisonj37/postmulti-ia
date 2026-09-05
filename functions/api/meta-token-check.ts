// Diagnóstico dos tokens Meta guardados: o que cada um consegue fazer.
// Rota: /api/meta-token-check            → verifica todas as contas
//       /api/meta-token-check?id=<conta> → verifica uma
//
// Os tokens nunca saem do servidor: o navegador recebe só o resultado das
// sondagens, nunca o token em si.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, type KVNamespace } from "../../cf-shared/kvStore";
import { checkMetaAccount, missingPermissions, summarize } from "../../cf-shared/metaTokenCheck";

type Env = AcessoEnv;

interface StoredMetaAccount {
  id: string;
  label: string;
  pageId?: string;
  pageAccessToken: string;
  igAccessToken?: string;
  igUserId?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // A checagem é dos tokens do cliente.
  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ checks: [], reason: "KV não configurado" });

  const wanted = new URL(request.url).searchParams.get("id");
  const all = await readList<StoredMetaAccount>(kv, "meta_accounts");
  const accounts = wanted ? all.filter((a) => a.id === wanted) : all;
  if (accounts.length === 0) return json({ checks: [], reason: "Nenhuma conta Meta cadastrada" });

  // Em série, não em paralelo: são várias chamadas por conta, e disparar tudo
  // de uma vez com muitas contas leva o Graph a limitar por excesso de
  // requisições — o que faria o diagnóstico acusar uma falha que não existe.
  const checks = [];
  for (const account of accounts) {
    const check = await checkMetaAccount(account);
    checks.push({
      ...check,
      summary: summarize(check),
      missing: missingPermissions(check),
    });
  }

  return json({ checks });
};
