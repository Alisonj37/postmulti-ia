// O aviso de pagamento do Stripe. Rota: /api/pagamento/stripe   POST
//
// ==================== A ASSINATURA AQUI É OBRIGATÓRIA ====================
//
// No Mercado Pago dá para conferir o pagamento consultando a API dele, o que
// funciona como segunda trava. No Stripe o corpo do evento JÁ É a resposta —
// não há o que reconsultar de graça. Então, sem `STRIPE_WEBHOOK_SECRET`
// configurado, esta rota RECUSA tudo: uma rota pública que acredita no corpo
// sem conferir a assinatura é acesso liberado para quem descobrir o endereço.
//
// ================== POR QUE SÓ `invoice.paid` CREDITA ==================
//
// A primeira cobrança de uma assinatura dispara `checkout.session.completed` E
// `invoice.paid`. Creditar nos dois daria dois anos a quem pagou um — e como
// são identificadores diferentes, a trava de idempotência não pegaria.
//
// `invoice.paid` foi o escolhido porque é o único que também acontece na
// RENOVAÇÃO do ano que vem. Creditar por ele cobre a primeira cobrança e todas
// as seguintes com um caminho só.

import { type AcessoEnv, contasHabilitadas } from "../../../cf-shared/acesso";
import { assinaturaStripeConfere, lerReferenciaDaCompra } from "../../../cf-shared/pagamento";
import { creditarPagamento, referenciaDaFaturaStripe, type PagamentoEnv } from "../../../cf-shared/pagamentoApi";

type Env = AcessoEnv & PagamentoEnv;

function ok(motivo: string, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ recebido: true, motivo, ...extra }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function recusar(mensagem: string, status: number): Response {
  return new Response(JSON.stringify({ error: mensagem }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method !== "POST") return ok("metodo-ignorado");
  if (!contasHabilitadas(env)) return ok("contas-desligadas");

  const segredo = (env.STRIPE_WEBHOOK_SECRET || "").trim();
  if (!segredo) return recusar("Webhook do Stripe não configurado nesta instalação.", 503);

  // O corpo CRU, e não o objeto já convertido: o Stripe assina os bytes que
  // mandou. Reserializar o JSON muda espaços e ordem de chaves, e a assinatura
  // deixa de bater — é o erro que faz a integração passar no teste e falhar em
  // produção.
  const corpoCru = await request.text();
  const confere = await assinaturaStripeConfere(corpoCru, request.headers.get("stripe-signature") || "", segredo);
  if (!confere) return recusar("Assinatura inválida.", 401);

  let evento: { id?: string; type?: string; data?: { object?: Record<string, unknown> } };
  try {
    evento = JSON.parse(corpoCru);
  } catch {
    return recusar("JSON inválido.", 400);
  }

  if (evento.type !== "invoice.paid") return ok("evento-ignorado", { tipo: evento.type });

  const fatura = evento.data?.object;
  const referencia = referenciaDaFaturaStripe(fatura);
  const pedido = lerReferenciaDaCompra(referencia);
  if (!pedido) return ok("referencia-desconhecida", { referencia });

  // A fatura é a unidade de idempotência: uma por cobrança, tanto na primeira
  // quanto na renovação. O id do evento não serviria — o Stripe pode mandar o
  // mesmo pagamento em eventos diferentes.
  const faturaId = String(fatura?.id || evento.id || "");
  if (!faturaId) return ok("fatura-sem-id");

  const resultado = await creditarPagamento(env.PMIA_KV, "stripe", faturaId, pedido, env);
  return resultado.creditado
    ? ok("creditado", { contaId: pedido.contaId, dias: resultado.dias })
    : ok(resultado.motivo, { contaId: pedido.contaId });
};
