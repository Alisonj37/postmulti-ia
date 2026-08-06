import { describe, it, expect } from "vitest";
import { probeStreamsArgs, parseStreamInfo, needsNormalization, normalizeClipArgs, type StreamInfo } from "../src/normalize";

// Cobertura do bug real "não consegue juntar clipes": concat/xfade exigem
// parâmetros idênticos entre as entradas, e o caso mais comum de falha é um
// clipe SEM faixa de áudio (o [1:a] do filtergraph aponta pra um stream
// inexistente e o ffmpeg aborta antes de produzir qualquer coisa).

const target: StreamInfo = {
  width: 1080, height: 1920, fps: 30, pixFmt: "yuv420p", hasAudio: true, sampleRate: 44100, channels: 2,
};

function probeJson(streams: Record<string, unknown>[]): string {
  return JSON.stringify({ streams });
}

describe("probeStreamsArgs", () => {
  it("pede vídeo e áudio numa única chamada, em JSON", () => {
    expect(probeStreamsArgs("/tmp/a.mp4")).toEqual([
      "-v", "error",
      "-show_entries", "stream=codec_type,width,height,r_frame_rate,pix_fmt,sample_rate,channels",
      "-of", "json",
      "/tmp/a.mp4",
    ]);
  });
});

describe("parseStreamInfo", () => {
  it("lê resolução, fps fracionário, pixel format e áudio", () => {
    const info = parseStreamInfo(
      probeJson([
        { codec_type: "video", width: 1280, height: 720, r_frame_rate: "30000/1001", pix_fmt: "yuv420p" },
        { codec_type: "audio", sample_rate: "48000", channels: 2 },
      ]),
    );
    expect(info.width).toBe(1280);
    expect(info.height).toBe(720);
    expect(info.fps).toBeCloseTo(29.97, 2);
    expect(info.hasAudio).toBe(true);
    expect(info.sampleRate).toBe(48000);
  });

  it("marca hasAudio=false quando o arquivo não tem faixa de áudio", () => {
    const info = parseStreamInfo(probeJson([{ codec_type: "video", width: 640, height: 480, r_frame_rate: "25/1", pix_fmt: "yuv420p" }]));
    expect(info.hasAudio).toBe(false);
  });

  it("cai para 30fps quando o r_frame_rate é inválido (0/0 em alguns arquivos)", () => {
    const info = parseStreamInfo(probeJson([{ codec_type: "video", width: 640, height: 480, r_frame_rate: "0/0", pix_fmt: "yuv420p" }]));
    expect(info.fps).toBe(30);
  });

  it("erra claro quando não há faixa de vídeo nenhuma", () => {
    expect(() => parseStreamInfo(probeJson([{ codec_type: "audio", sample_rate: "44100", channels: 2 }]))).toThrow(/não tem faixa de vídeo/);
  });

  it("erra claro quando o ffprobe não devolveu JSON", () => {
    expect(() => parseStreamInfo("moov atom not found")).toThrow(/não é JSON/);
  });
});

describe("needsNormalization", () => {
  it("não normaliza quando o clipe já casa em tudo", () => {
    expect(needsNormalization(target, { ...target })).toBe(false);
  });

  it("normaliza quando a resolução difere", () => {
    expect(needsNormalization(target, { ...target, width: 720, height: 1280 })).toBe(true);
  });

  it("normaliza quando o frame rate difere", () => {
    expect(needsNormalization(target, { ...target, fps: 24 })).toBe(true);
  });

  it("tolera diferença de fps insignificante (arredondamento de 29.97)", () => {
    expect(needsNormalization(target, { ...target, fps: 30.001 })).toBe(false);
  });

  it("normaliza quando o pixel format difere", () => {
    expect(needsNormalization(target, { ...target, pixFmt: "yuv444p" })).toBe(true);
  });

  it("normaliza quando o clipe não tem áudio — a causa mais comum da união falhar", () => {
    expect(needsNormalization(target, { ...target, hasAudio: false })).toBe(true);
  });

  it("normaliza quando o sample rate ou o número de canais difere", () => {
    expect(needsNormalization(target, { ...target, sampleRate: 48000 })).toBe(true);
    expect(needsNormalization(target, { ...target, channels: 1 })).toBe(true);
  });
});

describe("normalizeClipArgs", () => {
  it("escala com letterbox (não estica), fixa SAR, fps, pixel format e timebase", () => {
    const args = normalizeClipArgs("/tmp/in.mp4", "/tmp/out.mp4", target, { ...target, width: 640, height: 480 });
    const vf = args[args.indexOf("-vf") + 1];
    expect(vf).toBe("scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p");
    expect(args).toContain("-video_track_timescale");
    expect(args[args.indexOf("-video_track_timescale") + 1]).toBe("90000");
  });

  it("injeta trilha silenciosa e mapeia dela quando o clipe não tem áudio", () => {
    const args = normalizeClipArgs("/tmp/in.mp4", "/tmp/out.mp4", target, { ...target, hasAudio: false });
    expect(args).toContain("anullsrc=channel_layout=stereo:sample_rate=44100");
    // O áudio tem que vir da SEGUNDA entrada (o anullsrc), não da primeira.
    expect(args[args.lastIndexOf("-map") + 1]).toBe("1:a:0");
    // Sem -shortest, o anullsrc (infinito) faria o clipe nunca terminar.
    expect(args).toContain("-shortest");
  });

  it("usa o áudio do próprio clipe quando ele existe, sem anullsrc nem -shortest", () => {
    const args = normalizeClipArgs("/tmp/in.mp4", "/tmp/out.mp4", target, { ...target, width: 640 });
    expect(args.join(" ")).not.toContain("anullsrc");
    expect(args[args.lastIndexOf("-map") + 1]).toBe("0:a:0");
    expect(args).not.toContain("-shortest");
  });

  it("respeita layout mono quando o alvo é mono", () => {
    const monoTarget = { ...target, channels: 1 };
    const args = normalizeClipArgs("/tmp/in.mp4", "/tmp/out.mp4", monoTarget, { ...monoTarget, hasAudio: false });
    expect(args).toContain("anullsrc=channel_layout=mono:sample_rate=44100");
    expect(args[args.indexOf("-ac") + 1]).toBe("1");
  });

  it("o arquivo de saída é sempre o último argumento", () => {
    const args = normalizeClipArgs("/tmp/in.mp4", "/tmp/out.mp4", target, { ...target, hasAudio: false });
    expect(args[args.length - 1]).toBe("/tmp/out.mp4");
  });
});
