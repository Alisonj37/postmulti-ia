// Orçamento de tokens por chamada de IA.
//
// POR QUE ISTO EXISTE:
//
// O desperdício não era o número de artigos — era o orçamento de saída fixo
// em cada chamada, independente do texto pedido. Uma seção de 375 palavras
// precisa de ~800 tokens; o teto era 4.000. E a folga não sobra: num modelo
// de raciocínio ela vira raciocínio invisível, cobrado como saída, que custa
// várias vezes mais que a entrada.
//
// Aqui o teto acompanha o que foi pedido. É o limite que corta crédito à toa
// sem impedir ninguém de gerar o que quiser, quantas vezes quiser.

/**
 * Orçamento da pauta.
 *
 * A pauta é curta em texto, mas é a chamada que mais exige raciocínio (decidir
 * as seções sem repetir), então não segue a conta por palavras.
 */
export const OUTLINE_MAX_TOKENS = 2500;

/**
 * Orçamento de saída de UMA chamada, dimensionado ao texto pedido.
 *
 * O valor fixo de 4.000 por chamada era o desperdício central: uma seção de
 * 375 palavras precisa de ~800 tokens, e a folga restante não fica sobrando —
 * num modelo de raciocínio ela é consumida como raciocínio invisível e cobrada
 * como saída. Aqui o teto acompanha o pedido, com margem para o HTML e para o
 * raciocínio que a tarefa realmente exige.
 *
 * O piso existe porque abaixo dele o modelo devolve resposta cortada; o teto,
 * porque nenhuma seção legítima passa disso.
 */
export function maxTokensForWords(words: number, floor = 1200, ceiling = 4000): number {
  // ~1,6 token por palavra em português com HTML, e o triplo de margem para o
  // raciocínio — abaixo disso o modelo de raciocínio devolve conteúdo vazio.
  const estimado = Math.ceil(words * 1.6 * 3);
  return Math.min(ceiling, Math.max(floor, estimado));
}
