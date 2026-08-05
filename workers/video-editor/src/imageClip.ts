// Pure logic for turning a still image into a short silent video clip so it
// can slot into concat_transition's filtergraph (which assumes a video
// stream + an audio stream on both inputs) without ffmpegOps.ts having to
// special-case images at all. Same split as silenceDetect.ts/download.ts:
// only strings/args here, the actual execFile calls stay in
// container/server.mjs so this stays unit-testable without a real ffmpeg.

/** Args for ffprobe to read a video's own width/height, printed as "WxH" on stdout — used to scale a joined image to match the current pipeline output's resolution. */
export function dimensionProbeArgs(inputPath: string): string[] {
  return ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=s=x:p=0", inputPath];
}

export function parseDimensions(stdout: string): { width: number; height: number } {
  const match = stdout.trim().match(/^(\d+)x(\d+)$/);
  if (!match) throw new Error(`Não consegui ler as dimensões do vídeo (ffprobe devolveu: "${stdout.trim()}")`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

/**
 * Args for ffmpeg to turn a still image into a `durationSec`-long silent
 * video clip matching `width`x`height` (letterboxed, not stretched, so the
 * user's photo isn't distorted) plus a silent audio track (concat_transition
 * needs both inputs to carry audio).
 */
export function imageToVideoClipArgs(
  imagePath: string,
  outputPath: string,
  opts: { width: number; height: number; durationSec: number; fps?: number },
): string[] {
  const { width, height, durationSec, fps = 30 } = opts;
  const scaleFilter = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`;
  return [
    "-y",
    "-loop", "1", "-i", imagePath,
    "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
    "-t", String(durationSec),
    "-vf", scaleFilter,
    "-r", String(fps),
    "-c:v", "libx264", "-c:a", "aac", "-shortest",
    outputPath,
  ];
}
