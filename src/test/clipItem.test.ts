import { describe, it, expect } from "vitest";
import { buildClipJoinOperations, type ClipItem } from "../components/video-editor/ClipItem";

describe("buildClipJoinOperations", () => {
  const video = (id: string, durationSec: number): ClipItem => ({
    id,
    url: `https://cdn/${id}.mp4`,
    type: "video",
    name: id,
    durationSec,
  });

  it("um clipe só não gera junção nenhuma", () => {
    expect(buildClipJoinOperations([video("a", 10)])).toEqual([]);
  });

  it("junta tudo numa operação só — é o que tira o custo quadrático", () => {
    // Encadeado, cada junção recodificava o acumulado: medido, 7 clipes de 10s
    // levavam 76s de ffmpeg contra 18s numa passada só.
    const ops = buildClipJoinOperations([video("a", 10), video("b", 10), video("c", 10)]);
    expect(ops).toHaveLength(1);
    expect(ops[0].type).toBe("concat_clips");
    expect((ops[0].clips as unknown[]).length).toBe(2);
  });

  it("sete clipes continuam sendo UMA operação", () => {
    // Era exatamente este o caso relatado: sete clipes viravam seis junções
    // encadeadas e a tela girava sem parar.
    const clips = ["a", "b", "c", "d", "e", "f", "g"].map((id) => video(id, 10));
    expect(buildClipJoinOperations(clips)).toHaveLength(1);
  });

  it("o primeiro clipe não entra na lista — ele já é a entrada do pipeline", () => {
    const ops = buildClipJoinOperations([video("a", 10), video("b", 10)]);
    expect(JSON.stringify(ops[0].clips)).not.toContain("a.mp4");
    expect(JSON.stringify(ops[0].clips)).toContain("b.mp4");
  });

  it("corte seco não manda duração de transição", () => {
    const ops = buildClipJoinOperations([video("a", 10), video("b", 10)]);
    expect(ops[0].transition).toBe("cut");
    expect(ops[0].transitionDurationSec).toBeUndefined();
  });

  it("com transição, manda a duração dela e a transição de cada junção", () => {
    const clips = [
      { ...video("a", 10), transitionToNext: "fade" as const, transitionDurationSec: 1.5 },
      { ...video("b", 8), transitionToNext: "fade" as const, transitionDurationSec: 1.5 },
      video("c", 6),
    ];
    const ops = buildClipJoinOperations(clips);
    expect(ops[0].transition).toBe("fade");
    expect(ops[0].transitionDurationSec).toBe(1.5);
    expect(ops[0].clips).toEqual([
      { url: "https://cdn/b.mp4", transition: "fade", durationSec: 8 },
      { url: "https://cdn/c.mp4", transition: "fade", durationSec: 6 },
    ]);
  });

  it("transições MISTURADAS continuam numa passada só, uma por junção", () => {
    // Voltar à cadeia encadeada só porque um par usa fade devolveria o custo
    // quadrático — um precipício escondido atrás de um seletor da tela.
    const clips = [
      { ...video("a", 10), transitionToNext: "cut" as const },
      { ...video("b", 10), transitionToNext: "fade" as const, transitionDurationSec: 1 },
      video("c", 10),
    ];
    const ops = buildClipJoinOperations(clips);
    expect(ops).toHaveLength(1);
    expect(ops[0].type).toBe("concat_clips");
    expect((ops[0].clips as { transition: string }[]).map((c) => c.transition)).toEqual(["cut", "fade"]);
  });

  it("a duração da transição vem do primeiro par que realmente tem uma", () => {
    // O valor guardado num par em "cut" não significa nada; usá-lo daria uma
    // cruzada com a duração errada.
    const clips = [
      { ...video("a", 10), transitionToNext: "cut" as const, transitionDurationSec: 9 },
      { ...video("b", 10), transitionToNext: "wipeleft" as const, transitionDurationSec: 0.5 },
      video("c", 10),
    ];
    expect(buildClipJoinOperations(clips)[0].transitionDurationSec).toBe(0.5);
  });

  it("imagem vira clipe com duração própria, com 3s de padrão", () => {
    const imagem: ClipItem = { id: "i", url: "https://cdn/i.jpg", type: "image", name: "i" };
    const ops = buildClipJoinOperations([video("a", 10), imagem]);
    expect(ops[0].clips).toEqual([
      { url: "https://cdn/i.jpg", transition: "cut", isImage: true, imageDurationSec: 3 },
    ]);
  });

  it("duração de imagem escolhida à mão é respeitada", () => {
    const imagem: ClipItem = { id: "i", url: "https://cdn/i.jpg", type: "image", name: "i", durationSec: 7 };
    const ops = buildClipJoinOperations([video("a", 10), imagem]);
    expect((ops[0].clips as { imageDurationSec: number }[])[0].imageDurationSec).toBe(7);
  });
});
