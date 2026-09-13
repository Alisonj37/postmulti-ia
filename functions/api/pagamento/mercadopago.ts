// O aviso de pagamento do Mercado Pago. Rota: /api/pagamento/mercadopago   POST
//
// ===================== POR QUE ESTA ROTA É PÚBLICA =====================
//
// Quem chama é o Mercado Pago, que não tem sessão no aplicativo. A trava de
// plano já deixa passar requisição sem sessão (ver bloqueio.ts), então nada
// precisa ser afrouxado — mas isso significa que a porta está aberta, e a
// segurança inteira mora nas duas conferências abaixo.
//
// ======================== AS DUAS CONFERÊNCIAS ========================
//
// 1. A ASSINATURA (x-signature), quando o segredo está configurado. Prova que o
//    aviso veio do Mercado Pago e não de alguém que descobriu o endereço.
//
// 2. A CONSULTA À API, sempre. O aviso traz um ID e nada mais — o status vem de
//    perguntar ao Mercado Pago, com o nosso token. É esta consulta que torna
//    inútil um aviso inventado: um número qualquer devolve 404.
//
// A segunda existe mesmo quando a primeira roda porque nem toda instalação
// configura o segredo do webhook, e uma trava que depende de configuração
// opcional não é trava. As duas juntas: mesmo sem segredo, ninguém libera conta
// sem um pagamento aprovado de verdade.

import { type AcessoEnv, contasHabilitadas } from "../../../cf-shared/acesso";
import { assinaturaMercadoPagoConfere, lerReferenciaDaCompra } from "../../../cf-shared/pagamento";
import { consultarPagamentoMercadoPago, creditarPagamento, type PagamentoEnv } from "../../../cf-shared/pagamentoApi";

type Env = AcessoEnv & PagamentoEnv;

/**
 * Sempre 200, inclusive quando nada foi creditado.
 *
 * O Mercado Pago REPETE o aviso enquanto não recebe 2xx, e sobe o intervalo a
 * cada tentativa. Responder erro para um aviso que já foi processado — ou para
 * um pagamento recusado, que nunca vai virar aprovado — faria a fila dele ficar
 * tentando por dias uma coisa que não vai mudar.
 *
 * O motivo vai no corpo para aparecer no painel do Mercado Pago, que é onde o
 * dono vai olhar quando desconfiar.
 */
function ok(motivo: string, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ recebido: true, motivo, ...extra }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method !== "POST") return ok("metodo-ignorado");
  if (!contasHabilitadas(env)) return ok("contas-desligadas");

  const url = new URL(request.url);
  const corpo = (await request.json().catch(() => ({}))) as {
    type?: string;
    action?: string;
    data?: { id?: string | number };
  };

  // O id chega ora na query string, ora no corpo, dependendo de como a
  // notificação foi configurada. Aceitar os dois evita uma integração que
  // funciona no teste do painel e não em produção.
  const dataId = String(url.searchParams.get("data.id") || url.searchParams.get("id") || corpo.data?.id || "");
  if (!dataId) return ok("sem-id");

  // Só pagamento interessa. O Mercado Pago manda avisos de outros assuntos
  // (merchant_order, por exemplo) na mesma URL.
  const tipo = String(url.searchParams.get("type") || corpo.type || "");
  if (tipo && tipo !== "payment") return ok("tipo-ignorado", { tipo });

  const segredo = (env.MERCADOPAGO_WEBHOOK_SECRET || "").trim();
  if (segredo) {
    const confere = await assinaturaMercadoPagoConfere({
      dataId,
      requestId: request.headers.get("x-request-id") || "",
      cabecalho: request.headers.get("x-signature") || "",
      segredo,
    });
    // 401 e não 200: aqui NÃO é um aviso legítimo que não deu em nada — é um
    // aviso que não prova ser do Mercado Pago. O Mercado Pago de verdade nunca
    // vê este erro, e quem vê precisa ver.
    if (!confere) {
      return new Response(JSON.stringify({ error: "Assinatura inválida." }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  const pagamento = await consultarPagamentoMercadoPago(env, dataId);
  if (!pagamento) return ok("pagamento-nao-encontrado", { dataId });
  // "approved" é o único que libera. "pending" é o Pix esperando, "in_process"
  // é a análise do cartão — os dois ainda podem virar aprovado, e o Mercado
  // Pago manda um aviso novo quando virarem.
  if (pagamento.status !== "approved") return ok("nao-aprovado", { status: pagamento.status });

  const pedido = lerReferenciaDaCompra(pagamento.referencia);
  if (!pedido) return ok("referencia-desconhecida", { referencia: pagamento.referencia });

  const resultado = await creditarPagamento(env.PMIA_KV, "mercadopago", pagamento.id, pedido, env);
  return resultado.creditado
    ? ok("creditado", { contaId: pedido.contaId, dias: resultado.dias })
    : ok(resultado.motivo, { contaId: pedido.contaId });
};
