// A régua de tempo da sequência inteira de clipes.
//
// POR QUE ISTO EXISTE:
//
// Juntar clipes era uma ENCOMENDA: montava a lista, apertava "rodar edição",
// esperava o ffmpeg e só então via o resultado. Num editor de verdade, juntar
// é o próprio ato de colocar o clipe na fila — a prévia já toca tudo emendado,
// e o ffmpeg só entra na hora de exportar o arquivo final.
//
// Para o navegador tocar N arquivos como se fossem um só, é preciso saber onde
// cada um começa e termina no tempo da sequência. É só isso que este módulo
// faz — e faz sem tocar em nada, para poder ser testado sozinho.

import type { ClipItem } from "./ClipItem";
import { DEFAULT_IMAGE_DURATION_SEC } from "./ClipItem";

export interface Segment {
  clipId: string;
  index: number;
  url: string;
  type: "video" | "image";
  /** Onde, DENTRO do arquivo, este trecho começa e termina (o corte do clipe). */
  inPoint: number;
  outPoint: number;
  /** Onde este trecho começa na régua da sequência inteira. */
  offset: number;
  duration: number;
}

/**
 * A duração usada quando um vídeo ainda não foi medido.
 *
 * Não é zero de propósito: um segmento de duração zero é intocável — não dá
 * para posicionar o cursor nele nem para avançar a partir dele, e o clipe
 * sumiria da prévia até o navegador terminar de ler o arquivo. Um palpite de
 * alguns segundos mantém o clipe presente e é corrigido assim que o
 * `loadedmetadata` chega.
 */
export const UNKNOWN_VIDEO_DURATION_SEC = 5;

export function buildSegments(clips: ClipItem[], firstClipRange?: { start: number; end: number }): Segment[] {
  const segments: Segment[] = [];
  let offset = 0;

  clips.forEach((clip, index) => {
    let inPoint = 0;
    let outPoint: number;

    if (clip.type === "image") {
      outPoint = clip.durationSec && clip.durationSec > 0 ? clip.durationSec : DEFAULT_IMAGE_DURATION_SEC;
    } else {
      const full = clip.durationSec && clip.durationSec > 0 ? clip.durationSec : UNKNOWN_VIDEO_DURATION_SEC;
      outPoint = full;
      // O corte só existe para o primeiro clipe — é o único com alças na
      // timeline. Ignorar isso aqui faria a prévia mostrar um pedaço que o
      // vídeo exportado não vai ter.
      if (index === 0 && firstClipRange && firstClipRange.end > firstClipRange.start) {
        inPoint = Math.max(0, firstClipRange.start);
        outPoint = Math.min(full, firstClipRange.end);
      }
    }

    const duration = Math.max(0, outPoint - inPoint);
    segments.push({ clipId: clip.id, index, url: clip.url, type: clip.type, inPoint, outPoint, offset, duration });
    offset += duration;
  });

  return segments;
}

export function totalDuration(segments: Segment[]): number {
  return segments.reduce((sum, s) => sum + s.duration, 0);
}

/**
 * Em que clipe cai um instante da sequência, e em que ponto DO ARQUIVO.
 *
 * Devolve null só quando não há clipe nenhum. Um instante além do fim cai no
 * último quadro do último clipe em vez de virar null: quem chama está mexendo
 * um cursor, e um cursor que some ao chegar na borda é pior do que um cursor
 * que encosta nela.
 */
export function locate(segments: Segment[], globalTime: number): { index: number; localTime: number } | null {
  if (segments.length === 0) return null;
  const t = Math.max(0, globalTime);

  for (const s of segments) {
    if (t < s.offset + s.duration) {
      return { index: s.index, localTime: s.inPoint + (t - s.offset) };
    }
  }

  const last = segments[segments.length - 1];
  return { index: last.index, localTime: last.outPoint };
}

/** O caminho de volta: um ponto dentro de um clipe vira instante da sequência. */
export function globalTimeOf(segments: Segment[], index: number, localTime: number): number {
  const s = segments.find((x) => x.index === index);
  if (!s) return 0;
  const dentro = Math.min(Math.max(localTime, s.inPoint), s.outPoint);
  return s.offset + (dentro - s.inPoint);
}
