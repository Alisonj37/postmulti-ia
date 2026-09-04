// Quanto vai demorar este render, e ele cabe no prazo?
//
// POR QUE ISTO EXISTE:
//
// A duração do vídeo cresce sozinha para caber a fala (fitNarrationDuration), e
// isso é a decisão certa: cortar a voz no meio de uma frase é pior que um vídeo
// mais longo. Mas a conta não some por ser certa — um roteiro comprido vira um
// vídeo comprido, e um vídeo comprido são milhares de capturas de tela do
// Chrome.
//
// O container derruba o render aos dez minutos. Antes disto, um vídeo grande
// demais simplesmente morria lá: sem erro que explicasse, depois de dez minutos
// de barra girando. Não havia como saber que o pedido era impossível ANTES de
// fazê-lo. A escolha foi avisar, e não cortar — quem escreve o roteiro decide
// se encurta, se aceita esperar, ou se tenta assim mesmo.
//
// ============================ DE ONDE VÊM OS NÚMEROS ============================
//
// De medição, não de estimativa — e a medição derrubou o modelo que eu ia usar.
//
// A sonda .github/workflows/probe-render-cost.yml renderizou 10s e 60s dentro
// da imagem real:
//
//     10s de vídeo -> 115s de render   (11,5x por segundo)
//     60s de vídeo -> 261s de render   ( 4,3x por segundo)
//
// NÃO É PROPORCIONAL. Se fosse, as duas razões seriam iguais. Os dois pontos
// caem exatos numa reta com custo fixo grande: subir o container, abrir o
// Chrome e montar a página custam o mesmo para qualquer duração.
//
//     render ≈ 86s fixos + 2,9s por segundo de vídeo   (no runner do GitHub)
//
// Um multiplicador único teria previsto 33 minutos para um vídeo de 3 min,
// contra os 10 que a reta diz. O aviso erraria feio, e um aviso que erra ensina
// a pessoa a ignorá-lo.
//
// ------------------------- E A PRODUÇÃO É MAIS LENTA -------------------------
//
// O runner do GitHub não é a Cloudflare. Lá o container roda em standard-4 com
// PRODUCER_LOW_MEMORY_MODE ligado, que é justamente o modo que troca velocidade
// por não estourar a memória.
//
// Existe um ponto real de produção: um vídeo de ~55s passou dos 600s e morreu
// no teto. A reta do runner prevê 246s para essa duração. Logo, a produção é
// pelo menos 2,4x mais lenta. Os números abaixo usam fator 2,5, e o teto que
// eles preveem — ~53s de vídeo — bate com o vídeo que de fato falhou.
//
// Isto é um ajuste com UM ponto de produção. Serve para avisar, não para
// prometer. Quando houver medição feita na Cloudflare, troque as duas
// constantes: são a única coisa que precisa mudar.

/** Segundos que todo render custa, independentemente da duração do vídeo. */
export const CUSTO_FIXO_S = 214;

/** Segundos de render por segundo de vídeo, depois do custo fixo. */
export const CUSTO_POR_SEGUNDO_S = 7.3;

/** O container desiste aqui. Espelha RENDER_TIMEOUT_MS do server.mjs. */
export const PRAZO_DO_RENDER_S = 10 * 60;

/**
 * O rascunho encolhe a imagem e usa preset rápido, então o custo POR SEGUNDO
 * cai pela metade. O custo FIXO não muda: subir o container e abrir o Chrome
 * custam o mesmo nos dois modos.
 */
const FATOR_RASCUNHO = 0.5;

/**
 * Abaixo disto não vale avisar nada.
 *
 * Um aviso que aparece sempre vira parte do cenário e deixa de ser lido. Como o
 * uso normal são vídeos de 10 a 15 segundos, este limiar mantém o aviso raro —
 * e portanto significativo quando aparece.
 */
const AVISAR_ACIMA_DE_S = 30;

export interface CustoDoRender {
  /** Duração final do vídeo, em segundos. */
  duracaoS: number;
  /** Estimativa de quanto o render deve levar, em segundos. */
  estimativaS: number;
  /** A estimativa passa do prazo — o render provavelmente morre no fim. */
  passaDoPrazo: boolean;
  /** Vale mostrar alguma coisa na tela. */
  vaiAvisar: boolean;
  /** Maior duração que ainda cabe no prazo, para sugerir um corte concreto. */
  duracaoQueCabeS: number;
}

/** "3 min 12 s" — mais legível que 192 s quando o número cresce. */
export function emMinutos(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  const resto = s % 60;
  return resto === 0 ? `${min} min` : `${min} min ${resto} s`;
}

export function estimarCusto(duracaoSegundos: number, quality: "draft" | "high" = "high"): CustoDoRender {
  const duracaoS = Math.max(0, Number(duracaoSegundos) || 0);
  const porSegundo = CUSTO_POR_SEGUNDO_S * (quality === "draft" ? FATOR_RASCUNHO : 1);
  const estimativaS = Math.round(CUSTO_FIXO_S + duracaoS * porSegundo);

  return {
    duracaoS,
    estimativaS,
    passaDoPrazo: estimativaS > PRAZO_DO_RENDER_S,
    vaiAvisar: duracaoS >= AVISAR_ACIMA_DE_S,
    duracaoQueCabeS: Math.max(0, Math.floor((PRAZO_DO_RENDER_S - CUSTO_FIXO_S) / porSegundo)),
  };
}
