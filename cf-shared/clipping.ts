// AI Clipping: achar, dentro de um vídeo longo, os trechos que viram Shorts.
//
// ─────────────────────────────────────────────────────────────────────────────
// SOBRE O NOME "SCORE DE VIRALIDADE", QUE O PLANO USA E ESTE ARQUIVO NÃO USA
// ─────────────────────────────────────────────────────────────────────────────
//
// Ninguém prevê viralidade a partir de uma transcrição. O que decide se um
// Short viraliza é o algoritmo da plataforma, o histórico do canal, o horário,
// a capa e a sorte — nada disso está no texto do que foi falado.
//
// Prometer "score de viralidade" seria vender adivinhação: a pessoa escolheria
// o trecho de nota 92 em vez do de nota 78 acreditando que a diferença
// significa alguma coisa, e não significa.
//
// O que DÁ para calcular do texto é outra coisa, e é útil: se o trecho FUNCIONA
// SOZINHO. Um clipe que começa no meio de uma frase, termina antes da conclusão
// ou tem dez segundos de silêncio no meio já nasce ruim, independentemente de
// algoritmo. É isso que a pontuação aqui mede — e é por isso que ela se chama
// "aproveitamento", não "viralidade".
//
// Cada componente da nota é explícito e testado. Uma nota que ninguém consegue
// explicar é uma nota em que ninguém deveria confiar.

import type { WordTimestamp } from "./subtitles";

/** Um trecho candidato a virar Short. */
export interface Clipe {
  inicio: number;
  fim: number;
  /** O texto falado no trecho. */
  texto: string;
  segundos: number;
  /** 0 a 100. Ver o cabeçalho: mede aproveitamento, não viralidade. */
  pontuacao: number;
  /** O que somou e o que tirou — para a tela poder explicar a nota. */
  motivos: string[];
}

export interface OpcoesDeCorte {
  /** Duração mínima de um Short utilizável. */
  minSegundos?: number;
  /** Duração máxima. Acima disto as plataformas cortam ou o público sai. */
  maxSegundos?: number;
  /** Quantos clipes devolver. */
  quantos?: number;
}

const PADRAO = { minSegundos: 15, maxSegundos: 60, quantos: 5 };

/**
 * Fim de frase.
 *
 * É o critério mais importante do arquivo inteiro: um clipe que começa no meio
 * de uma frase soa como erro já no primeiro segundo, e nenhuma legenda bonita
 * conserta isso.
 */
const FIM_DE_FRASE = /[.!?…]["'”’)]?$/;

/**
 * Aberturas que seguram quem está passando o dedo.
 *
 * Pergunta, número, negação forte e chamada direta. Não é ciência — é o
 * repertório que qualquer editor de Shorts usa, e serve para desempatar entre
 * trechos igualmente bem cortados.
 */
const GANCHOS = [
  /^(o que|por que|por quê|como|quando|quanto|qual|quem|será que|você sabia)/i,
  /^(what|why|how|when|who|which|did you know)/i,
  /^\d/,
  /^(nunca|sempre|ninguém|todo mundo|pare|atenção|olha|escuta|repara)/i,
  /^(never|always|nobody|everyone|stop|listen|look)/i,
];

const PALAVRAS_FORTES =
  /\b(segredo|erro|nunca|sempre|grátis|de graça|melhor|pior|ninguém|verdade|mentira|cuidado|atenção|secret|mistake|never|always|free|best|worst|nobody|truth|careful)\b/i;

const norm = (n: number) => Math.round(n * 100) / 100;

/**
 * Os pontos onde é seguro cortar.
 *
 * Só fins de frase. Cortar em qualquer palavra daria muito mais candidatos e
 * clipes piores — e mais opções ruins não é melhor que menos opções boas.
 */
function fronteiras(palavras: WordTimestamp[]): number[] {
  const pontos: number[] = [];
  palavras.forEach((palavra, i) => {
    if (FIM_DE_FRASE.test(palavra.word)) pontos.push(i);
  });
  return pontos;
}

/**
 * A nota de um trecho, e o porquê dela.
 *
 * Componentes, todos observáveis no texto:
 *
 *   +  abre com gancho              até +18
 *   +  termina em frase completa        +20  (o mais importante)
 *   +  ritmo de fala saudável       até +22
 *   +  palavra forte no meio            +10
 *   +  duração na faixa boa          até +30
 *   −  silêncio longo no meio        até −25
 *
 * Os pesos são um julgamento editorial, não uma medição — mas são explícitos,
 * e é isso que separa um critério de um palpite.
 */
function pontuar(texto: string, palavras: WordTimestamp[], segundos: number, opcoes: Required<OpcoesDeCorte>): {
  pontuacao: number;
  motivos: string[];
} {
  const motivos: string[] = [];
  let nota = 0;

  if (GANCHOS.some((padrao) => padrao.test(texto.trim()))) {
    nota += 18;
    motivos.push("gancho");
  }

  if (FIM_DE_FRASE.test(texto.trim())) {
    nota += 20;
    motivos.push("frase-completa");
  }

  // Ritmo: 2 a 4 palavras por segundo é conversa normal. Menos é arrastado ou
  // cheio de pausa; muito mais é atropelado e a legenda não acompanha.
  const porSegundo = segundos > 0 ? palavras.length / segundos : 0;
  if (porSegundo >= 2 && porSegundo <= 4) {
    nota += 22;
    motivos.push("ritmo-bom");
  } else if (porSegundo >= 1.4 && porSegundo < 2) {
    nota += 10;
  }

  if (PALAVRAS_FORTES.test(texto)) {
    nota += 10;
    motivos.push("palavra-forte");
  }

  // Duração: o meio da faixa vale mais que as pontas.
  const meio = (opcoes.minSegundos + opcoes.maxSegundos) / 2;
  const distancia = Math.abs(segundos - meio) / (opcoes.maxSegundos - opcoes.minSegundos || 1);
  nota += Math.max(0, 30 - distancia * 40);

  // Silêncio: o buraco entre duas palavras consecutivas. É o defeito que mais
  // faz um clipe automático parecer quebrado.
  let maiorBuraco = 0;
  for (let i = 1; i < palavras.length; i++) {
    maiorBuraco = Math.max(maiorBuraco, palavras[i].start - palavras[i - 1].end);
  }
  if (maiorBuraco > 2) {
    nota -= Math.min(25, (maiorBuraco - 2) * 10);
    motivos.push("silencio-longo");
  }

  return { pontuacao: Math.max(0, Math.min(100, Math.round(nota))), motivos };
}

/**
 * Todos os trechos que começam e terminam em fim de frase e cabem na faixa.
 *
 * Devolve ordenado por nota. Pode devolver trechos que se sobrepõem — quem
 * escolhe os finais é `melhoresClipes`.
 */
export function candidatosDeClipe(palavras: WordTimestamp[], opcoes: OpcoesDeCorte = {}): Clipe[] {
  const conf = { ...PADRAO, ...opcoes } as Required<OpcoesDeCorte>;
  if (!Array.isArray(palavras) || palavras.length === 0) return [];

  // Um clipe pode começar na primeira palavra, ou logo depois de um ponto.
  const fins = fronteiras(palavras);
  const inicios = [0, ...fins.map((i) => i + 1)].filter((i) => i < palavras.length);

  const clipes: Clipe[] = [];
  for (const inicio of inicios) {
    for (const fim of fins) {
      if (fim < inicio) continue;
      const segundos = palavras[fim].end - palavras[inicio].start;
      if (segundos < conf.minSegundos) continue;
      if (segundos > conf.maxSegundos) break;

      const trecho = palavras.slice(inicio, fim + 1);
      const texto = trecho.map((p) => p.word).join(" ");
      const { pontuacao, motivos } = pontuar(texto, trecho, segundos, conf);
      clipes.push({
        inicio: norm(palavras[inicio].start),
        fim: norm(palavras[fim].end),
        texto,
        segundos: norm(segundos),
        pontuacao,
        motivos,
      });
    }
  }

  return clipes.sort((a, b) => b.pontuacao - a.pontuacao);
}

/**
 * Os melhores clipes que NÃO se sobrepõem.
 *
 * A sobreposição importa: cinco clipes do mesmo minuto do vídeo são cinco
 * Shorts quase iguais, e publicar isso é a maneira mais rápida de a plataforma
 * tratar o canal como repetitivo. Melhor devolver três trechos diferentes do
 * que cinco variações do mesmo.
 */
export function melhoresClipes(palavras: WordTimestamp[], opcoes: OpcoesDeCorte = {}): Clipe[] {
  const conf = { ...PADRAO, ...opcoes } as Required<OpcoesDeCorte>;
  const escolhidos: Clipe[] = [];

  for (const clipe of candidatosDeClipe(palavras, opcoes)) {
    if (escolhidos.length >= conf.quantos) break;
    const colide = escolhidos.some((j) => clipe.inicio < j.fim && clipe.fim > j.inicio);
    if (!colide) escolhidos.push(clipe);
  }

  // Em ordem de tempo: é assim que a pessoa vai revisar, acompanhando o vídeo.
  return escolhidos.sort((a, b) => a.inicio - b.inicio);
}

/**
 * Por que não saiu clipe nenhum.
 *
 * Uma lista vazia sem explicação faz a pessoa clicar de novo achando que
 * travou. Os dois casos reais são bem diferentes: vídeo curto demais não tem
 * conserto pelo botão; transcrição sem pontuação tem — dá para baixar o
 * mínimo, ou usar outro serviço de transcrição.
 */
export function motivoDeNaoTerClipe(
  palavras: WordTimestamp[],
  opcoes: OpcoesDeCorte = {},
): "sem-transcricao" | "video-curto" | "sem-pontuacao" | null {
  const conf = { ...PADRAO, ...opcoes } as Required<OpcoesDeCorte>;
  if (!Array.isArray(palavras) || palavras.length === 0) return "sem-transcricao";

  const total = palavras[palavras.length - 1].end - palavras[0].start;
  if (total < conf.minSegundos) return "video-curto";
  if (fronteiras(palavras).length === 0) return "sem-pontuacao";
  return candidatosDeClipe(palavras, opcoes).length === 0 ? "video-curto" : null;
}
