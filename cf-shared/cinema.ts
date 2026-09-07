// Cinema Controls: a linguagem de cinema virando prompt.
//
// POR QUE ISTO É BARATO, E POR QUE MESMO ASSIM MUDA MUITA COISA:
//
// Nada aqui renderiza nada. Um plano fechado, uma lente 85mm e uma abertura
// f/1.4 não são efeito — são PALAVRAS que entram no prompt do modelo de imagem
// ou de vídeo, e é o modelo que sabe o que fazer com elas. O custo de escrever
// "shot on 85mm at f/1.4, shallow depth of field" é zero, e a diferença entre
// uma imagem com e sem essa frase é a diferença entre "foto de banco de
// imagens" e "isto foi filmado".
//
// A DECISÃO QUE IMPORTA AQUI é a que quase todo mundo erra: os termos vão para
// o modelo EM INGLÊS, sempre, mesmo quando a tela está em português. Os modelos
// de imagem foram treinados com legendas em inglês; "plano americano" produz
// resultado pior que "medium full shot" mesmo em modelos que entendem
// português. Então a tela mostra o termo na língua de quem escolhe, e o prompt
// leva o termo que o modelo conhece — que é o motivo de cada item ter `termo`
// (fixo, em inglês) e `nome` (chave de tradução).

export type GrupoDeCinema = "plano" | "angulo" | "lente" | "abertura" | "profundidade" | "camera";

export interface OpcaoDeCinema {
  id: string;
  /** O que entra no prompt. Em inglês, sempre — ver o cabeçalho. */
  termo: string;
  /** Chave de tradução do que a pessoa lê na tela. */
  nome: string;
}

/** Tamanho do plano — do detalhe ao panorama. */
export const PLANOS: OpcaoDeCinema[] = [
  { id: "extreme-closeup", termo: "extreme close-up", nome: "cinema.plano.extremeCloseup" },
  { id: "closeup", termo: "close-up", nome: "cinema.plano.closeup" },
  { id: "medium-closeup", termo: "medium close-up", nome: "cinema.plano.mediumCloseup" },
  { id: "medium", termo: "medium shot", nome: "cinema.plano.medium" },
  { id: "full", termo: "full shot", nome: "cinema.plano.full" },
  { id: "wide", termo: "wide shot", nome: "cinema.plano.wide" },
  { id: "establishing", termo: "establishing shot", nome: "cinema.plano.establishing" },
  { id: "over-the-shoulder", termo: "over-the-shoulder shot", nome: "cinema.plano.overShoulder" },
  { id: "pov", termo: "point-of-view shot", nome: "cinema.plano.pov" },
];

/** De onde a câmera olha. */
export const ANGULOS: OpcaoDeCinema[] = [
  { id: "eye-level", termo: "eye-level angle", nome: "cinema.angulo.eyeLevel" },
  { id: "low", termo: "low angle", nome: "cinema.angulo.low" },
  { id: "high", termo: "high angle", nome: "cinema.angulo.high" },
  { id: "dutch", termo: "dutch angle", nome: "cinema.angulo.dutch" },
  { id: "aerial", termo: "aerial view", nome: "cinema.angulo.aerial" },
];

/**
 * A lente. O número não é enfeite: 24mm distorce e afasta, 85mm achata e
 * aproxima — é a diferença entre um rosto que parece caricatura e um retrato.
 */
export const LENTES: OpcaoDeCinema[] = [
  { id: "24mm", termo: "24mm lens", nome: "cinema.lente.24" },
  { id: "35mm", termo: "35mm lens", nome: "cinema.lente.35" },
  { id: "50mm", termo: "50mm lens", nome: "cinema.lente.50" },
  { id: "85mm", termo: "85mm lens", nome: "cinema.lente.85" },
  { id: "135mm", termo: "135mm lens", nome: "cinema.lente.135" },
];

/** A abertura, que decide quanto do fundo some. */
export const ABERTURAS: OpcaoDeCinema[] = [
  { id: "f1.4", termo: "f/1.4", nome: "cinema.abertura.f14" },
  { id: "f1.8", termo: "f/1.8", nome: "cinema.abertura.f18" },
  { id: "f2.8", termo: "f/2.8", nome: "cinema.abertura.f28" },
  { id: "f5.6", termo: "f/5.6", nome: "cinema.abertura.f56" },
];

export const PROFUNDIDADES: OpcaoDeCinema[] = [
  { id: "shallow", termo: "shallow depth of field", nome: "cinema.profundidade.shallow" },
  { id: "deep", termo: "deep focus", nome: "cinema.profundidade.deep" },
];

/**
 * O movimento da câmera pedido AO MODELO.
 *
 * Não confundir com movimentoDeCamera.ts: lá é animação que nós aplicamos numa
 * imagem parada; aqui é uma instrução para um modelo de VÍDEO gerar a cena já
 * com esse movimento. Um custa zero e mexe numa foto; o outro custa crédito do
 * cliente e gera imagem nova a cada quadro.
 */
export const CAMERAS: OpcaoDeCinema[] = [
  { id: "static", termo: "static camera", nome: "cinema.camera.static" },
  { id: "dolly-in", termo: "dolly in", nome: "cinema.camera.dollyIn" },
  { id: "dolly-out", termo: "dolly out", nome: "cinema.camera.dollyOut" },
  { id: "tracking", termo: "tracking shot", nome: "cinema.camera.tracking" },
  { id: "orbit", termo: "orbit shot", nome: "cinema.camera.orbit" },
  { id: "crane", termo: "crane shot", nome: "cinema.camera.crane" },
  { id: "handheld", termo: "handheld camera", nome: "cinema.camera.handheld" },
];

export const GRUPOS: { grupo: GrupoDeCinema; titulo: string; opcoes: OpcaoDeCinema[] }[] = [
  { grupo: "plano", titulo: "cinema.grupo.plano", opcoes: PLANOS },
  { grupo: "angulo", titulo: "cinema.grupo.angulo", opcoes: ANGULOS },
  { grupo: "lente", titulo: "cinema.grupo.lente", opcoes: LENTES },
  { grupo: "abertura", titulo: "cinema.grupo.abertura", opcoes: ABERTURAS },
  { grupo: "profundidade", titulo: "cinema.grupo.profundidade", opcoes: PROFUNDIDADES },
  { grupo: "camera", titulo: "cinema.grupo.camera", opcoes: CAMERAS },
];

/** O que a cena escolheu. Tudo opcional: ninguém é obrigado a dirigir. */
export type EscolhaDeCinema = Partial<Record<GrupoDeCinema, string>>;

const POR_GRUPO: Record<GrupoDeCinema, OpcaoDeCinema[]> = {
  plano: PLANOS,
  angulo: ANGULOS,
  lente: LENTES,
  abertura: ABERTURAS,
  profundidade: PROFUNDIDADES,
  camera: CAMERAS,
};

/**
 * A frase que entra no prompt.
 *
 * A ORDEM É FIXA e não é estética: plano, ângulo, lente, abertura,
 * profundidade, câmera. Modelos de imagem pesam mais o começo do prompt, e o
 * enquadramento é o que mais muda a foto — se a lente vier antes do plano, o
 * modelo às vezes acerta a lente e erra o enquadramento, que é o pior dos dois
 * mundos.
 *
 * Escolha desconhecida é IGNORADA em silêncio em vez de virar texto solto: um
 * id inválido indo cru para o prompt vira instrução sem sentido para o modelo,
 * e o resultado ruim não teria explicação nenhuma na tela.
 */
export function frasePromptDeCinema(escolha: EscolhaDeCinema | undefined | null): string {
  if (!escolha) return "";
  const ordem: GrupoDeCinema[] = ["plano", "angulo", "lente", "abertura", "profundidade", "camera"];
  const termos: string[] = [];
  for (const grupo of ordem) {
    const id = escolha[grupo];
    if (!id) continue;
    const achado = POR_GRUPO[grupo].find((o) => o.id === id);
    if (achado) termos.push(achado.termo);
  }
  return termos.join(", ");
}

/**
 * A frase pronta para colar num prompt existente.
 *
 * Volta vazia quando não há escolha nenhuma — e isso importa: concatenar
 * ", shot on" num prompt sem escolhas deixaria uma vírgula solta no fim, que o
 * modelo lê como instrução truncada.
 */
export function sufixoDeCinema(escolha: EscolhaDeCinema | undefined | null): string {
  const frase = frasePromptDeCinema(escolha);
  return frase ? `, ${frase}` : "";
}
