// Pagamento: o que o cliente compra, e como o dinheiro vira dias de acesso.
//
// ======================= O MODELO INTERNO É UM SÓ =======================
//
// O aplicativo já sabe liberar conta por N dias (`liberarConta`), e o
// vencimento é CALCULADO a partir de `expiraEm` — não guardado como estado.
// Isso continua sendo a única verdade sobre quem pode usar o produto.
//
// Os dois provedores de pagamento alimentam esse mesmo modelo. Nenhum deles
// vira dono da resposta "esta conta pode usar?", porque duas fontes de verdade
// sobre acesso é como se acaba com um cliente que pagou e está trancado, ou um
// que cancelou e continua entrando.
//
//   Stripe        assinatura de verdade, com renovação automática. Cada fatura
//                 paga (`invoice.paid`) soma mais um ciclo de dias. Cartão do
//                 mundo todo — é o que atende o anúncio para fora.
//   Mercado Pago  pagamento avulso que soma um ciclo de dias, com Pix e boleto.
//                 NÃO é assinatura, e isso é uma escolha: a assinatura do
//                 Mercado Pago (preapproval) só aceita cartão, e Pix é
//                 justamente o motivo de usar o Mercado Pago no Brasil.
//
// ===================== POR QUE O PREÇO NÃO VEM DA TELA =====================
//
// A tela manda o ID do plano e o ciclo. O preço é procurado AQUI, no servidor.
// Aceitar o valor que o navegador enviou é como deixar o cliente digitar quanto
// quer pagar — e é o erro mais comum em integração de pagamento.
//
// ==================== POR QUE A ASSINATURA É CONFERIDA ====================
//
// O aviso de pagamento chega por webhook, numa rota que precisa ser pública: o
// Stripe e o Mercado Pago não têm sessão no aplicativo. Sem conferir a
// assinatura criptográfica, qualquer pessoa que descobrisse o endereço da rota
// mandaria um "pagamento aprovado" e ganharia acesso de graça.
//
// A conferência é HMAC-SHA256 nos dois casos, mas o que entra no HMAC é
// diferente em cada um — e é por isso que são duas funções, e não uma com um
// parâmetro.

import { type KVNamespace } from "./kvStore";

// ─────────────────────────── O catálogo ───────────────────────────

export type Ciclo = "mensal" | "anual";

export interface PlanoPago {
  id: string;
  nome: string;
  /** Em reais, para o Mercado Pago. */
  precoBRL: Record<Ciclo, number>;
  /** Em dólares, para o Stripe. */
  precoUSD: Record<Ciclo, number>;
  /**
   * O identificador do preço no painel do Stripe (price_...).
   *
   * Fica em variável de ambiente e não aqui porque o mesmo código roda contra a
   * conta de teste e a de produção, que têm identificadores diferentes.
   */
  varDePrecoStripe: Record<Ciclo, string>;
}

/**
 * O que está à venda.
 *
 * "free" não entra: plano gratuito não passa por pagamento nenhum.
 */
export const PLANOS_PAGOS: PlanoPago[] = [
  {
    id: "pro",
    nome: "Pro",
    precoBRL: { mensal: 49, anual: 470 },
    precoUSD: { mensal: 9, anual: 86 },
    varDePrecoStripe: { mensal: "STRIPE_PRECO_PRO_MENSAL", anual: "STRIPE_PRECO_PRO_ANUAL" },
  },
  {
    id: "agency",
    nome: "Agency",
    precoBRL: { mensal: 149, anual: 1430 },
    precoUSD: { mensal: 27, anual: 260 },
    varDePrecoStripe: { mensal: "STRIPE_PRECO_AGENCY_MENSAL", anual: "STRIPE_PRECO_AGENCY_ANUAL" },
  },
];

export function planoPago(id: string): PlanoPago | null {
  return PLANOS_PAGOS.find((p) => p.id === String(id || "").trim().toLowerCase()) ?? null;
}

export function ehCiclo(valor: unknown): valor is Ciclo {
  return valor === "mensal" || valor === "anual";
}

/**
 * Quantos dias um ciclo vale.
 *
 * 365 e não 360 nem 366: o ano comercial encurtaria o plano de quem pagou um
 * ano, e acertar bissexto aqui daria uma diferença de um dia que ninguém
 * percebe — enquanto a conta de renovação (que SOMA ao que resta) já resolve o
 * acúmulo sem depender do calendário.
 */
export function diasDoCiclo(ciclo: Ciclo): number {
  return ciclo === "anual" ? 365 : 30;
}

/**
 * Para onde o cliente volta depois de pagar.
 *
 * É UMA CONSTANTE, e não texto solto em cada `back_url`, porque já custou caro:
 * a primeira versão mandava para "/plans", que NÃO É UMA ROTA deste aplicativo
 * — a rota é "/planos". Quem pagasse cairia num "página não encontrada" logo
 * depois de passar o cartão, que é o pior momento possível para o produto
 * parecer quebrado.
 *
 * O teste `pagamento.test.ts` confere este valor contra as rotas declaradas em
 * `App.tsx`, para nenhuma renomeação de rota voltar a quebrar o retorno.
 */
export const CAMINHO_DOS_PLANOS = "/planos";

// ─────────────────────── Conferência de assinatura ───────────────────────

const te = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacHex(segredo: string, mensagem: string): Promise<string> {
  const chave = await crypto.subtle.importKey(
    "raw",
    te.encode(segredo),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", chave, te.encode(mensagem)));
}

/**
 * Comparação de tempo constante.
 *
 * O mesmo cuidado da conferência de senha, pela mesma razão: o tempo de
 * resposta não pode entregar quantos caracteres do começo já estão certos.
 */
export function iguaisEmTempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let saida = 0;
  for (let i = 0; i < a.length; i++) saida |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return saida === 0;
}

/** Cinco minutos, o mesmo que o Stripe usa por padrão. */
export const TOLERANCIA_DE_RELOGIO_S = 5 * 60;

/**
 * O aviso veio mesmo do Stripe?
 *
 * O cabeçalho é `t=<segundos>,v1=<hmac>`, e o que é assinado é `<t>.<corpo cru>`.
 * O CORPO CRU importa: reserializar o JSON muda espaços e ordem de chaves, e a
 * assinatura deixa de bater — é o erro que faz uma integração "funcionar em
 * teste e falhar em produção".
 *
 * O carimbo de tempo é conferido junto para um aviso legítimo capturado hoje
 * não poder ser reenviado daqui a um mês.
 */
export async function assinaturaStripeConfere(
  corpoCru: string,
  cabecalho: string,
  segredo: string,
  agoraS = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!corpoCru || !cabecalho || !segredo) return false;

  let t = "";
  const assinaturas: string[] = [];
  for (const parte of cabecalho.split(",")) {
    const [chave, valor] = parte.split("=", 2);
    if (chave?.trim() === "t") t = (valor || "").trim();
    // v1 pode aparecer mais de uma vez durante uma troca de segredo.
    if (chave?.trim() === "v1" && valor) assinaturas.push(valor.trim());
  }
  if (!t || assinaturas.length === 0) return false;

  const carimbo = Number(t);
  if (!Number.isFinite(carimbo)) return false;
  if (Math.abs(agoraS - carimbo) > TOLERANCIA_DE_RELOGIO_S) return false;

  const esperada = await hmacHex(segredo, `${t}.${corpoCru}`);
  return assinaturas.some((a) => iguaisEmTempoConstante(a, esperada));
}

/**
 * O aviso veio mesmo do Mercado Pago?
 *
 * Aqui o assinado NÃO é o corpo: é um texto montado a partir do id do pagamento
 * (que vem na query string), do `x-request-id` e do carimbo de tempo, no
 * formato `id:<id>;request-id:<req>;ts:<ts>;`.
 *
 * O id entra em minúsculas quando tem letra, porque é assim que o Mercado Pago
 * monta o texto do lado dele — comparar com o id como veio faria a assinatura
 * falhar só em alguns pagamentos, que é o pior tipo de bug.
 */
export async function assinaturaMercadoPagoConfere(
  dados: { dataId: string; requestId: string; cabecalho: string; segredo: string },
  agoraS = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const { dataId, requestId, cabecalho, segredo } = dados;
  if (!dataId || !cabecalho || !segredo) return false;

  let ts = "";
  let v1 = "";
  for (const parte of cabecalho.split(",")) {
    const [chave, valor] = parte.split("=", 2);
    if (chave?.trim() === "ts") ts = (valor || "").trim();
    if (chave?.trim() === "v1") v1 = (valor || "").trim();
  }
  if (!ts || !v1) return false;

  const carimbo = Number(ts);
  if (!Number.isFinite(carimbo)) return false;
  if (Math.abs(agoraS - carimbo) > TOLERANCIA_DE_RELOGIO_S) return false;

  const id = /[a-zA-Z]/.test(dataId) ? dataId.toLowerCase() : dataId;
  const manifesto = `id:${id};request-id:${requestId};ts:${ts};`;
  return iguaisEmTempoConstante(v1, await hmacHex(segredo, manifesto));
}

// ─────────────────────────── Idempotência ───────────────────────────

/**
 * Este pagamento já virou dias?
 *
 * Os dois provedores REENVIAM o mesmo aviso: o Mercado Pago manda várias
 * notificações do mesmo pagamento, e o Stripe repete até receber 2xx. Sem esta
 * trava, um cliente que pagasse um ano ganharia dois, três, cinco anos — e
 * ninguém reclamaria, então o defeito viveria para sempre.
 *
 * A marca vale 60 dias no KV: tempo de sobra para toda tentativa de reenvio de
 * qualquer um dos dois, e curto o bastante para o acervo não crescer sem fim.
 */
const VALIDADE_DA_MARCA_S = 60 * 24 * 60 * 60;

export const chaveDoPagamento = (provedor: string, id: string) => `pgto:${provedor}:${id}`;

export async function pagamentoJaCreditado(
  kv: KVNamespace | undefined,
  provedor: string,
  id: string,
): Promise<boolean> {
  if (!kv || !id) return false;
  return Boolean(await kv.get(chaveDoPagamento(provedor, id)));
}

export async function marcarPagamentoCreditado(
  kv: KVNamespace | undefined,
  provedor: string,
  id: string,
  detalhes: Record<string, unknown> = {},
): Promise<void> {
  if (!kv || !id) return;
  await kv.put(
    chaveDoPagamento(provedor, id),
    JSON.stringify({ creditadoEm: Math.floor(Date.now() / 1000), ...detalhes }),
    { expirationTtl: VALIDADE_DA_MARCA_S },
  );
}

// ───────────────── De quem é este pagamento, e vale quanto ─────────────────

export interface PedidoDeCompra {
  contaId: string;
  plano: string;
  ciclo: Ciclo;
}

/**
 * A referência que viaja com o pagamento e volta no webhook.
 *
 * Vai num campo só (`external_reference` no Mercado Pago, `client_reference_id`
 * no Stripe) porque é o único campo que os dois garantem devolver intacto. O
 * separador é `|` por não aparecer em id de conta (UUID), plano nem ciclo.
 */
export function referenciaDaCompra(pedido: PedidoDeCompra): string {
  return `${pedido.contaId}|${pedido.plano}|${pedido.ciclo}`;
}

/**
 * O caminho de volta.
 *
 * Devolve `null` para qualquer coisa fora do formato — inclusive uma referência
 * de um sistema antigo ou de outra integração na mesma conta do provedor. Um
 * `null` aqui vira "não creditei", que é o lado seguro para errar: o cliente
 * abre um chamado e o dono libera à mão, contra creditar dias na conta errada.
 */
export function lerReferenciaDaCompra(referencia: unknown): PedidoDeCompra | null {
  const partes = String(referencia || "").split("|");
  if (partes.length !== 3) return null;
  const [contaId, plano, ciclo] = partes.map((p) => p.trim());
  if (!contaId || !planoPago(plano) || !ehCiclo(ciclo)) return null;
  return { contaId, plano, ciclo };
}
