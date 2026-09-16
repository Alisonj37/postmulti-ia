// Olhar a foto do produto. Rota: /api/analisar-produto   POST { fotoUrl, detalhe? }
//
// É a única peça do Robô de Criativos que o aplicativo não tinha: ler uma
// IMAGEM com o modelo. Todo o resto — gerar prompt, gerar imagem com Nano
// Banana, guardar na Biblioteca — já existia.
//
// POR QUE NO SERVIDOR, E NÃO NO NAVEGADOR:
//
// A chave da OpenAI é do cliente e mora no KV. Mandá-la ao navegador para
// chamar a OpenAI de lá exporia em trânsito uma chave que hoje nunca sai do
// armazenamento — e é a mesma razão pela qual o teste de chave também roda
// aqui.
//
// A CHAMADA EM SI MORA NO cf-shared:
//
// Esta rota serve a TELA; a ferramenta MCP serve o assistente. As duas chamam
// `analisarProdutoComVisao`, porque escrever a análise duas vezes seria
// garantir que uma envelhecesse — e a que envelhecesse entregaria anúncio
// pior sem ninguém notar, já que as duas continuariam "funcionando".

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { chaveGuardada } from "../../cf-shared/chavesDaConta";
import { analisarProdutoComVisao, fotoAceitavel } from "../../cf-shared/criativos";

type Env = AcessoEnv;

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

  let corpo: { fotoUrl?: string; detalhe?: string };
  try {
    corpo = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const fotoUrl = String(corpo.fotoUrl || "").trim();
  if (!fotoAceitavel(fotoUrl)) return json({ error: "Envie a foto do produto por um endereço http(s)." }, 400);

  // A chave é a do cliente, do KV escopado dele. Sem ela não há o que fazer —
  // e dizer isso é melhor do que deixar a OpenAI devolver 401.
  const chave = (await chaveGuardada(kvDoPedido(env, identidade), "openai")).trim();
  if (!chave) {
    return json({ error: "Cadastre sua chave da OpenAI em Configurações para analisar o produto." }, 400);
  }

  try {
    // A chamada em si mora no cf-shared: a ferramenta MCP usa exatamente a
    // mesma, para o assistente e a tela não divergirem na análise.
    const analise = await analisarProdutoComVisao({ chaveOpenai: chave, fotoUrl, detalhe: corpo.detalhe });
    // O texto cru volta para a tela, e quem interpreta é `lerAnaliseDoProduto`
    // — que sabe aguentar ```json e resposta sem JSON nenhum.
    return json({ ok: true, analise });
  } catch (erro) {
    return json({ error: erro instanceof Error ? erro.message : "Não deu para analisar o produto." }, 502);
  }
};
