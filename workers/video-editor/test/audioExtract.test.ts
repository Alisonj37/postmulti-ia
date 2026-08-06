import { describe, it, expect } from "vitest";
import { audioExtractArgs, WHISPER_MAX_BYTES, NO_AUDIO_MESSAGE } from "../src/audioExtract";

// A extração roda no Container justamente para tirar a transcrição de dentro
// da Pages Function, onde ela estourava o limite da Cloudflare e deixava o
// job travado para sempre. O formato importa: 16 kHz mono mantém o arquivo
// bem abaixo do teto de 25 MB do Whisper para vídeos longos.

describe("audioExtractArgs", () => {
  it("extrai só o áudio, em mono 16 kHz (formato que o Whisper usa internamente)", () => {
    expect(audioExtractArgs("/tmp/in.mp4", "/tmp/out.mp3")).toEqual([
      "-y",
      "-i", "/tmp/in.mp4",
      "-vn",
      "-acodec", "libmp3lame",
      "-ar", "16000",
      "-ac", "1",
      "-b:a", "64k",
      "/tmp/out.mp3",
    ]);
  });

  it("descarta o vídeo (-vn) para não gastar tempo recodificando imagem", () => {
    expect(audioExtractArgs("/tmp/in.mp4", "/tmp/out.mp3")).toContain("-vn");
  });
});

describe("WHISPER_MAX_BYTES", () => {
  it("é o limite real de 25 MB da API", () => {
    expect(WHISPER_MAX_BYTES).toBe(25 * 1024 * 1024);
  });

  it("a 64 kbps, o limite cobre quase uma hora de áudio (~54 min)", () => {
    const bytesPerSecond = 64_000 / 8;
    const minutes = WHISPER_MAX_BYTES / bytesPerSecond / 60;
    expect(minutes).toBeGreaterThan(50);
    expect(minutes).toBeLessThan(60);
  });
});

describe("NO_AUDIO_MESSAGE", () => {
  it("explica o que fazer em vez de só dizer que falhou", () => {
    expect(NO_AUDIO_MESSAGE).toMatch(/não tem faixa de áudio/);
    expect(NO_AUDIO_MESSAGE).toMatch(/legenda automática|vídeo com áudio/);
  });
});
