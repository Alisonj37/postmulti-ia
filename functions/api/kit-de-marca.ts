// O kit de marca do perfil ativo. Rota: /api/kit-de-marca   GET | POST
//
// POR QUE POR PERFIL, E NÃO POR CONTA:
//
// Perfil já é "um cliente ou marca" neste aplicativo. Uma agência com cinco
// clientes precisa de cinco kits, e trocar de perfil tem de trocar a identidade
// das peças junto — senão o carrossel do cliente A sai com a cor do cliente B,
// que é o erro mais caro de quem trabalha com agência.
//
// O perfil ativo é lido do SERVIDOR, e não recebido da tela: aceitar o id do
// perfil vindo do navegador deixaria uma requisição forjada escrever no kit de
// outro perfil da mesma conta.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { getActiveProfile } from "../../cf-shared/profiles";
import { limparKit, type KitDeMarca } from "../../cf-shared/kitDeMarca";
import { readRecord, type KVNamespace } from "../../cf-shared/kvStore";

type Env = AcessoEnv;

/** Um registro só, perfil → kit. */
const CHAVE = "kits_de_marca";

const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  Vary: "Origin",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function lerTodos(kv: KVNamespace | undefined): Promise<Record<string, KitDeMarca>> {
  return (await readRecord<Record<string, KitDeMarca>>(kv, CHAVE)) || {};
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // O kit é dado de cliente: KV escopado, como todo o resto.
  const kv = kvDoPedido(env, identidade);
  const perfil = await getActiveProfile(kv);

  if (request.method === "GET") {
    const todos = await lerTodos(kv);
    return json({ perfil, kit: todos[perfil] || {} });
  }

  if (request.method !== "POST") return json({ error: "Use GET ou POST" }, 405);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare." }, 503);

  let corpo: Partial<KitDeMarca>;
  try {
    corpo = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  // `limparKit` é a fronteira: cor inválida, logo com esquema perigoso e texto
  // gigante param aqui, e não na hora de montar a peça.
  const kit = limparKit(corpo);
  const todos = await lerTodos(kv);
  await kv.put(CHAVE, JSON.stringify({ ...todos, [perfil]: kit }));
  return json({ ok: true, perfil, kit });
};
