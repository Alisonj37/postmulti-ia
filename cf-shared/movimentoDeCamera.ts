// Os movimentos de câmera de uma cena.
//
// POR QUE ISTO CABE NO CLOUDFLARE, E POR QUE É BARATO:
//
// O renderizador do HyperFrames não gera vídeo com IA: ele abre a composição
// num Chrome dentro do Container e captura quadro a quadro. O movimento, então,
// é ANIMAÇÃO — GSAP mexendo em `scale`, `x`, `y` e `rotation` de uma <img> que
// já está na tela. Não há chamada de modelo, não há crédito gasto, e o custo de
// render é o mesmo com movimento ou sem: são as mesmas capturas de tela.
//
// É por isso que este arquivo entrega dezessete movimentos sem mexer em uma
// linha de infraestrutura. O que mudaria o custo seria pedir o movimento a um
// modelo de vídeo — e aí a conta é de outra ordem, e é do cliente.
//
// ─────────────────────────────────────────────────────────────────────────────
//
// UMA REGRA QUE PARECE DETALHE E NÃO É: nada aqui pode sortear de verdade.
//
// "Movimento cinematográfico aleatório" é um pedido legítimo, mas um render que
// muda a cada execução quebra duas coisas silenciosamente: o reaproveitamento de
// render (o aplicativo devolve o vídeo anterior quando nada mudou, e ele
// passaria a estar "errado"), e a confiança de quem aprovou uma prévia e
// recebeu outro vídeo. O sorteio aqui é por ÍNDICE DA CENA — varia entre as
// cenas, e é o mesmo toda vez que o mesmo projeto é renderizado.

export type MovimentoDeCamera =
  | "still"
  | "zoomIn"
  | "zoomOut"
  | "panLeft"
  | "panRight"
  | "panUp"
  | "panDown"
  | "pushIn"
  | "pullOut"
  | "kenBurns"
  | "zoomPan"
  | "shake"
  | "handheld"
  | "parallax"
  | "productFocus"
  | "productSpin"
  | "drift"
  | "cinematicoAleatorio";

/** Estado inicial e final do tween, no vocabulário do GSAP. */
export interface Quadro {
  scale?: number;
  x?: number;
  y?: number;
  rotation?: number;
}

export interface Tween {
  de: Quadro;
  para: Quadro;
  /** A curva de aceleração. "none" é linear — o certo para movimento de câmera longo. */
  ease: string;
}

/**
 * As dimensões que o movimento precisa conhecer.
 *
 * O deslocamento é sempre uma FRAÇÃO da largura, nunca um número de pixels:
 * 40px num vídeo de 1080 de largura é um movimento perceptível, e no mesmo
 * vídeo em 4K é quase parado.
 */
export interface Medidas {
  width: number;
  height: number;
}

/**
 * Quanto a imagem é ampliada para poder se mover sem mostrar borda.
 *
 * Uma foto que vai deslizar 2,5% para cada lado precisa sobrar pelo menos 5%
 * de imagem, senão aparece o fundo na beirada — que é o defeito mais comum de
 * pan feito às pressas.
 */
const FOLGA = 1.08;

const DESLOCAMENTO = 0.025;

/**
 * Os movimentos que a tela oferece, na ordem em que fazem sentido escolher:
 * primeiro os simples, depois os compostos, e por último os de intenção
 * específica (produto, câmera na mão).
 *
 * `nome` é CHAVE de tradução — a lista é constante de módulo e quem desenha é
 * que resolve o texto.
 */
export const MOVIMENTOS_DE_CAMERA: { id: MovimentoDeCamera; nome: string }[] = [
  { id: "still", nome: "movimento.still" },
  { id: "zoomIn", nome: "movimento.zoomIn" },
  { id: "zoomOut", nome: "movimento.zoomOut" },
  { id: "panLeft", nome: "movimento.panLeft" },
  { id: "panRight", nome: "movimento.panRight" },
  { id: "panUp", nome: "movimento.panUp" },
  { id: "panDown", nome: "movimento.panDown" },
  { id: "pushIn", nome: "movimento.pushIn" },
  { id: "pullOut", nome: "movimento.pullOut" },
  { id: "kenBurns", nome: "movimento.kenBurns" },
  { id: "zoomPan", nome: "movimento.zoomPan" },
  { id: "parallax", nome: "movimento.parallax" },
  { id: "drift", nome: "movimento.drift" },
  { id: "handheld", nome: "movimento.handheld" },
  { id: "shake", nome: "movimento.shake" },
  { id: "productFocus", nome: "movimento.productFocus" },
  { id: "productSpin", nome: "movimento.productSpin" },
  { id: "cinematicoAleatorio", nome: "movimento.cinematicoAleatorio" },
];

const EH_MOVIMENTO = new Set<string>(MOVIMENTOS_DE_CAMERA.map((m) => m.id));

/** Este texto é um movimento de câmera conhecido? */
export function ehMovimentoDeCamera(valor: string | undefined | null): valor is MovimentoDeCamera {
  return !!valor && EH_MOVIMENTO.has(valor);
}

/**
 * A roleta do "cinematográfico": os movimentos que ficam bem em QUALQUER cena.
 *
 * Ficam de fora o `still` (sortear "sem movimento" frustra quem pediu
 * movimento), os de produto (têm intenção específica) e os trêmulos, que numa
 * cena calma parecem defeito de renderização.
 */
const ROLETA: MovimentoDeCamera[] = ["kenBurns", "pushIn", "panLeft", "panRight", "zoomPan", "drift", "pullOut"];

/** O movimento sorteado para uma cena — igual toda vez que o projeto renderiza. */
export function sortearCinematografico(indiceDaCena: number): MovimentoDeCamera {
  return ROLETA[Math.abs(Math.trunc(indiceDaCena)) % ROLETA.length];
}

/**
 * O tween de um movimento.
 *
 * Devolve sempre um par de/para completo: quem chama só transforma em texto.
 * Um movimento desconhecido cai no Ken Burns em vez de ficar parado — cena
 * parada no meio de um vídeo com movimento parece imagem travada, e é pior do
 * que o movimento "errado".
 */
export function tweenDoMovimento(
  movimento: MovimentoDeCamera,
  medidas: Medidas,
  indiceDaCena = 0,
): Tween {
  const dx = medidas.width * DESLOCAMENTO;
  const dy = medidas.height * DESLOCAMENTO;

  const escolhido =
    movimento === "cinematicoAleatorio" ? sortearCinematografico(indiceDaCena) : movimento;

  switch (escolhido) {
    // Sem movimento. O `scale` continua em 1 dos dois lados: o GSAP precisa de
    // um tween para manter o elemento no estado certo, e um "de/para" iguais é
    // como se diz "fique quieto" sem tirar a imagem da linha do tempo.
    case "still":
      return { de: { scale: 1 }, para: { scale: 1 }, ease: "none" };

    case "zoomIn":
      return { de: { scale: 1.01 }, para: { scale: 1.1 }, ease: "none" };
    case "zoomOut":
      return { de: { scale: 1.1 }, para: { scale: 1.01 }, ease: "none" };

    // Push-in e pull-out são zoom com INTENÇÃO: mais fundo e com aceleração,
    // que é o que dá a sensação de aproximação decidida em vez de deriva.
    case "pushIn":
      return { de: { scale: 1 }, para: { scale: 1.22 }, ease: "power1.inOut" };
    case "pullOut":
      return { de: { scale: 1.22 }, para: { scale: 1 }, ease: "power1.inOut" };

    case "panLeft":
      return { de: { scale: FOLGA, x: dx }, para: { scale: FOLGA, x: -dx }, ease: "none" };
    case "panRight":
      return { de: { scale: FOLGA, x: -dx }, para: { scale: FOLGA, x: dx }, ease: "none" };
    case "panUp":
      return { de: { scale: FOLGA, y: dy }, para: { scale: FOLGA, y: -dy }, ease: "none" };
    case "panDown":
      return { de: { scale: FOLGA, y: -dy }, para: { scale: FOLGA, y: dy }, ease: "none" };

    // Ken Burns clássico: aproxima e desloca na diagonal ao mesmo tempo. É o
    // movimento que faz uma foto parada parecer filmada.
    case "kenBurns":
      return {
        de: { scale: 1.04, x: -dx * 0.6, y: dy * 0.4 },
        para: { scale: 1.16, x: dx * 0.6, y: -dy * 0.4 },
        ease: "none",
      };

    // A escala inicial NÃO pode ser 1.02 aqui, embora o movimento seja um zoom
    // que começa "de perto do natural": ele desloca 2,5% desde o primeiro
    // quadro, e 1.02 não cobre isso — a borda da foto apareceria logo na
    // entrada. Quem desloca precisa de folga desde o começo, não só no fim.
    case "zoomPan":
      return { de: { scale: 1.06, x: dx }, para: { scale: 1.18, x: -dx }, ease: "none" };

    // Parallax de uma camada só: a imagem anda mais do que o quadro, e o olho
    // lê isso como profundidade. Parallax de verdade precisaria separar fundo e
    // frente, o que exige recorte — e recorte é trabalho de IA, que é caro.
    case "parallax":
      return { de: { scale: 1.12, x: dx * 1.6 }, para: { scale: 1.12, x: -dx * 1.6 }, ease: "none" };

    // Deriva: quase imperceptível, para cenas com muito texto. O movimento
    // existe para a cena não parecer congelada, e não para ser notado.
    case "drift":
      return {
        de: { scale: 1.06, x: -dx * 0.35, y: -dy * 0.2 },
        para: { scale: 1.06, x: dx * 0.35, y: dy * 0.2 },
        ease: "none",
      };

    // Câmera na mão e trepidação: deslocamento pequeno com rotação mínima. O
    // ângulo é fração de grau de propósito — um grau inteiro numa tela de
    // celular já lê como imagem torta, não como câmera na mão.
    case "handheld":
      return {
        de: { scale: 1.09, x: -dx * 0.25, y: dy * 0.18, rotation: -0.35 },
        para: { scale: 1.09, x: dx * 0.25, y: -dy * 0.18, rotation: 0.35 },
        ease: "power1.inOut",
      };
    case "shake":
      return {
        de: { scale: 1.07, x: -dx * 0.12, y: -dy * 0.12, rotation: -0.15 },
        para: { scale: 1.07, x: dx * 0.12, y: dy * 0.12, rotation: 0.15 },
        ease: "power1.inOut",
      };

    // Produto: aproximação firme no centro, sem deslocamento lateral. Pan num
    // vídeo de produto tira o produto do meio do quadro, que é onde a compra
    // acontece.
    case "productFocus":
      return { de: { scale: 1 }, para: { scale: 1.18 }, ease: "power2.out" };

    // "Rotação" de produto: o giro real precisaria de várias fotos do objeto.
    // O que dá para fazer com uma foto é uma inclinação leve com aproximação,
    // que sugere volume sem prometer o que não temos.
    case "productSpin":
      return {
        de: { scale: 1.04, rotation: -1.2 },
        para: { scale: 1.14, rotation: 1.2 },
        ease: "power1.inOut",
      };

    default:
      return {
        de: { scale: 1.04, x: -dx * 0.6, y: dy * 0.4 },
        para: { scale: 1.16, x: dx * 0.6, y: -dy * 0.4 },
        ease: "none",
      };
  }
}

/**
 * Sugestão de movimento pelo tipo de conteúdo (item 114 do plano).
 *
 * É sugestão, e não imposição: quem escolheu um movimento fica com ele. Serve
 * para a cena nascer com algo melhor que um padrão único — um vídeo de produto
 * e um de notícia não pedem a mesma câmera.
 */
export function movimentoSugerido(tipo: string | undefined): MovimentoDeCamera {
  switch ((tipo || "").toLowerCase()) {
    case "produto":
    case "product":
    case "review":
      return "productFocus";
    case "noticia":
    case "notícia":
    case "news":
      return "pushIn";
    case "depoimento":
    case "testimonial":
      return "drift";
    case "acao":
    case "ação":
    case "action":
      return "handheld";
    default:
      return "kenBurns";
  }
}
