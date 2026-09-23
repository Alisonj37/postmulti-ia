// A narração cabe no tempo escolhido — nem mais, nem menos.
//
// ─────────────────── O QUE ESTAVA ERRADO ───────────────────
//
// O texto da narração era o roteiro inteiro, com o tamanho que tivesse. Depois
// da fala, `fitNarrationDuration` ESTICAVA o vídeo até a voz acabar: pedir 5s
// com um roteiro de 18s de fala entregava um vídeo de 18s. E no sentido
// contrário, pedir 20s com um roteiro de 6s deixava 14s sem legenda nenhuma.
//
// O tempo escolhido passa a ser a lei. Quem se ajusta é o TEXTO.
//
// ─────────────────── COMO O ENCAIXE É FEITO ───────────────────
//
// Por medição, não por estimativa. A primeira narração devolve o instante de
// cada palavra; com isso se sabe exatamente em qual palavra o tempo acaba, e o
// texto é cortado ali — de preferência no fim de uma frase — e narrado de novo.
// Uma estimativa de "palavras por segundo" só serve para o primeiro corte
// grosso, que evita mandar um roteiro de dois minutos para caber em quatro
// segundos.

/**
 * Ritmo médio da voz padrão (Francisca) em português, medido nas narrações
 * do próprio Studio. Só serve para o corte grosso e para orientar o roteiro;
 * o encaixe fino usa o tempo real de cada palavra.
 */
export const PALAVRAS_POR_SEGUNDO = 2.5;

/** Respiro no fim: a última legenda some com um fade, e a última sílaba não pode ser cortada. */
export const FOLGA_FINAL_S = 0.3;

export interface PalavraCronometrada {
  palavra: string;
  inicio: number;
  fim: number;
}

export function contarPalavras(texto: string): number {
  return String(texto || "").split(/\s+/).filter(Boolean).length;
}

/** Quantas palavras cabem, em média, em `segundos` de fala. */
export function orcamentoDePalavras(segundos: number): number {
  return Math.max(1, Math.floor(Math.max(0, segundos - FOLGA_FINAL_S) * PALAVRAS_POR_SEGUNDO));
}

/**
 * Corta o texto em até `maxPalavras` palavras.
 *
 * Prefere terminar numa frase inteira: cortar no meio de uma ideia soa
 * quebrado. Só aceita esse corte se ele não jogar fora muito — terminar na
 * primeira frase de um texto que cabia quase inteiro desperdiçaria o tempo que
 * a pessoa escolheu. Nesse caso corta na palavra e fecha com ponto.
 */
export function cortarTexto(texto: string, maxPalavras: number): string {
  const palavras = String(texto || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (palavras.length <= maxPalavras) return palavras.join(" ");
  const limite = Math.max(1, maxPalavras);

  let fimDeFrase = -1;
  for (let i = 0; i < limite; i++) {
    if (/[.!?…]["”')\]]?$/.test(palavras[i])) fimDeFrase = i;
  }
  if (fimDeFrase >= 0 && fimDeFrase + 1 >= Math.ceil(limite * 0.6)) {
    return palavras.slice(0, fimDeFrase + 1).join(" ");
  }
  const cortado = palavras.slice(0, limite).join(" ").replace(/[,;:\-–—]+$/, "");
  return /[.!?…]$/.test(cortado) ? cortado : `${cortado}.`;
}

/**
 * Quantas palavras da narração medida terminam antes do tempo acabar.
 *
 * É o número que o segundo corte usa: medido na voz de verdade, e não
 * estimado.
 */
export function palavrasQueCabem(palavras: PalavraCronometrada[], alvoSegundos: number): number {
  const limite = alvoSegundos - FOLGA_FINAL_S;
  let n = 0;
  for (const p of palavras) {
    if (Number(p.fim) <= limite) n++;
    else break;
  }
  return n;
}

/** A fala passou do tempo escolhido? */
export function passouDoTempo(segundos: number, alvoSegundos: number): boolean {
  return segundos > alvoSegundos - FOLGA_FINAL_S + 0.05;
}

/**
 * A velocidade para esticar uma fala curta demais, ou `null` quando não
 * precisa.
 *
 * Só desacelera, e no máximo 20%: mais do que isso a voz fica arrastada e
 * pior que um final com alguns segundos sem fala. O que falta além disso é
 * texto — e texto não se inventa aqui.
 */
export function velocidadeParaPreencher(segundos: number, alvoSegundos: number): string | null {
  if (!(segundos > 0) || segundos >= alvoSegundos * 0.9) return null;
  const falta = 1 - segundos / (alvoSegundos - FOLGA_FINAL_S);
  // Para baixo: arredondar para cima alongaria a fala além do fim.
  const pct = Math.min(20, Math.floor(falta * 100));
  return pct >= 5 ? `-${pct}%` : null;
}
