const even = (value) => Math.max(2, Math.round(Number(value) / 2) * 2);

function fpsNumber(value, fallback = 30) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 && n <= 240 ? n : fallback;
}

/**
 * Draft and final are deliberately independent. The final settings mirror the
 * requested delivery profile; draft is smaller and cheaper to review.
 */
export function resolveRenderProfile(quality, width, height, fps) {
  const sourceWidth = even(width || 1080);
  const sourceHeight = even(height || 1920);
  const sourceFps = fpsNumber(fps);

  if (quality === "draft") {
    const scale = Math.min(1, 720 / Math.min(sourceWidth, sourceHeight));
    return {
      name: "draft",
      hyperframesQuality: "draft",
      crf: 28,
      preset: "veryfast",
      width: even(sourceWidth * scale),
      height: even(sourceHeight * scale),
      fps: Math.min(sourceFps, 24),
      audioBitrate: "128k",
      audioSampleRate: 48000,
    };
  }

  return {
    name: "final",
    // HyperFrames standard is libx264/medium. CRF is also passed explicitly so
    // a future preset change cannot silently lower delivery quality.
    hyperframesQuality: "standard",
    crf: 18,
    preset: "medium",
    width: sourceWidth,
    height: sourceHeight,
    fps: sourceFps,
    // 160 kbps leaves headroom inside the requested 128-192 kbps band. AAC is
    // average-bitrate, so ffprobe may report less when most of a track is
    // silence; probeWarnings surfaces that instead of hiding it.
    audioBitrate: "160k",
    audioSampleRate: 48000,
  };
}

/**
 * Quantos navegadores capturam quadros ao mesmo tempo, ou `null` para deixar
 * o HyperFrames decidir (que, no modo de pouca memória, fixa em 1).
 *
 * POR QUE 2 E SÓ PARA VÍDEO ACIMA DE 15 s: o modo de pouca memória foi ligado
 * depois de um estouro de memória, e ele prende a captura num navegador só —
 * seguro, mas um vídeo de 30 s leva o dobro de um de 15 s, quadro a quadro.
 * `--workers 2` divide os quadros entre dois navegadores e mantém o resto do
 * perfil econômico (captura por screenshot). Vídeos curtos já são rápidos e
 * não precisam do risco.
 *
 * A REDE DE SEGURANÇA é a nova tentativa: se a primeira morrer (o sintoma de
 * memória é "container disconnected", que o RenderJob já trata como
 * transitório), a tentativa seguinte volta a 1 navegador.
 */
export const SEGUNDOS_PARA_PARALELO = 15;

/** A duração que a composição declara no elemento raiz (id="root"), ou 0. */
export function duracaoDaComposicao(html) {
  const texto = String(html || "");
  const raiz = texto.match(/<[^>]*\bid="root"[^>]*>/);
  const m = (raiz ? raiz[0] : "").match(/\bdata-duration="([\d.]+)"/);
  const n = m ? Number(m[1]) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function workersParaRender(attempt, durationSeconds) {
  if(process.env.VPS_RENDER_WORKERS) return Math.max(1,Math.min(2,Number(process.env.VPS_RENDER_WORKERS)||1));
  const tentativa = Number(attempt) || 0;
  const duracao = Number(durationSeconds) || 0;
  if (tentativa > 0) return null;
  if (duracao <= SEGUNDOS_PARA_PARALELO) return null;
  return 2;
}

/**
 * O instante do quadro que vira a capa: dentro da primeira cena (a do gancho,
 * com título e imagem do assunto), depois das animações de entrada — no
 * segundo zero tudo ainda está invisível e a capa sairia vazia.
 */
export function instanteDaCapa(duracao) {
  const d = Number(duracao);
  if (!Number.isFinite(d) || d <= 0) return 1;
  return Math.round(Math.min(2, d * 0.3) * 100) / 100;
}

export function hyperframesArgs(profile, outputPath, workers = null) {
  const args = [
    "render",
    ".",
    "-o",
    outputPath,
    "-f",
    String(profile.fps),
    "-q",
    profile.hyperframesQuality,
    "--crf",
    String(profile.crf),
  ];
  if (Number.isInteger(workers) && workers >= 1 && workers <= 4) args.push("--workers", String(workers));
  return args;
}

/**
 * Fecha o MP4 bruto produzido pelo HyperFrames antes da etapa de áudio.
 *
 * A composição bruta é sempre vídeo-only: narração e música entram somente
 * depois em muxAudio. O perfil Final mapeava `0:a?` e inicializava AAC mesmo
 * sem haver stream de áudio, caminho que pode deixar o FFmpeg preso ao
 * realocar o moov atom. `-an` elimina essa faixa fantasma e o mux posterior
 * continua responsável por inserir AAC quando realmente houver áudio.
 */
export function finalizeArgs(profile, inputPath, outputPath) {
  const args = ["-nostdin", "-hide_banner", "-loglevel", "error", "-i", inputPath, "-map", "0:v:0"];

  if (profile.name === "draft") {
    args.push(
      "-vf",
      `scale=${profile.width}:${profile.height}:force_original_aspect_ratio=decrease,pad=${profile.width}:${profile.height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`,
      "-c:v",
      "libx264",
      "-preset",
      profile.preset,
      "-crf",
      String(profile.crf),
      "-pix_fmt",
      "yuv420p",
      "-r",
      String(profile.fps),
      "-fps_mode",
      "cfr",
    );
  } else {
    // HyperFrames já entregou libx264/medium/CRF 18/yuv420p neste ponto.
    // Stream-copy evita uma segunda compactação com perda.
    args.push("-c:v", "copy");
  }

  args.push("-an", "-movflags", "+faststart", "-y", outputPath);
  return args;
}

function rate(value) {
  if (typeof value !== "string" || value === "0/0") return null;
  const [num, den = "1"] = value.split("/").map(Number);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
  return Math.round((num / den) * 1000) / 1000;
}

function numberOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function parseFfprobe(payload) {
  const streams = Array.isArray(payload?.streams) ? payload.streams : [];
  const video = streams.find((stream) => stream.codec_type === "video");
  const audio = streams.find((stream) => stream.codec_type === "audio");
  const format = payload?.format || {};

  if (!video) throw new Error("ffprobe não encontrou stream de vídeo no MP4 final.");

  return {
    duration: numberOrNull(format.duration ?? video.duration),
    width: numberOrNull(video.width),
    height: numberOrNull(video.height),
    fps: rate(video.avg_frame_rate || video.r_frame_rate),
    videoCodec: video.codec_name || null,
    pixelFormat: video.pix_fmt || null,
    videoBitrate: numberOrNull(video.bit_rate ?? format.bit_rate),
    audioCodec: audio?.codec_name || null,
    audioBitrate: numberOrNull(audio?.bit_rate),
    audioSampleRate: numberOrNull(audio?.sample_rate),
    fileSize: numberOrNull(format.size),
    hasAudio: Boolean(audio),
  };
}

export function probeWarnings(profile, probe) {
  const warnings = [];
  if (probe.width !== profile.width || probe.height !== profile.height) {
    warnings.push(`resolução obtida ${probe.width}x${probe.height}; esperada ${profile.width}x${profile.height}`);
  }
  if (probe.fps !== null && Math.abs(probe.fps - profile.fps) > 0.01) {
    warnings.push(`fps obtido ${probe.fps}; esperado ${profile.fps}`);
  }
  if (probe.videoCodec !== "h264") warnings.push(`codec de vídeo obtido ${probe.videoCodec || "ausente"}; esperado h264`);
  if (probe.pixelFormat !== "yuv420p") warnings.push(`pixel format obtido ${probe.pixelFormat || "ausente"}; esperado yuv420p`);
  if (probe.hasAudio) {
    if (probe.audioCodec !== "aac") warnings.push(`codec de áudio obtido ${probe.audioCodec}; esperado aac`);
    if (probe.audioSampleRate !== 48000) warnings.push(`sample rate obtido ${probe.audioSampleRate}; esperado 48000`);
    if (
      profile.name === "final" &&
      probe.audioBitrate !== null &&
      (probe.audioBitrate < 128000 || probe.audioBitrate > 192000)
    ) {
      warnings.push(`bitrate de áudio obtido ${probe.audioBitrate}; esperado entre 128000 e 192000`);
    }
  }
  return warnings;
}

