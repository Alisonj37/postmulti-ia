// Começar a compra. Rota: /api/pagamento/criar   GET (o que dá para usar) | POST (ir pagar)
//
// ================= ESTA ROTA PRECISA FUNCIONAR BLOQUEADA =================
//
// Quem chega aqui é, quase sempre, exatamente quem o aplicativo está
// bloqueando: a conta venceu, ou nunca foi liberada. Se a trava de plano
// pegasse esta rota, o cliente veria "seu plano venceu, renove" e o botão de
// renovar responderia 403 — o cliente não teria como pagar, e o dono perderia a
// venda sem nunca saber.
//
// Por isso ela está em ROTAS_SEMPRE_ABERTAS. Sessão continua sendo obrigatória:
// ninguém compra em nome de outro.

import { contasHabilitadas, identificar, type AcessoEnv } from "../../../cf-shared/acesso";
import { ehCiclo, planoPago, referenciaDaCompra, type Ciclo } from "../../../cf-shared/pagamento";
import {
  criarCheckoutMercadoPago,
  criarCheckoutStripe,
  precoStripeDe,
  provedoresDisponiveis,
  type PagamentoEnv,
  type Provedor,
} from "../../../cf-shared/pagamentoApi";

type Env = AcessoEnv & PagamentoEnv;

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
  if (!contasHabilitadas(env)) return json({ error: "Esta instalação não usa contas." }, 404);

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — entre na sua conta." }, 401);

  const disponiveis = provedoresDisponiveis(env);

  if (request.method === "GET") {
    // A tela pergunta antes de desenhar os botões: oferecer "Pagar com Pix"
    // numa instalação sem Mercado Pago manda o cliente para um erro, e ele não
    // volta.
    return json({ provedores: disponiveis });
  }

  if (request.method !== "POST") return json({ error: "Use GET ou POST" }, 405);

  // O dono não tem plano — ver o comentário em acesso.ts. Deixá-lo comprar
  // criaria um pagamento sem conta para creditar.
  if (!identidade.conta) {
    return json({ error: "A sessão do dono não assina plano." }, 400);
  }

  let corpo: { plano?: string; ciclo?: string; provedor?: string };
  try {
    corpo = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const plano = planoPago(String(corpo.plano || ""));
  if (!plano) return json({ error: "Plano inválido." }, 400);

  const ciclo = String(corpo.ciclo || "");
  if (!ehCiclo(ciclo)) return json({ error: "Ciclo inválido. Use 'mensal' ou 'anual'." }, 400);

  const provedor = String(corpo.provedor || "") as Provedor;
  if (!disponiveis.includes(provedor)) {
    return json({ error: "Esta forma de pagamento não está disponível nesta instalação." }, 400);
  }

  const pedido = { contaId: identidade.conta.id, plano: plano.id, ciclo: ciclo as Ciclo };
  const referencia = referenciaDaCompra(pedido);
  // A origem sai da requisição, e não de uma variável: o mesmo código roda em
  // pré-visualização e em produção, com endereços diferentes, e um endereço
  // fixo mandaria o cliente de volta para o site errado depois de pagar.
  const origem = new URL(request.url).origin;

  try {
    const checkout =
      provedor === "stripe"
        ? await criarCheckoutStripe(env, { pedido, referencia, email: identidade.conta.email, origem })
        : await criarCheckoutMercadoPago(env, { pedido, referencia, email: identidade.conta.email, origem });
    return json({ ok: true, ...checkout });
  } catch (erro) {
    // A mensagem do provedor vale para a tela: "falta cadastrar o preço" é algo
    // que o dono resolve, e esconder isso atrás de um "erro interno" faria a
    // instalação parecer quebrada sem dizer o quê.
    return json({ error: erro instanceof Error ? erro.message : "Não deu para iniciar o pagamento." }, 502);
  }
};

/** Exportado para o teste conferir que o preço do Stripe está cadastrado. */
export { precoStripeDe };
