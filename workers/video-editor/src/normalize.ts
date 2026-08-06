// Por que este módulo existe: os filtros `concat` e `xfade` do ffmpeg NÃO
// aceitam entradas com parâmetros diferentes. Se dois clipes divergem em
// largura/altura, pixel format, SAR, frame rate ou timebase, o filtro falha
// (ou pior, produz vídeo corrompido); e se um dos clipes não tiver faixa de
// áudio, o `[1:a]` do filtergraph aponta pra um stream inexistente e o ffmpeg
// aborta com "Invalid file index in filtergraph".
//
// Na prática é o caso comum, não a exceção: o usuário junta um vídeo gravado
// no celular (1080x1920, 30fps, com áudio) com um baixado da web (1280x720,
// 24fps, sem áudio) e a união simplesmente não acontece. A correção é
// normalizar o clipe que entra para os parâmetros do que já está no pipeline
// ANTES de concatenar — é o que estas funções montam.
//
// Só strings/args aqui (mesma divisão de silenceDetect.ts/imageClip.ts): a
// execução de processo fica em container/server.mjs, para isto poder ser
// testado sem um ffmpeg real.

export interface StreamInfo {
  width: number;
  height: number;
  /** Quadros por segundo já resolvido a partir do r_frame_rate ("30000/1001" → 29.97). */
  fps: number;
  pixFmt: string;
  hasAudio: boolean;
  sampleRate: number;
  channels: number;
}

/** Args do ffprobe para ler vídeo e áudio de uma vez, em JSON (mais robusto que csv para campos ausentes). */
export function probeStreamsArgs(inputPath: string): string[] {
  return [
    "-v", "error",
    "-show_entries", "stream=codec_type,width,height,r_frame_rate,pix_fmt,sample_rate,channels",
    "-of", "json",
    inputPath,
  ];
}

function parseFrameRate(raw: unknown): number {
  if (typeof raw !== "string") return 30;
  const [num, den] = raw.split("/");
  const n = Number(num);
  const d = den === undefined ? 1 : Number(den);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return 30;
  const fps = n / d;
  return fps > 0 && fps <= 240 ? fps : 30;
}

export function parseStreamInfo(stdout: string): StreamInfo {
  let parsed: { streams?: Record<string, unknown>[] };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`Não consegui ler os parâmetros do vídeo (ffprobe devolveu algo que não é JSON: "${stdout.slice(0, 120)}")`);
  }
  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  if (!video) throw new Error("O arquivo não tem faixa de vídeo — confirme que o link aponta para um vídeo de verdade.");

  return {
    width: Number(video.width) || 0,
    height: Number(video.height) || 0,
    fps: parseFrameRate(video.r_frame_rate),
    pixFmt: typeof video.pix_fmt === "string" ? video.pix_fmt : "yuv420p",
    hasAudio: Boolean(audio),
    sampleRate: audio ? Number(audio.sample_rate) || 44100 : 44100,
    channels: audio ? Number(audio.channels) || 2 : 2,
  };
}

/** Parâmetros que o `concat`/`xfade` exige idênticos entre as duas entradas. */
const FPS_TOLERANCE = 0.01;

export function needsNormalization(target: StreamInfo, clip: StreamInfo): boolean {
  return (
    clip.width !== target.width ||
    clip.height !== target.height ||
    Math.abs(clip.fps - target.fps) > FPS_TOLERANCE ||
    clip.pixFmt !== target.pixFmt ||
    !clip.hasAudio ||
    clip.sampleRate !== target.sampleRate ||
    clip.channels !== target.channels
  );
}

/**
 * Reescreve um clipe para casar exatamente com `target`: mesma resolução
 * (com letterbox, sem esticar a imagem), mesmo SAR, mesmo frame rate, mesmo
 * pixel format, mesmo timebase, e SEMPRE com faixa de áudio — silêncio
 * sintético (anullsrc) quando o clipe original não tem nenhuma.
 */
export function normalizeClipArgs(inputPath: string, outputPath: string, target: StreamInfo, clip: StreamInfo): string[] {
  const { width, height, fps, pixFmt, sampleRate, channels } = target;
  const layout = channels === 1 ? "mono" : "stereo";

  const args = ["-y", "-i", inputPath];
  // Sem faixa de áudio, o [N:a] do concat/xfade aponta pra um stream que não
  // existe e o ffmpeg aborta. Uma trilha silenciosa resolve sem alterar o som
  // dos outros clipes.
  if (!clip.hasAudio) {
    args.push("-f", "lavfi", "-i", `anullsrc=channel_layout=${layout}:sample_rate=${sampleRate}`);
  }

  const vf = [
    `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
    "setsar=1",
    `fps=${fps}`,
    `format=${pixFmt}`,
  ].join(",");

  args.push(
    "-map", "0:v:0",
    "-map", clip.hasAudio ? "0:a:0" : "1:a:0",
    "-vf", vf,
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-c:a", "aac",
    "-ar", String(sampleRate),
    "-ac", String(channels),
    // Timebase fixo: sem isto, dois arquivos com timescale diferente ainda
    // fazem o concat gaguejar mesmo já casando em resolução e fps.
    "-video_track_timescale", "90000",
  );
  // Só corta pelo mais curto quando o áudio é o sintético (infinito).
  if (!clip.hasAudio) args.push("-shortest");
  args.push(outputPath);
  return args;
}
