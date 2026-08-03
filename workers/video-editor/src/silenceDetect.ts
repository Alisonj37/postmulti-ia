// Pure logic for the silence_trim operation: turns ffprobe/ffmpeg's raw
// text output into the segments to KEEP. The actual process execution
// (execFile) stays in container/server.mjs — this file only knows about
// strings, never about the filesystem or child processes, so it can be
// unit-tested without a real ffmpeg binary (same split as download.ts).

/** Args for ffprobe to read the total duration (seconds) of a media file, printed bare on stdout. */
export function durationProbeArgs(inputPath: string): string[] {
  return ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", inputPath];
}

export function parseDuration(stdout: string): number {
  const value = parseFloat(stdout.trim());
  if (!Number.isFinite(value)) throw new Error(`Não consegui ler a duração do vídeo (ffprobe devolveu: "${stdout.trim()}")`);
  return value;
}

/** Args for ffmpeg's own -af silencedetect pass — decodes to /dev/null, only its stderr matters. */
export function silenceDetectArgs(inputPath: string, thresholdDb: number, minSilenceDurationSec: number): string[] {
  return ["-i", inputPath, "-af", `silencedetect=noise=${thresholdDb}dB:d=${minSilenceDurationSec}`, "-f", "null", "-"];
}

/** Parses ffmpeg's stderr lines: "silence_start: 12.34" / "silence_end: 15.67 | silence_duration: 3.33". */
export function parseSilenceIntervals(stderr: string): { start: number; end: number }[] {
  const starts = [...stderr.matchAll(/silence_start:\s*(-?[\d.]+)/g)].map((m) => parseFloat(m[1]));
  const ends = [...stderr.matchAll(/silence_end:\s*(-?[\d.]+)/g)].map((m) => parseFloat(m[1]));
  return starts.map((start, i) => ({ start, end: ends[i] ?? start })).filter((s) => s.end > s.start);
}

/** Complement of the (padded) silence intervals within [0, totalDurationSec] — the segments ffmpeg should KEEP. */
export function computeKeepSegments(
  totalDurationSec: number,
  silences: { start: number; end: number }[],
  opts: { paddingSec?: number; minKeepSegmentSec?: number } = {},
): { start: number; end: number }[] {
  const { paddingSec = 0.15, minKeepSegmentSec = 0.05 } = opts;

  // Shrink each silence inward by paddingSec on both sides (i.e. grow what's
  // kept) so a cut doesn't clip the tail/head of speech right at the
  // detected boundary, then merge any that now overlap/touch.
  const padded = silences
    .map((s) => ({ start: s.start + paddingSec, end: s.end - paddingSec }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);

  const merged: { start: number; end: number }[] = [];
  for (const s of padded) {
    const last = merged[merged.length - 1];
    if (last && s.start <= last.end) {
      last.end = Math.max(last.end, s.end);
    } else {
      merged.push({ ...s });
    }
  }

  const keep: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const s of merged) {
    if (s.start > cursor) keep.push({ start: cursor, end: Math.min(s.start, totalDurationSec) });
    cursor = Math.max(cursor, s.end);
  }
  if (cursor < totalDurationSec) keep.push({ start: cursor, end: totalDurationSec });
  return keep.filter((s) => s.end - s.start >= minKeepSegmentSec);
}
