import { describe, it, expect } from "vitest";
import type { ClipItem } from "../components/video-editor/ClipItem";
import {
  UNKNOWN_VIDEO_DURATION_SEC,
  buildSegments,
  globalTimeOf,
  locate,
  totalDuration,
} from "../components/video-editor/sequence";

const video = (id: string, durationSec?: number): ClipItem => ({
  id,
  url: `https://cdn/${id}.mp4`,
  type: "video",
  name: id,
  durationSec,
});

const imagem = (id: string, durationSec?: number): ClipItem => ({
  id,
  url: `https://cdn/${id}.jpg`,
  type: "image",
  name: id,
  durationSec,
});

describe("buildSegments", () => {
  it("emenda os clipes um atrás do outro na régua da sequência", () => {
    const segs = buildSegments([video("a", 10), video("b", 6), video("c", 4)]);
    expect(segs.map((s) => s.offset)).toEqual([0, 10, 16]);
    expect(totalDuration(segs)).toBe(20);
  });

  it("o corte do primeiro clipe vale também na prévia", () => {
    // Se a prévia ignorasse o corte, ela mostraria um trecho que o vídeo
    // exportado não vai ter — e o usuário só descobriria depois de exportar.
    const segs = buildSegments([video("a", 10), video("b", 6)], { start: 2, end: 7 });
    expect(segs[0]).toMatchObject({ inPoint: 2, outPoint: 7, duration: 5, offset: 0 });
    expect(segs[1].offset).toBe(5);
    expect(totalDuration(segs)).toBe(11);
  });

  it("o corte não vaza para os outros clipes", () => {
    const segs = buildSegments([video("a", 10), video("b", 6)], { start: 2, end: 7 });
    expect(segs[1]).toMatchObject({ inPoint: 0, outPoint: 6 });
  });

  it("corte maior que o vídeo não inventa duração que o arquivo não tem", () => {
    const segs = buildSegments([video("a", 4)], { start: 1, end: 99 });
    expect(segs[0].outPoint).toBe(4);
  });

  it("imagem vale 3s quando ninguém escolheu", () => {
    expect(buildSegments([imagem("i")])[0].duration).toBe(3);
  });

  it("imagem com duração escolhida à mão é respeitada", () => {
    expect(buildSegments([imagem("i", 8)])[0].duration).toBe(8);
  });

  it("vídeo ainda não medido ganha um palpite em vez de sumir da prévia", () => {
    // Duração zero deixaria o segmento intocável: não daria para posicionar o
    // cursor nele nem para avançar a partir dele.
    const segs = buildSegments([video("a"), video("b", 5)]);
    expect(segs[0].duration).toBe(UNKNOWN_VIDEO_DURATION_SEC);
    expect(segs[1].offset).toBe(UNKNOWN_VIDEO_DURATION_SEC);
  });

  it("sem clipe nenhum, a sequência tem duração zero", () => {
    expect(totalDuration(buildSegments([]))).toBe(0);
  });
});

describe("locate", () => {
  const segs = buildSegments([video("a", 10), video("b", 6), video("c", 4)]);

  it("acha o clipe e o ponto dentro dele", () => {
    expect(locate(segs, 0)).toEqual({ index: 0, localTime: 0 });
    expect(locate(segs, 12)).toEqual({ index: 1, localTime: 2 });
    expect(locate(segs, 17)).toEqual({ index: 2, localTime: 1 });
  });

  it("a fronteira pertence ao clipe que começa, não ao que terminou", () => {
    expect(locate(segs, 10)).toEqual({ index: 1, localTime: 0 });
    expect(locate(segs, 16)).toEqual({ index: 2, localTime: 0 });
  });

  it("com corte, o ponto devolvido é dentro do ARQUIVO, não da sequência", () => {
    // O <video> recebe este número em currentTime; devolver o tempo da
    // sequência faria a prévia pular para o lugar errado.
    const cortados = buildSegments([video("a", 10)], { start: 4, end: 9 });
    expect(locate(cortados, 1)).toEqual({ index: 0, localTime: 5 });
  });

  it("passar do fim encosta no último quadro em vez de sumir", () => {
    expect(locate(segs, 999)).toEqual({ index: 2, localTime: 4 });
  });

  it("tempo negativo é tratado como zero", () => {
    expect(locate(segs, -5)).toEqual({ index: 0, localTime: 0 });
  });

  it("sem clipes não há onde cair", () => {
    expect(locate([], 3)).toBeNull();
  });
});

describe("globalTimeOf", () => {
  const segs = buildSegments([video("a", 10), video("b", 6)]);

  it("é o caminho de volta de locate", () => {
    expect(globalTimeOf(segs, 1, 2)).toBe(12);
    const achado = locate(segs, 12)!;
    expect(globalTimeOf(segs, achado.index, achado.localTime)).toBe(12);
  });

  it("desconta o corte do primeiro clipe", () => {
    const cortados = buildSegments([video("a", 10), video("b", 6)], { start: 4, end: 9 });
    expect(globalTimeOf(cortados, 0, 6)).toBe(2);
    expect(globalTimeOf(cortados, 1, 0)).toBe(5);
  });

  it("ponto fora do trecho é preso à borda, não extrapolado", () => {
    const cortados = buildSegments([video("a", 10)], { start: 4, end: 9 });
    expect(globalTimeOf(cortados, 0, 0)).toBe(0);
    expect(globalTimeOf(cortados, 0, 99)).toBe(5);
  });

  it("clipe que não existe não quebra a conta", () => {
    expect(globalTimeOf(segs, 7, 3)).toBe(0);
  });
});
