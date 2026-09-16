import { afterEach, describe, expect, it, vi } from "vitest";
import {
  audioMixStage,
  fetchPublicAudio,
  finiteAudioInputArgs,
  publicAudioUrl,
} from "../../workers/hyperframes/container/audioMix.mjs";

afterEach(() => vi.unstubAllGlobals());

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

  it("bloqueia áudio da rede privada antes de tentar baixar", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await expect(fetchPublicAudio("http://169.254.169.254/latest/meta-data"))
      .rejects.toThrow(/rede privada/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("bloqueia redirect público que tenta chegar ao localhost", async () => {
    const fetchSpy = vi.fn(async () => new Response(null, {
      status: 302,
      headers: { location: "http://127.0.0.1/faixa.mp3" },
    }));
    vi.stubGlobal("fetch", fetchSpy);
    await expect(fetchPublicAudio("https://music.example/faixa.mp3"))
      .rejects.toThrow(/rede privada/i);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("recusa protocolo local", () => {
    expect(() => publicAudioUrl("file:///etc/passwd")).toThrow(/HTTP ou HTTPS/i);
  });
});
