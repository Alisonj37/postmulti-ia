// Leitura da marcação de palavras do Edge TTS, e o corte dela em legendas.
//
// SEM DEPENDÊNCIA NENHUMA, DE PROPÓSITO. Isto é a parte que erra: o formato da
// marcação me custou duas tentativas erradas, e quero poder testá-la pela
// suíte do aplicativo, que não tem o cliente do Edge instalado. A conversa com
// o serviço mora em edgeTts.mjs, que importa daqui.
//
// O FORMATO, REGISTRADO PARA NÃO SE PERDER: não é uma linha por evento. São
// objetos JSON COLADOS um no outro ("}{"), cada um impresso em várias linhas.
// Quebrar por linha entrega fragmento, e JSON.parse de fragmento não avisa
// nada útil — devolve zero marcação, que se disfarça de "o serviço não tem
// esse recurso". Por isso o leitor conta chaves. Offset e Duration vêm em
// unidades de 100 nanossegundos.

const TICKS_POR_SEGUNDO = 1e7;

/**
 * Separa objetos JSON colados, respeitando texto entre aspas.
 *
 * Exportado porque é a única parte que dá para testar sem rede — e é
 * exatamente a parte onde eu errei duas vezes.
 */
export function separarObjetosJson(bruto) {
  const objetos = [];
  let nivel = 0;
  let inicio = -1;
  let dentroDeTexto = false;
  let escapado = false;

  for (let i = 0; i < bruto.length; i++) {
    const ch = bruto[i];
    if (dentroDeTexto) {
      if (escapado) escapado = false;
      else if (ch === "\\") escapado = true;
      else if (ch === '"') dentroDeTexto = false;
      continue;
    }
    if (ch === '"') {
      dentroDeTexto = true;
      continue;
    }
    if (ch === "{") {
      if (nivel === 0) inicio = i;
      nivel++;
    } else if (ch === "}") {
      nivel--;
      if (nivel === 0 && inicio >= 0) {
        objetos.push(bruto.slice(inicio, i + 1));
        inicio = -1;
      }
    }
  }
  return objetos;
}

/** Extrai as palavras e seus tempos, em segundos. */
export function lerMarcacoes(bruto) {
  const palavras = [];
  for (const texto of separarObjetosJson(bruto)) {
    let objeto;
    try {
      objeto = JSON.parse(texto);
    } catch {
      continue;
    }
    for (const item of objeto.Metadata || []) {
      if (item.Type !== "WordBoundary") continue;
      const inicio = Number(item.Data?.Offset || 0) / TICKS_POR_SEGUNDO;
      const duracao = Number(item.Data?.Duration || 0) / TICKS_POR_SEGUNDO;
      const palavra = item.Data?.text?.Text ?? "";
      if (!palavra) continue;
      palavras.push({ palavra, inicio, fim: inicio + duracao });
    }
  }
  return palavras;
}

/**
 * Agrupa palavras em legendas curtas.
 *
 * Palavra por palavra pisca e cansa; a frase inteira não cabe na tela de um
 * celular. Blocos curtos, cortados também na pontuação, é o que legenda de
 * vídeo vertical usa.
 */
export function agruparLegendas(palavras, maxPalavras = 4) {
  const blocos = [];
  let atual = [];
  for (const p of palavras) {
    atual.push(p);
    const terminaFrase = /[.!?…,;:]$/.test(p.palavra);
    if (atual.length >= maxPalavras || terminaFrase) {
      blocos.push(atual);
      atual = [];
    }
  }
  if (atual.length) blocos.push(atual);

  return blocos.map((bloco) => ({
    texto: bloco.map((p) => p.palavra).join(" ").replace(/\s+([.,!?;:…])/g, "$1"),
    inicio: bloco[0].inicio,
    fim: bloco[bloco.length - 1].fim,
  }));
}
