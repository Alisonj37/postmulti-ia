// Narração e marcação de palavras pelo Edge TTS.
//
// POR QUE AQUI DENTRO E NÃO NO WORKER:
//
// O Edge fala por WebSocket, com um token que o cliente calcula na hora. É
// código de Node, com dependência nativa de socket, e o container já é onde
// mora o ffmpeg. Tentar isso dentro de um Worker seria escolher o ambiente
// mais apertado para a tarefa mais chata.
//
// O QUE FAZ ISTO VALER: O TEMPO DE CADA PALAVRA.
//
// Gerar voz é metade. A outra metade é o Edge devolver, junto do áudio, em que
// segundo cada palavra é falada. É isso que separa legenda sincronizada de um
// bloco de texto parado na tela — e legenda parada é o que faz um vídeo
// parecer amador mesmo com boa imagem e boa voz.
//
// O FORMATO DA MARCAÇÃO CUSTOU DUAS TENTATIVAS ERRADAS, então fica registrado:
// não é uma linha por evento. São objetos JSON COLADOS um no outro ("}{"),
// cada um impresso em várias linhas. Quebrar por linha entrega fragmento, e
// JSON.parse de fragmento não avisa nada útil — devolve zero marcação, que se
// disfarça de "o serviço não oferece esse recurso". Por isso o leitor conta
// chaves. Offset e Duration vêm em unidades de 100 nanossegundos.

import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { lerMarcacoes, agruparLegendas } from "./edgeCaptions.mjs";

/** As vozes de pt-BR que o Edge oferece hoje, confirmadas contra o serviço. */
export const VOZES = {
  francisca: "pt-BR-FranciscaNeural",
  antonio: "pt-BR-AntonioNeural",
  thalita: "pt-BR-ThalitaMultilingualNeural",
};

export const VOZ_PADRAO = "francisca";

/** Uma frase muito longa trava o pedido sem melhorar nada. */
export const MAX_CARACTERES = 4000;

/**
 * Fala o texto e devolve o MP3 com as marcações.
 *
 * ESPERA OS DOIS FLUXOS. A metadata chega por um canal separado do áudio;
 * encerrar quando o áudio acaba corta a marcação pela metade — ou zera.
 */
/**
 * A velocidade aceita: "+15%" ou "-20%", até 50% para qualquer lado.
 *
 * Validada aqui porque vai direto para dentro do SSML. Qualquer coisa fora do
 * formato vira `null` e a voz sai na velocidade normal — melhor que um pedido
 * recusado pelo serviço.
 */
export function velocidadeValida(rate) {
  const m = /^([+-])(\d{1,2})%$/.exec(String(rate || "").trim());
  if (!m || Number(m[2]) > 50) return null;
  return `${m[1]}${Number(m[2])}%`;
}

export async function narrar(texto, vozPedida = VOZ_PADRAO, timeoutMs = 60_000, rate = null) {
  const limpo = String(texto || "").replace(/\s+/g, " ").trim().slice(0, MAX_CARACTERES);
  if (!limpo) throw new Error("Não há texto para narrar.");

  const voz = VOZES[vozPedida] || VOZES[VOZ_PADRAO];
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(voz, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
      wordBoundaryEnabled: true,
      sentenceBoundaryEnabled: false,
    });

    // Só passa opções quando há velocidade: a biblioteca mescla com os padrões,
    // e um `rate: undefined` sobrescreveria o padrão e viraria "undefined" no SSML.
    const velocidade = velocidadeValida(rate);
    const { audioStream, metadataStream } = velocidade ? tts.toStream(limpo, { rate: velocidade }) : tts.toStream(limpo);
    const pedacos = [];
    const marcacao = [];
    audioStream.on("data", (c) => pedacos.push(c));
    metadataStream?.on("data", (c) => marcacao.push(c.toString()));

    const acabou = (fluxo) =>
      fluxo
        ? new Promise((ok) => {
            fluxo.on("end", ok);
            fluxo.on("close", ok);
            fluxo.on("error", ok);
          })
        : Promise.resolve();

    await Promise.race([
      Promise.all([acabou(audioStream), acabou(metadataStream)]),
      new Promise((_, falhar) =>
        setTimeout(() => falhar(new Error(`O Edge não respondeu em ${Math.round(timeoutMs / 1000)}s.`)), timeoutMs),
      ),
    ]);

    const mp3 = Buffer.concat(pedacos);
    if (mp3.byteLength === 0) throw new Error("O Edge respondeu sem áudio.");

    const palavras = lerMarcacoes(marcacao.join(""));
    return {
      mp3,
      voz,
      palavras,
      legendas: agruparLegendas(palavras),
      // A duração sai da última palavra, e não de um ffprobe: é o número que a
      // composição precisa para encaixar as cenas, e ele já está aqui.
      segundos: palavras.length ? Number(palavras[palavras.length - 1].fim.toFixed(3)) : 0,
    };
  } finally {
    try {
      tts.close();
    } catch {
      // Fechar um socket que já caiu não é motivo para perder a narração.
    }
  }
}
