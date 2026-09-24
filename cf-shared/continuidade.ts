// Continuity Lock: o que precisa continuar igual entre uma cena e a próxima.
//
// O PROBLEMA QUE ISTO RESOLVE, e por que ele é o defeito número um de vídeo
// feito com IA:
//
// Cada cena é uma geração independente. O modelo não sabe que a mulher de
// jaqueta vermelha da cena 2 é a mesma da cena 1 — ele recebe um texto novo e
// desenha uma pessoa nova. O resultado é um vídeo em que o personagem muda de
// rosto, de roupa e de idade a cada corte, e é isso que faz qualquer
// espectador identificar "isto foi feito por IA" em três segundos.
//
// A SAÍDA É REPETIÇÃO LITERAL. Não há mágica: o que dá continuidade é a MESMA
// descrição, palavra por palavra, entrando no prompt de todas as cenas. Uma
// descrição reescrita "com outras palavras" a cada cena produz pessoas
// diferentes, porque para o modelo ela É outra descrição.
//
// Por isso o texto aqui é guardado uma vez e injetado sem alteração nenhuma —
// nem tradução, nem resumo, nem variação para "não ficar repetitivo". A
// repetição é o mecanismo, não um efeito colateral.
//
// ─────────────────────────────────────────────────────────────────────────────
//
// O QUE ISTO NÃO É: não é troca de rosto nem treinamento de modelo. Continuidade
// perfeita exige referência de imagem (que os modelos aceitam) ou um modelo
// treinado no personagem (que custa caro e é outro produto). Isto é a camada
// barata que resolve a maior parte do problema, e roda inteira no Cloudflare
// porque é texto.

/** O que pode ser cadastrado e mantido igual entre cenas. */
export type TipoDeElemento = "personagem" | "cenario" | "objeto" | "estilo";

export interface ElementoDeContinuidade {
  id: string;
  tipo: TipoDeElemento;
  /** Como a pessoa chama isto na tela. Não vai para o prompt. */
  nome: string;
  /**
   * A descrição que ENTRA NO PROMPT, sem alteração.
   *
   * Em inglês, pelo mesmo motivo dos termos de cinema: é o idioma em que os
   * modelos de imagem foram treinados. A tela pode ajudar a escrever, mas o
   * que é guardado é o que vai para o modelo.
   */
  descricao: string;
  /** URL de uma referência visual, quando existir. É a foto principal. */
  referenciaUrl?: string;
  /**
   * Todas as fotos do elemento, a principal primeiro (frente, perfil, corpo
   * inteiro, close do rosto…). Quem só conhece `referenciaUrl` continua
   * funcionando: a primeira foto é sempre gravada lá também.
   */
  referenciaUrls?: string[];
}

/**
 * O que está travado neste projeto.
 *
 * São travas SEPARADAS de propósito. Travar tudo junto seria mais simples e
 * pior: um vídeo pode precisar do mesmo personagem em cenários diferentes
 * (uma jornada), ou do mesmo cenário com pessoas diferentes (um lugar). Quem
 * escreve o roteiro sabe qual dos dois; nós não.
 */
export interface Travas {
  rosto?: boolean;
  roupa?: boolean;
  cenario?: boolean;
  objetos?: boolean;
  estilo?: boolean;
  iluminacao?: boolean;
}

export interface Elenco {
  elementos: ElementoDeContinuidade[];
  travas: Travas;
  /**
   * Uma frase livre que o dono do projeto escreve e que entra em toda cena.
   *
   * Existe porque nenhuma lista de campos cobre tudo: "sempre de manhã", "sem
   * pessoas no fundo", "paleta fria". É a válvula de escape para o que o
   * formulário não previu.
   */
  notaFixa?: string;
}

export const ELENCO_VAZIO: Elenco = { elementos: [], travas: {} };

/**
 * As frases que cada trava acrescenta.
 *
 * Ficam separadas dos elementos porque são instruções sobre COMO manter, e não
 * sobre O QUE manter: "mesmo rosto exato" só faz sentido junto da descrição de
 * um personagem, e sozinha não descreve ninguém.
 */
const FRASE_DA_TRAVA: Record<keyof Travas, string> = {
  rosto: "exact same face, identical facial features",
  roupa: "exact same outfit and clothing",
  cenario: "same location and background",
  objetos: "same props and objects",
  estilo: "consistent visual style",
  iluminacao: "consistent lighting and color grading",
};

/**
 * Quais travas fazem sentido para cada tipo de elemento.
 *
 * "mesmo rosto" acompanhando a descrição de um CENÁRIO seria instrução sem
 * dono — o modelo tentaria pôr um rosto no lugar, que é como um prompt mal
 * montado vira uma imagem estranha sem ninguém entender por quê.
 */
const TRAVAS_DO_TIPO: Record<TipoDeElemento, (keyof Travas)[]> = {
  personagem: ["rosto", "roupa"],
  cenario: ["cenario", "iluminacao"],
  objeto: ["objetos"],
  estilo: ["estilo", "iluminacao"],
};

const ORDEM: TipoDeElemento[] = ["personagem", "objeto", "cenario", "estilo"];

/**
 * O texto de continuidade que entra no prompt de uma cena.
 *
 * A ordem é: quem, o quê, onde, como. É a ordem em que uma pessoa descreveria
 * a cena, e também a que os modelos respondem melhor — sujeito primeiro.
 *
 * `apenas` limita a quais elementos entram: uma cena que não tem o personagem
 * secundário não deve carregar a descrição dele, porque descrever alguém que
 * não está na cena é a forma mais rápida de fazer o modelo colocá-lo lá.
 */
export function promptDeContinuidade(elenco: Elenco | null | undefined, apenas?: string[]): string {
  if (!elenco) return "";
  const selecionados = apenas
    ? elenco.elementos.filter((e) => apenas.includes(e.id))
    : elenco.elementos;

  const partes: string[] = [];

  for (const tipo of ORDEM) {
    for (const elemento of selecionados.filter((e) => e.tipo === tipo)) {
      const descricao = elemento.descricao.trim();
      if (!descricao) continue;

      // As travas relevantes PARA ESTE TIPO, e só as que estão ligadas.
      const reforcos = TRAVAS_DO_TIPO[tipo]
        .filter((trava) => elenco.travas[trava])
        .map((trava) => FRASE_DA_TRAVA[trava]);

      partes.push(reforcos.length ? `${descricao} (${reforcos.join(", ")})` : descricao);
    }
  }

  const nota = (elenco.notaFixa || "").trim();
  if (nota) partes.push(nota);

  return partes.join(". ");
}

/** Pronto para colar no fim de um prompt, ou vazio quando não há nada a dizer. */
export function sufixoDeContinuidade(elenco: Elenco | null | undefined, apenas?: string[]): string {
  const texto = promptDeContinuidade(elenco, apenas);
  return texto ? `. ${texto}` : "";
}

/**
 * Copia o elenco de outro projeto (item 49 do plano: episódio seguinte).
 *
 * Ids NOVOS de propósito: dois projetos compartilhando id de elemento fariam
 * uma edição no episódio 2 mudar o episódio 1, que já foi publicado. A
 * continuidade que se quer é da APARÊNCIA, não do registro.
 */
export function importarElenco(origem: Elenco | null | undefined, novoId: () => string): Elenco {
  if (!origem) return { ...ELENCO_VAZIO };
  return {
    elementos: origem.elementos.map((e) => ({ ...e, id: novoId() })),
    travas: { ...origem.travas },
    notaFixa: origem.notaFixa,
  };
}

/**
 * O elenco está utilizável?
 *
 * Um elemento sem descrição é o caso que mais engana: ele aparece na lista, dá
 * a impressão de que a continuidade está ligada, e não entra em prompt nenhum
 * porque não há o que dizer. A tela precisa poder avisar.
 */
export function elementosSemDescricao(elenco: Elenco | null | undefined): ElementoDeContinuidade[] {
  if (!elenco) return [];
  return elenco.elementos.filter((e) => !e.descricao.trim());
}

/** Alguma coisa neste elenco chega a virar prompt? */
export function elencoAtivo(elenco: Elenco | null | undefined): boolean {
  return promptDeContinuidade(elenco).length > 0;
}

/** References follow the same scene selection as the text, without silently truncating. */
export function referenciasDeContinuidade(elenco: Elenco, apenas?: string[]): string[] {
  return [...new Set(elenco.elementos.filter((e) => !apenas || apenas.includes(e.id))
    .flatMap((e) => e.referenciaUrl ? [e.referenciaUrl] : []))];
}
