// Builds an .ass (Advanced SubStation Alpha) subtitle file with real
// word-level karaoke (\k tags) from Whisper word timestamps. This is what
// the Cloudinary l_text approach (cf-shared/subtitles.ts's burstLayer)
// couldn't do: ASS karaoke timing is rendered by libass frame-by-frame
// inside ffmpeg, not composited as independently-timed overlay layers, so
// there's no risk of one burst failing to hide when the next one starts.

import type { CaptionStyle, WordTimestamp } from "./types.js";

interface Burst {
  words: WordTimestamp[];
  start: number;
  end: number;
}

/**
 * Groups words into small timed bursts (1-4 words), breaking early on a long
 * pause. Mirrors cf-shared/subtitles.ts's groupWordsIntoBursts — duplicated
 * (not imported) because this Worker deploys independently of the Pages
 * project — but keeps the burst array of words instead of flattening to
 * text, since each word needs its own \k timing.
 */
function groupWordsIntoBursts(
  words: WordTimestamp[],
  opts: { maxWords?: number; maxGapSeconds?: number } = {},
): Burst[] {
  const { maxWords = 3, maxGapSeconds = 0.6 } = opts;
  const bursts: Burst[] = [];
  let current: WordTimestamp[] = [];
  for (const w of words) {
    const prev = current[current.length - 1];
    const gap = prev ? w.start - prev.end : 0;
    if (current.length > 0 && (current.length >= maxWords || gap >= maxGapSeconds)) {
      bursts.push(burstFrom(current));
      current = [];
    }
    current.push(w);
  }
  if (current.length > 0) bursts.push(burstFrom(current));
  return bursts;
}

function burstFrom(words: WordTimestamp[]): Burst {
  return { words, start: words[0].start, end: words[words.length - 1].end };
}

/** ASS colours are &HBBGGRR (BGR order, hex) — the reverse of a CSS #rrggbb. */
function toAssColor(hex: string): string {
  const clean = hex.replace(/^#/, "").padStart(6, "0");
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
}

function assTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.round((safe % 1) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

/** `{`, `}` and `\` are ASS override-block delimiters and need escaping in plain text. */
function escapeAssText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}");
}

/**
 * One \k tag per word. Its duration runs until the NEXT word starts (not
 * just the word's own end) so the highlight sweep covers inter-word gaps
 * too, instead of freezing on the last-highlighted word during a pause.
 */
function burstToKaraokeText(words: WordTimestamp[]): string {
  return words
    .map((w, i) => {
      const nextStart = i < words.length - 1 ? words[i + 1].start : w.end;
      const centiseconds = Math.max(1, Math.round((nextStart - w.start) * 100));
      return `{\\k${centiseconds}}${escapeAssText(w.word)}`;
    })
    .join(" ");
}

/** Builds a complete .ass document: one Dialogue line per burst, words within it karaoke-timed. */
export function buildAssSubtitles(words: WordTimestamp[], style: CaptionStyle = {}): string {
  const {
    fontSize = 44,
    fontFamily = "Arial",
    color = "#FFFFFF",
    highlightColor = "#FFD60A",
    maxWords = 3,
    maxGapSeconds = 0.6,
  } = style;

  const bursts = groupWordsIntoBursts(words, { maxWords, maxGapSeconds });

  // PlayRes is a virtual canvas libass scales to the actual video frame, so
  // fixed 1080x1920 (9:16, the common short-form target) still positions
  // sensibly on other aspect ratios — it's a simplification, not a hard
  // requirement that the source video match this resolution.
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    // PrimaryColour is what \k has already swept past (the "spoken" colour);
    // SecondaryColour is what's still waiting to be swept — so the
    // highlight is Primary and the base/unspoken text is Secondary.
    `Style: Default,${fontFamily},${fontSize},${toAssColor(highlightColor)},${toAssColor(color)},&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,3,0,2,40,40,160,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ].join("\n");

  const lines = bursts.map(
    (burst) => `Dialogue: 0,${assTimestamp(burst.start)},${assTimestamp(burst.end)},Default,,0,0,0,,${burstToKaraokeText(burst.words)}`,
  );

  return `${header}\n${lines.join("\n")}\n`;
}
