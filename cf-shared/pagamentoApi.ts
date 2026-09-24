// A conversa com o Stripe e com o Mercado Pago, e o crédito dos dias.
//
// Separado de `pagamento.ts` porque aquele arquivo é lógica pura — roda no
// teste sem rede e sem KV. Este aqui é o que sai para fora e o que escreve na
// conta, e é onde ficam as decisões que dependem do formato de cada provedor.
//
// ===================== O QUE CADA PROVEDOR RESOLVE =====================
//
//   Stripe        `mode: subscription` numa recorrência ANUAL: o cartão é
//                 cobrado de novo sozinho a cada ano. Cada fatura paga vira um
//                 ciclo de dias aqui dentro.
//   Mercado Pago  Checkout Pro avulso: Pix, boleto e cartão. Vira um ciclo de
//                 dias e o cliente volta a pagar no ano seguinte.
//
// A diferença é deliberada e está explicada em `pagamento.ts`: a assinatura do
// Mercado Pago só aceita cartão, e Pix é o motivo de ele estar aqui.

import { lerConta, liberarConta, type Conta } from "./contas";
import { enviarEmail, type EmailEnv, type ResultadoDoEnvio } from "./email";
import { emailDeCompraConfirmada } from "./emailsDoCliente";
import { aoConfirmarPagamento } from "./whatsappAutomacao";
import { type WhatsappApiEnv } from "./whatsappApi";
import {
  CAMINHO_DOS_PLANOS,
  diasDoCiclo,
  marcarPagamentoCreditado,
  pagamentoJaCreditado,
  planoPago,
  type PedidoDeCompra,
} from "./pagamento";
import { type KVNamespace } from "./kvStore";

interface KVDePagamento extends KVNamespace {
  list?(options: { prefix: string }): Promise<{ keys: { name: string }[] }>;
  delete?(key: string): Promise<void>;
}

// O e-mail entra aqui porque é o crédito do pagamento que dispara o recibo:
// quem tem as variáveis de pagamento é exatamente quem precisa mandar o aviso.
export interface PagamentoEnv extends EmailEnv {
  MERCADOPAGO_ACCESS_TOKEN?: string;
  MERCADOPAGO_WEBHOOK_SECRET?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRECO_PRO_MENSAL?: string;
  STRIPE_PRECO_PRO_ANUAL?: string;
  STRIPE_PRECO_AGENCY_MENSAL?: string;
  STRIPE_PRECO_AGENCY_ANUAL?: string;
}

export type Provedor = "stripe" | "mercadopago";

/**
 * Quais provedores esta instalação consegue usar.
 *
 * A tela pergunta antes de mostrar os botões: oferecer "Pagar com Pix" numa
 * instalação sem o token do Mercado Pago manda o cliente para um erro, e ele
 * não volta.
 */
export function provedoresDisponiveis(env: PagamentoEnv): Provedor[] {
  const lista: Provedor[] = [];
  if ((env.STRIPE_SECRET_KEY || "").trim()) lista.push("stripe");
  if ((env.MERCADOPAGO_ACCESS_TOKEN || "").trim()) lista.push("mercadopago");
  return lista;
}

// ────────────────────────────── Mercado Pago ──────────────────────────────

const MP_API = "https://api.mercadopago.com";

export interface CheckoutCriado {
  url: string;
  provedor: Provedor;
}

/**
 * Cria a preferência de Checkout Pro e devolve o endereço para onde mandar o
 * cliente.
 *
 * `notification_url` vai na própria preferência, e não só configurada no
 * painel: assim uma instalação nova avisa o endereço certo sem ninguém
 * lembrar de mexer no painel do Mercado Pago.
 */
export async function criarCheckoutMercadoPago(
  env: PagamentoEnv,
  dados: { pedido: PedidoDeCompra; referencia: string; email: string; origem: string },
): Promise<CheckoutCriado> {
  const token = (env.MERCADOPAGO_ACCESS_TOKEN || "").trim();
  if (!token) throw new Error("Mercado Pago não configurado nesta instalação.");

  const plano = planoPago(dados.pedido.plano);
  if (!plano) throw new Error("Plano inválido.");

  const resposta = await fetch(`${MP_API}/checkout/preferences`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      // Sem esta chave o Mercado Pago pode criar duas preferências se a nossa
      // requisição for repetida por falha de rede.
      "X-Idempotency-Key": dados.referencia,
    },
    body: JSON.stringify({
      items: [
        {
          id: `${plano.id}-${dados.pedido.ciclo}`,
          title: `PostMulti IA ${plano.nome} — ${dados.pedido.ciclo === "anual" ? "1 ano" : "1 mês"}`,
          quantity: 1,
          currency_id: "BRL",
          // O preço vem do catálogo do servidor. Nunca da tela.
          unit_price: plano.precoBRL[dados.pedido.ciclo],
        },
      ],
      external_reference: dados.referencia,
      payer: { email: dados.email },
      back_urls: {
        success: `${dados.origem}${CAMINHO_DOS_PLANOS}?pago=1`,
        pending: `${dados.origem}${CAMINHO_DOS_PLANOS}?pendente=1`,
        failure: `${dados.origem}${CAMINHO_DOS_PLANOS}?falhou=1`,
      },
      auto_return: "approved",
      notification_url: `${dados.origem}/api/pagamento/mercadopago`,
      statement_descriptor: "POSTMULTIIA",
    }),
  });

  const corpo = (await resposta.json().catch(() => ({}))) as { init_point?: string; message?: string };
  if (!resposta.ok || !corpo.init_point) {
    throw new Error(corpo.message || `O Mercado Pago recusou a criação do pagamento (${resposta.status}).`);
  }
  return { url: corpo.init_point, provedor: "mercadopago" };
}

export interface PagamentoMercadoPago {
  id: string;
  status: string;
  referencia: string;
}

/**
 * Pergunta ao Mercado Pago o que aconteceu de verdade.
 *
 * O webhook manda um ID e nada mais — o status vem daqui. É esta consulta que
 * torna inútil um aviso forjado: quem inventar um número recebe 404, e quem
 * repetir o número de um pagamento de verdade esbarra na trava de idempotência.
 */
export async function consultarPagamentoMercadoPago(
  env: PagamentoEnv,
  id: string,
): Promise<PagamentoMercadoPago | null> {
  const token = (env.MERCADOPAGO_ACCESS_TOKEN || "").trim();
  if (!token || !id) return null;

  const resposta = await fetch(`${MP_API}/v1/payments/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resposta.ok) return null;

  const corpo = (await resposta.json().catch(() => null)) as
    | { id?: number | string; status?: string; external_reference?: string }
    | null;
  if (!corpo?.status) return null;
  return {
    id: String(corpo.id ?? id),
    status: String(corpo.status),
    referencia: String(corpo.external_reference || ""),
  };
}

// ───────────────────────────────── Stripe ─────────────────────────────────

const STRIPE_API = "https://api.stripe.com/v1";

/**
 * O Stripe fala `application/x-www-form-urlencoded`, inclusive para campos
 * aninhados: `line_items[0][price]`. Montar isso à mão é o que dobra o tamanho
 * de uma integração — daí esta função.
 */
function formulario(campos: Record<string, string | number | undefined>): string {
  const partes: string[] = [];
  for (const [chave, valor] of Object.entries(campos)) {
    if (valor === undefined || valor === "") continue;
    partes.push(`${encodeURIComponent(chave)}=${encodeURIComponent(String(valor))}`);
  }
  return partes.join("&");
}

/**
 * O identificador do preço no Stripe, que mora em variável de ambiente.
 *
 * Não pode ser fixo no código porque o mesmo código roda contra a conta de
 * teste e a de produção, e os identificadores são diferentes nas duas.
 */
export function precoStripeDe(env: PagamentoEnv, pedido: PedidoDeCompra): string | null {
  const plano = planoPago(pedido.plano);
  if (!plano) return null;
  const variavel = plano.varDePrecoStripe[pedido.ciclo] as keyof PagamentoEnv;
  return ((env[variavel] as string) || "").trim() || null;
}

export async function criarCheckoutStripe(
  env: PagamentoEnv,
  dados: { pedido: PedidoDeCompra; referencia: string; email: string; origem: string },
): Promise<CheckoutCriado> {
  const chave = (env.STRIPE_SECRET_KEY || "").trim();
  if (!chave) throw new Error("Stripe não configurado nesta instalação.");

  const preco = precoStripeDe(env, dados.pedido);
  if (!preco) {
    throw new Error(
      `Falta cadastrar o preço do plano ${dados.pedido.plano} ${dados.pedido.ciclo} no Stripe (variável de ambiente).`,
    );
  }

  const resposta = await fetch(`${STRIPE_API}/checkout/sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${chave}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": dados.referencia,
    },
    body: formulario({
      mode: "subscription",
      "line_items[0][price]": preco,
      "line_items[0][quantity]": 1,
      success_url: `${dados.origem}${CAMINHO_DOS_PLANOS}?pago=1`,
      cancel_url: `${dados.origem}${CAMINHO_DOS_PLANOS}?falhou=1`,
      customer_email: dados.email,
      client_reference_id: dados.referencia,
      // A referência vai TAMBÉM nos metadados da assinatura porque é ela que
      // viaja em toda fatura futura — a renovação do ano que vem chega sem
      // `client_reference_id`, e sem isto não haveria como saber de quem é.
      "subscription_data[metadata][referencia]": dados.referencia,
      "metadata[referencia]": dados.referencia,
      locale: "auto",
    }),
  });

  const corpo = (await resposta.json().catch(() => ({}))) as { url?: string; error?: { message?: string } };
  if (!resposta.ok || !corpo.url) {
    throw new Error(corpo.error?.message || `O Stripe recusou a criação do pagamento (${resposta.status}).`);
  }
  return { url: corpo.url, provedor: "stripe" };
}

/**
 * De qual conta é esta fatura do Stripe?
 *
 * A ordem não é arbitrária. Os metadados da ASSINATURA vêm primeiro porque são
 * os únicos presentes tanto na primeira cobrança quanto na renovação de daqui a
 * um ano; os outros dois são resgate para eventos montados de outro jeito.
 */
export function referenciaDaFaturaStripe(objeto: Record<string, unknown> | null | undefined): string {
  if (!objeto) return "";
  const detalhes = objeto.subscription_details as { metadata?: Record<string, string> } | undefined;
  const metadados = objeto.metadata as Record<string, string> | undefined;
  const linhas = objeto.lines as { data?: { metadata?: Record<string, string> }[] } | undefined;
  return (
    detalhes?.metadata?.referencia ||
    metadados?.referencia ||
    linhas?.data?.[0]?.metadata?.referencia ||
    String(objeto.client_reference_id || "")
  );
}

// ──────────────────────────── O crédito dos dias ────────────────────────────

/**
 * Campos opcionais em vez de união discriminada, pelo mesmo motivo já
 * documentado em `ResultadoDeCadastro`: este projeto compila com
 * `strict: false`, e sem `strictNullChecks` o TypeScript NÃO estreita
 * `{ creditado: true } | { creditado: false }`. Uma união elegante aqui daria
 * erro de compilação em todo chamador — tipo honesto com o compilador que
 * existe vale mais que tipo bonito que não funciona neste projeto.
 */
export interface ResultadoDoCredito {
  creditado: boolean;
  conta?: Conta;
  dias?: number;
  motivo?: "repetido" | "conta-inexistente" | "sem-kv";
  /** O que houve com o recibo. Só informativo — falha aqui não desfaz o crédito. */
  email?: ResultadoDoEnvio;
}

/**
 * Transforma um pagamento confirmado em dias de acesso.
 *
 * É o único lugar que soma dias por pagamento, nos dois provedores. A trava de
 * repetição vem ANTES da soma, e é marcada DEPOIS: entre uma coisa e outra o
 * pior caso é um aviso reenviado no mesmo instante creditar duas vezes, o que
 * exige a coincidência de dois webhooks simultâneos do mesmo pagamento — contra
 * a certeza de perder um crédito se a ordem fosse a inversa e a soma falhasse.
 */
export async function creditarPagamento(
  kv: KVDePagamento | undefined,
  provedor: Provedor,
  pagamentoId: string,
  pedido: PedidoDeCompra,
  /** Opcional: sem ele o crédito acontece igual, só não sai o recibo. */
  env?: EmailEnv & WhatsappApiEnv,
): Promise<ResultadoDoCredito> {
  if (!kv) return { creditado: false, motivo: "sem-kv" };
  if (await pagamentoJaCreditado(kv, provedor, pagamentoId)) return { creditado: false, motivo: "repetido" };

  const conta = await lerConta(kv, pedido.contaId);
  if (!conta) return { creditado: false, motivo: "conta-inexistente" };

  const dias = diasDoCiclo(pedido.ciclo);
  const atualizada = await liberarConta(kv, conta, {
    dias,
    plano: `${pedido.plano}-${pedido.ciclo}`,
  });
  await marcarPagamentoCreditado(kv, provedor, pagamentoId, {
    contaId: pedido.contaId,
    plano: pedido.plano,
    ciclo: pedido.ciclo,
    dias,
  });

  // O recibo sai por último e NÃO pode derrubar nada: os dias já entraram, e a
  // marca de idempotência já foi gravada. Se o envio falhar aqui e virasse
  // exceção, o webhook responderia erro, o provedor reenviaria, e o reenvio
  // seria recusado como repetido — o cliente ficaria com o acesso e o painel do
  // provedor vermelho para sempre, por causa de um e-mail.
  const recibo = emailDeCompraConfirmada({
    nome: atualizada.nome,
    plano: planoPago(pedido.plano)?.nome || pedido.plano,
    ciclo: pedido.ciclo,
    dias,
    expiraEm: atualizada.expiraEm ?? 0,
    appUrl: (env?.APP_URL || "").trim() || "",
  });
  const envio = env ? await enviarEmail(env, { ...recibo, para: atualizada.email }) : null;
  // O WhatsApp também vem por último e também não derruba nada (nunca lança).
  if (env) await aoConfirmarPagamento(kv, env, atualizada, planoPago(pedido.plano)?.nome || pedido.plano, dias);

  return { creditado: true, conta: atualizada, dias, email: envio ?? undefined };
}
