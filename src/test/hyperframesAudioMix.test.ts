import { describe, expect, it } from "vitest";
import {
  audioMixStage,
  finiteAudioInputArgs,
} from "../../workers/hyperframes/container/audioMix.mjs";

describe("mixagem de áudio do HyperFrames", () => {
  it("limita a entrada em loop antes do -i para ela nunca ser infinita", () => {
    expect(finiteAudioInputArgs({ duration: 14.1, loop: true }, "/tmp/music.wav")).toEqual([
      "-stream_loop",
      "-1",
      "-t",
      "14.100",
      "-i",
      "/tmp/music.wav",
    ]);
  });

  it("também limita narração sem loop", () => {
    expect(finiteAudioInputArgs({ duration: 9.876, loop: false }, "/tmp/voice.mp3")).toEqual([
      "-t",
      "9.876",
      "-i",
      "/tmp/voice.mp3",
    ]);
  });

  it("recusa duração inválida em vez de abrir uma entrada sem fim", () => {
    expect(() => finiteAudioInputArgs({ duration: 0, loop: true }, "/tmp/music.wav")).toThrow(
      "duração finita",
    );
  });

  it("mostra a etapa correspondente às faixas realmente enviadas", () => {
    expect(audioMixStage([{ kind: "narration" }])).toBe("adicionando narração");
    expect(audioMixStage([{ kind: "music" }])).toBe("adicionando música");
    expect(audioMixStage([{ kind: "narration" }, { kind: "music" }])).toBe(
      "mixando narração e música",
    );
  });
});
