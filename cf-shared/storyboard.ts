// Storyboard: aprovar as cenas ANTES de gastar para gerá-las.
//
// POR QUE ISTO DEIXOU DE SER LUXO:
//
// Enquanto o dono do aplicativo pagava a geração, aprovar cena a cena era
// conforto. Com BYO API — cada cliente com a própria chave — o dinheiro que sai
// é dele, e sai ANTES de ele ver o que vai receber: hoje o Studio planeja seis
// cenas e manda gerar as seis, e a pessoa descobre no fim que a quatro não
// servia. As outras cinco já foram cobradas.
//
// O storyboard inverte a ordem: primeiro o plano (que é texto e não custa
// nada), depois a aprovação, e só então a geração — e só do que foi aprovado.
//
// ─────────────────────────────────────────────────────────────────────────────
//
// A DECISÃO QUE PARECE PEQUENA: cena nasce APROVADA, e não pendente.
//
// Nascer pendente pareceria mais seguro e seria pior na prática: quem só quer o
// vídeo teria de aprovar seis cartões antes de qualquer coisa acontecer, toda
// vez, e um passo obrigatório que 90% das pessoas sempre confirma vira um
// clique que ninguém lê. Nascendo aprovada, o storyboard fica no caminho de
// quem quer mexer e sai da frente de quem não quer.

export interface CartaoDoStoryboard {
  /** Índice da cena no roteiro. É o que liga o cartão ao que será gerado. */
  indice: number;
  headline?: string;
  body?: string;
  /** A busca/tema que vira prompt. */
  query?: string;
  /** Segundos que esta cena ocupa no vídeo. */
  segundos: number;
  /** Já tem mídia escolhida ou gerada? */
  mediaUrl?: string;
  /**
   * Aprovada para gerar. Ver o cabeçalho: nasce `true`.
   *
   * `undefined` conta como aprovada de propósito — cena vinda de um projeto
   * salvo antes de existir storyboard não pode aparecer recusada.
   */
  aprovada?: boolean;
}

/** Uma cena está aprovada? Ausência de resposta é sim. */
export const aprovada = (cartao: Pick<CartaoDoStoryboard, "aprovada">): boolean => cartao.aprovada !== false;

/**
 * O que a próxima geração vai realmente processar.
 *
 * Duas exclusões, e as duas custam dinheiro se erradas:
 *
 *   - o que NÃO foi aprovado, que é o ponto do storyboard;
 *   - o que JÁ TEM mídia, porque regerar uma cena que já ficou boa é pagar
 *     duas vezes pelo mesmo resultado — e às vezes receber um pior.
 *
 * `refazer` existe para o caso oposto: a pessoa não gostou e quer de novo. Aí
 * ela pede explicitamente, e aí sim a cena com mídia entra.
 */
export function cenasParaGerar(
  cartoes: CartaoDoStoryboard[],
  opcoes: { refazer?: number[] } = {},
): CartaoDoStoryboard[] {
  const refazer = new Set(opcoes.refazer ?? []);
  return cartoes.filter((cartao) => {
    if (!aprovada(cartao)) return false;
    if (cartao.mediaUrl && !refazer.has(cartao.indice)) return false;
    return true;
  });
}

export interface ResumoDoStoryboard {
  /** Cenas no roteiro. */
  total: number;
  /** Aprovadas para gerar. */
  aprovadas: number;
  /** Já têm mídia e não serão regeradas. */
  reaproveitadas: number;
  /** As que a próxima geração vai processar — as que custam. */
  aGerar: number;
  /** Duração somada das cenas aprovadas. */
  segundos: number;
}

/**
 * O que a tela precisa dizer ANTES do clique.
 *
 * "Gerar 4 imagens" é uma frase honesta; "Gerar cenas" não é, porque esconde
 * quantas vezes a API do cliente vai ser chamada. Com chave dele, isso deixou
 * de ser detalhe de interface e virou informação de preço.
 */
export function resumirStoryboard(
  cartoes: CartaoDoStoryboard[],
  opcoes: { refazer?: number[] } = {},
): ResumoDoStoryboard {
  const aprovadas = cartoes.filter(aprovada);
  const aGerar = cenasParaGerar(cartoes, opcoes);
  return {
    total: cartoes.length,
    aprovadas: aprovadas.length,
    reaproveitadas: aprovadas.length - aGerar.length,
    aGerar: aGerar.length,
    segundos: Math.round(aprovadas.reduce((soma, c) => soma + (Number(c.segundos) || 0), 0) * 10) / 10,
  };
}

/**
 * Aprovar ou recusar uma cena.
 *
 * Devolve lista nova: o React precisa de identidade nova para redesenhar, e
 * mutar a lista no lugar é a origem clássica do "cliquei e não mudou nada".
 */
export function definirAprovacao(
  cartoes: CartaoDoStoryboard[],
  indice: number,
  valor: boolean,
): CartaoDoStoryboard[] {
  return cartoes.map((cartao) => (cartao.indice === indice ? { ...cartao, aprovada: valor } : cartao));
}

/** Aprovar todas de uma vez (item 174 do plano). */
export const aprovarTodas = (cartoes: CartaoDoStoryboard[]): CartaoDoStoryboard[] =>
  cartoes.map((cartao) => ({ ...cartao, aprovada: true }));

/** Move uma cena uma posição, sem mutar a lista usada pelo React. */
export function moverCena<T>(cenas: T[], indice: number, direcao: -1 | 1): T[] {
  const destino = indice + direcao;
  if (indice < 0 || indice >= cenas.length || destino < 0 || destino >= cenas.length) return cenas;
  const proxima = [...cenas];
  [proxima[indice], proxima[destino]] = [proxima[destino], proxima[indice]];
  return proxima;
}

/** Duplica logo depois da original, respeitando o limite visual do Studio. */
export function duplicarCena<T extends object>(cenas: T[], indice: number, limite = 10): T[] {
  if (indice < 0 || indice >= cenas.length || cenas.length >= limite) return cenas;
  const proxima = [...cenas];
  proxima.splice(indice + 1, 0, { ...cenas[indice] });
  return proxima;
}

/** Remove somente a cena escolhida. O arquivo no R2 não é apagado. */
export function removerCena<T>(cenas: T[], indice: number): T[] {
  if (indice < 0 || indice >= cenas.length) return cenas;
  return cenas.filter((_, atual) => atual !== indice);
}

/**
 * Dá para gerar alguma coisa agora?
 *
 * Existe para a tela poder desabilitar o botão COM MOTIVO em vez de deixar a
 * pessoa clicar e não acontecer nada — que é como uma interface ensina a não
 * confiar nela.
 */
export function motivoParaNaoGerar(
  cartoes: CartaoDoStoryboard[],
  opcoes: { refazer?: number[] } = {},
): "sem-cenas" | "nenhuma-aprovada" | "todas-ja-geradas" | null {
  if (cartoes.length === 0) return "sem-cenas";
  if (!cartoes.some(aprovada)) return "nenhuma-aprovada";
  if (cenasParaGerar(cartoes, opcoes).length === 0) return "todas-ja-geradas";
  return null;
}
