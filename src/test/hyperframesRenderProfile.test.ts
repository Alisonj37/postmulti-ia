import { describe, expect, it } from "vitest";
import {
  duracaoDaComposicao,
  finalizeArgs,
  hyperframesArgs,
  instanteDaCapa,
  workersParaRender,
  parseFfprobe,
  probeWarnings,
  resolveRenderProfile,
} from "../../workers/hyperframes/container/renderProfile.mjs";
import { renderProbeFromHeaders } from "../../workers/hyperframes/src/types";
import { buildComposition } from "../../cf-shared/hyperframesTemplates";

describe("perfil de render HyperFrames", () => {
  it("isola Draft em 720x1280, 24fps e qualidade reduzida", () => {
    const profile = resolveRenderProfile("draft", 1080, 1920, 30);
    expect(profile).toMatchObject({
      name: "draft",
      width: 720,
      height: 1280,
      fps: 24,
      crf: 28,
      audioBitrate: "128k",
    });

    const args = finalizeArgs(profile, "raw.mp4", "out.mp4");
    expect(args.join(" ")).toContain("scale=720:1280");
    expect(args).toContain("yuv420p");
  });

  it("fixa Final em libx264/medium/CRF 18 sem herdar Draft", () => {
    const profile = resolveRenderProfile("high", 1080, 1920, 30);
    expect(profile).toMatchObject({
      name: "final",
      hyperframesQuality: "standard",
      width: 1080,
      height: 1920,
      fps: 30,
      crf: 18,
      preset: "medium",
      audioBitrate: "160k",
      audioSampleRate: 48000,
    });

    const args = hyperframesArgs(profile, "raw.mp4");
    expect(args).toEqual(expect.arrayContaining(["-q", "standard", "--crf", "18"]));

    const final = finalizeArgs(profile, "raw.mp4", "out.mp4");
    expect(final).toEqual(expect.arrayContaining(["-nostdin", "-c:v", "copy", "-an", "+faststart"]));
    expect(final.join(" ")).not.toContain("-c:a");
    expect(final.join(" ")).not.toContain("scale=720:1280");
  });
});

describe("ffprobe automático", () => {
  const raw = {
    streams: [
      {
        codec_type: "video",
        codec_name: "h264",
        width: 1080,
        height: 1920,
        pix_fmt: "yuv420p",
        avg_frame_rate: "30/1",
        bit_rate: "9000000",
      },
      { codec_type: "audio", codec_name: "aac", bit_rate: "192000", sample_rate: "48000" },
    ],
    format: { duration: "10.000000", size: "11500000", bit_rate: "9200000" },
  };

  it("registra todos os campos exigidos", () => {
    const probe = parseFfprobe(raw);
    expect(probe).toEqual({
      duration: 10,
      width: 1080,
      height: 1920,
      fps: 30,
      videoCodec: "h264",
      pixelFormat: "yuv420p",
      videoBitrate: 9_000_000,
      audioCodec: "aac",
      audioBitrate: 192_000,
      audioSampleRate: 48_000,
      fileSize: 11_500_000,
      hasAudio: true,
    });
    expect(probeWarnings(resolveRenderProfile("high", 1080, 1920, 30), probe)).toEqual([]);
  });

  it("leva a medição do Container ao status do job sem carregar o vídeo em memória", () => {
    const headers = new Headers({
      "x-render-duration": "10",
      "x-render-width": "1080",
      "x-render-height": "1920",
      "x-render-fps": "30",
      "x-render-videocodec": "h264",
      "x-render-pixelformat": "yuv420p",
      "x-render-videobitrate": "9000000",
      "x-render-audiocodec": "aac",
      "x-render-audiobitrate": "192000",
      "x-render-audiosamplerate": "48000",
      "x-render-filesize": "11500000",
      "x-render-hasaudio": "true",
    });
    expect(renderProbeFromHeaders(headers)).toMatchObject({ duration: 10, videoCodec: "h264", hasAudio: true });
  });

  it("avisa quando o AAC Final medido fica fora de 128-192 kbps", () => {
    const baixo = parseFfprobe({
      ...raw,
      streams: [raw.streams[0], { ...raw.streams[1], bit_rate: "110000" }],
    });
    expect(probeWarnings(resolveRenderProfile("high", 1080, 1920, 30), baixo)).toContain(
      "bitrate de áudio obtido 110000; esperado entre 128000 e 192000",
    );
  });

  it("vídeo acima de 15 s renderiza com dois navegadores na primeira tentativa", () => {
    const profile = resolveRenderProfile("high", 1080, 1920, 30);
    expect(workersParaRender(0, 30)).toBe(2);
    expect(hyperframesArgs(profile, "raw.mp4", workersParaRender(0, 30))).toEqual(
      expect.arrayContaining(["--workers", "2"]),
    );
  });

  it("vídeo curto e nova tentativa ficam no navegador único do modo de pouca memória", () => {
    const profile = resolveRenderProfile("high", 1080, 1920, 30);
    expect(workersParaRender(0, 15)).toBeNull();
    expect(workersParaRender(1, 60)).toBeNull();
    expect(hyperframesArgs(profile, "raw.mp4", workersParaRender(1, 60))).not.toContain("--workers");
  });

  it("lê a duração do elemento raiz da composição, não de um clipe", () => {
    const html = '<div class="clip" data-duration="3"></div><div id="root" data-composition-id="main" data-width="1080" data-duration="24.5">';
    expect(duracaoDaComposicao(html)).toBe(24.5);
    expect(duracaoDaComposicao("<div></div>")).toBe(0);
    const real = buildComposition("news-vertical-v1", { title: "Tema", width: 1080, height: 1920, durationSeconds: 22 });
    expect(duracaoDaComposicao(real)).toBe(22);
  });

  it("a capa sai depois das animações de entrada e dentro de vídeos curtos", () => {
    expect(instanteDaCapa(30)).toBe(2);
    expect(instanteDaCapa(4)).toBe(1.2);
    expect(instanteDaCapa(null)).toBe(1);
  });
});
