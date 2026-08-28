import { describe, it, expect } from "vitest";
import { audioExtractArgs, WHISPER_MAX_BYTES, NO_AUDIO_MESSAGE, parseWhisperWords, parseWhisperTranscription } from "../src/audioExtract";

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

describe("parseWhisperWords", () => {
  it("mapeia a resposta verbose_json do Whisper para a lista de palavras", () => {
    const data = { words: [{ word: "Olá", start: 0, end: 0.4 }, { word: "mundo", start: 0.4, end: 0.9 }] };
    expect(parseWhisperWords(data)).toEqual([
      { word: "Olá", start: 0, end: 0.4 },
      { word: "mundo", start: 0.4, end: 0.9 },
    ]);
  });

  it("devolve lista vazia quando não há campo words (fala não detectada)", () => {
    expect(parseWhisperWords({ text: "" })).toEqual([]);
    expect(parseWhisperWords({})).toEqual([]);
    expect(parseWhisperWords(null)).toEqual([]);
  });

  // Um NaN aqui vira timestamp inválido no .ass e o libass ignora a linha em
  // silêncio — a legenda "sumiria" sem nenhum erro para investigar.
  it("descarta palavras com tempo ausente ou inválido em vez de gerar NaN no .ass", () => {
    const data = {
      words: [
        { word: "boa", start: 0, end: 0.3 },
        { word: "quebrada", start: null, end: 1 },
        { word: "semFim", start: 1 },
        { word: "invertida", start: 2, end: 1 },
        { word: "", start: 3, end: 4 },
      ],
    };
    expect(parseWhisperWords(data)).toEqual([{ word: "boa", start: 0, end: 0.3 }]);
  });
});

describe("parseWhisperTranscription", () => {
  // Antes esses campos eram descartados: o Container só guardava `words`
  // para queimar a legenda, e quem chamava add_subtitles_to_video nunca via
  // o texto completo dito no vídeo — mesmo com Whisper funcionando.
  it("lê texto, idioma e nº de trechos da mesma resposta verbose_json", () => {
    const data = {
      text: "Olá mundo, tudo bem?",
      language: "portuguese",
      segments: [{ text: "Olá mundo," }, { text: "tudo bem?" }],
      words: [{ word: "Olá", start: 0, end: 0.4 }],
    };
    expect(parseWhisperTranscription(data)).toEqual({
      language: "portuguese",
      transcript: "Olá mundo, tudo bem?",
      segmentCount: 2,
    });
  });

  it("devolve valores neutros quando os campos não vêm (não inventa idioma/segmentos)", () => {
    expect(parseWhisperTranscription({})).toEqual({ language: "", transcript: "", segmentCount: 0 });
    expect(parseWhisperTranscription(null)).toEqual({ language: "", transcript: "", segmentCount: 0 });
  });

  it("apara espaço em volta do texto", () => {
    expect(parseWhisperTranscription({ text: "  com espaço  " }).transcript).toBe("com espaço");
  });
});
