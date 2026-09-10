// Desfazer e refazer, como lógica pura.
//
// ===================== POR QUE ISTO NÃO É UM ARRAY =====================
//
// "Guardar cada estado numa pilha" é a primeira ideia e produz um desfazer
// inútil. Três problemas aparecem no minuto seguinte, e são eles que este
// arquivo resolve:
//
// 1. CADA LETRA VIRA UM PASSO. Digitar uma manchete de 40 caracteres cria 40
//    entradas, e desfazer uma vez apaga uma letra. Ninguém quer isso: a pessoa
//    quer voltar A EDIÇÃO, não o caractere. Por isso mudanças próximas no
//    tempo são AGRUPADAS num passo só.
//
// 2. A PILHA CRESCE SEM FIM. Cada passo aqui é uma lista de cenas com URLs de
//    imagem; guardar mil deles come memória do navegador de quem só queria
//    editar um vídeo. Por isso há um teto, e o mais ANTIGO é descartado.
//
// 3. REFAZER PRECISA MORRER NA HORA CERTA. Depois de desfazer três vezes e
//    editar, aqueles três "futuros" não existem mais — mantê-los faria o botão
//    de refazer restaurar um estado que nunca existiu nessa linha do tempo.

/** Quanto tempo duas mudanças podem distar e ainda contarem como uma. */
export const JANELA_DE_AGRUPAMENTO_MS = 600;

/** Teto de passos guardados. Ver o motivo 2 no topo. */
export const MAXIMO_DE_PASSOS = 50;

export interface Historico<T> {
  /** Estados anteriores, do mais antigo ao mais recente. */
  passado: T[];
  presente: T;
  /** Estados desfeitos, prontos para refazer. */
  futuro: T[];
  /** Quando o presente foi registrado — é o que permite agrupar. */
  carimbo: number;
}

export function iniciar<T>(valor: T, agora = Date.now()): Historico<T> {
  return { passado: [], presente: valor, futuro: [], carimbo: agora };
}

/**
 * Registra um estado novo.
 *
 * `agrupavel` diz se ESTA mudança pode se fundir com a anterior — é verdade
 * para digitação e falso para ações discretas (apagar uma cena, reordenar).
 * Fundir um clique de "apagar" com a digitação anterior faria um único
 * desfazer reverter as duas coisas, o que assusta.
 */
export function empilhar<T>(
  historico: Historico<T>,
  valor: T,
  opcoes: { agrupavel?: boolean; agora?: number } = {},
): Historico<T> {
  const agora = opcoes.agora ?? Date.now();
  // Mudança que não muda nada não vira passo: sem isto, um re-render que
  // reescreve o mesmo estado encheria o histórico de entradas idênticas, e
  // desfazer pareceria não fazer nada.
  if (Object.is(valor, historico.presente)) return historico;

  const funde =
    opcoes.agrupavel === true &&
    historico.passado.length > 0 &&
    agora - historico.carimbo < JANELA_DE_AGRUPAMENTO_MS;

  // Ao fundir, o presente é SUBSTITUÍDO e o passado fica intacto: as duas
  // digitações viram um passo só, e desfazer volta para antes das duas.
  const passado = funde ? historico.passado : [...historico.passado, historico.presente];

  return {
    // O corte é no COMEÇO: o mais antigo é o que menos importa para quem está
    // editando agora.
    passado: passado.slice(-MAXIMO_DE_PASSOS),
    presente: valor,
    futuro: [], // ver o motivo 3 no topo
    carimbo: agora,
  };
}

export function podeDesfazer<T>(h: Historico<T>): boolean {
  return h.passado.length > 0;
}

export function podeRefazer<T>(h: Historico<T>): boolean {
  return h.futuro.length > 0;
}

export function desfazer<T>(h: Historico<T>): Historico<T> {
  if (!podeDesfazer(h)) return h;
  const anterior = h.passado[h.passado.length - 1];
  return {
    passado: h.passado.slice(0, -1),
    presente: anterior,
    futuro: [h.presente, ...h.futuro],
    // Carimbo zerado: o passo seguinte NUNCA se funde com o que veio antes de
    // um desfazer. Fundir ali misturaria duas linhas do tempo.
    carimbo: 0,
  };
}

export function refazer<T>(h: Historico<T>): Historico<T> {
  if (!podeRefazer(h)) return h;
  const [proximo, ...resto] = h.futuro;
  return {
    passado: [...h.passado, h.presente],
    presente: proximo,
    futuro: resto,
    carimbo: 0,
  };
}

/**
 * Este atalho de teclado é para nós, ou para o campo de texto?
 *
 * DENTRO DE UM CAMPO, O DESFAZER É DO NAVEGADOR. Sequestrar Ctrl+Z enquanto a
 * pessoa digita uma manchete faria a tecla apagar a CENA inteira em vez da
 * última palavra — o oposto do que qualquer editor faz, e a forma mais rápida
 * de a pessoa perder trabalho e desconfiar do aplicativo.
 */
export function ehAtalhoNosso(alvo: EventTarget | null): boolean {
  const elemento = alvo as HTMLElement | null;
  if (!elemento) return true;
  const tag = (elemento.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return false;
  return !elemento.isContentEditable;
}

/** Qual ação o teclado pediu, se pediu alguma. */
export function acaoDoTeclado(evento: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): "desfazer" | "refazer" | null {
  // metaKey para o Mac, ctrlKey para o resto. Aceitar os dois em qualquer
  // sistema é mais simples e não atrapalha ninguém.
  if (!evento.ctrlKey && !evento.metaKey) return null;
  const tecla = evento.key.toLowerCase();
  // Ctrl+Y é o refazer do Windows; Ctrl+Shift+Z é o de todo o resto.
  if (tecla === "y") return "refazer";
  if (tecla !== "z") return null;
  return evento.shiftKey ? "refazer" : "desfazer";
}
