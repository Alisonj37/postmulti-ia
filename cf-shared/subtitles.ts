// Server-side subtitle burning, shared by the MCP tool add_subtitles_to_video.
//
// The app's "Legendar Vídeo" page burns subtitles in the BROWSER with
// ffmpeg.wasm, which a Cloudflare Worker can't do (no SharedArrayBuffer, and
// the CPU budget is nowhere near enough). So the server path uses Cloudinary
// instead, which renders the overlay on its own infrastructure:
//
//   1. upload the video to Cloudinary          -> publicId
//   2. ask Cloudinary for the audio track      -> <publicId>.mp3
//   3. transcribe it with OpenAI Whisper       -> word-level timestamps
//   4. group words into small timed bursts     -> "burst" captions
//   5. stack one l_text layer per burst        -> burned-in video
//
// Step 2 matters: Whisper only accepts a handful of containers and caps
// uploads at ~25 MB, and Cloudinary's .mp3 derivative satisfies both no
// matter what the original video was.
//
// Bursts, not one block per sentence: a single l_subtitles layer burns the
// whole cue in one shot — a black bar with 3-4 lines sitting on screen for
// several seconds, no relation to which word is being said. Real short-form
// captions (CapCut, Opus Clip, native TikTok) show 1-4 words at a time,
// timed to the voice. Cloudinary has no per-character colour within a single
// text layer, so a true "current word highlighted, rest dimmed" karaoke
// sweep isn't reachable this way — replicating it would mean measuring text
// width per font/size to position a colour patch pixel-for-pixel, which is
// fragile and breaks the moment the font or size changes. What Cloudinary
// *can* do well: each burst is its own accent-coloured layer, timed with
// so_/eo_ (start/end offset), replacing the previous one exactly when the
// words change — the "text pops in bursts, synced to speech" read of the
// requested style, at the cost of the letter-by-letter colour sweep. A true
// per-word karaoke sweep needs ASS subtitles burned via ffmpeg, which this
// Worker cannot run — that path would need a separate rendering service.

const CLOUDINARY_API = "https://api.cloudinary.com/v1_1";
const CLOUDINARY_CDN = "https://res.cloudinary.com";

/** Whisper's upload ceiling. */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export interface SubtitleSegment {
  start: number;
  end: number;
  text: string;
}

/** A single spoken word with when it starts and ends, in seconds. */
export interface WordTimestamp {
  word: string;
  start: number;
  end: number;
}

/** A small group of words (1-4) shown together, timed to the voice. */
export interface SubtitleBurst {
  text: string;
  start: number;
  end: number;
}

export interface SubtitleStyle {
  /** Font size in points (Cloudinary layer spec). Default 44 — bursts read as headline-sized captions, not a subtitle track. */
  fontSize?: number;
  /** Font family known to Cloudinary. Default "arial". */
  fontFamily?: string;
  /** Text colour, e.g. "white" or "#ffcc00". Default a bright accent yellow — the whole burst pops in this colour, TikTok-style. */
  color?: string;
  /** Background colour behind the text. Default none (floating text, no box — the native short-form look). Set e.g. "black" to bring back a solid backdrop. */
  background?: string;
  /** Where the burst sits vertically. Default "south" (bottom, clear of on-screen UI). */
  position?: "south" | "center" | "north";
  /** Distance in px from the edge given by `position`. Ignored for "center". Default 160. */
  offset?: number;
  /** Words per burst (1-4 typical). Default 3. */
  maxWords?: number;
  /** A pause this long or longer between two words starts a new burst, even under maxWords — keeps bursts aligned with natural speech breaks. Default 0.6s. */
  maxGapSeconds?: number;
}

/** Google Drive share links aren't directly downloadable — rewrite them. */
export function toDirectUrl(url: string): string {
  const m =
    url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([\w-]+)/) || url.match(/[?&]id=([\w-]+)/);
  if (m && url.includes("drive.google.com")) {
    return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  }
  return url;
}

function srtTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const h = Math.floor(safe / 3600).toString().padStart(2, "0");
  const m = Math.floor((safe % 3600) / 60).toString().padStart(2, "0");
  const s = Math.floor(safe % 60).toString().padStart(2, "0");
  const ms = Math.round((safe % 1) * 1000).toString().padStart(3, "0");
  return `${h}:${m}:${s},${ms}`;
}

/** Renders Whisper segments as an SRT document (same format the app's browser path uses). */
export function segmentsToSrt(segments: SubtitleSegment[]): string {
  return segments
    .map((seg, i) => `${i + 1}\n${srtTimestamp(seg.start)} --> ${srtTimestamp(seg.end)}\n${seg.text.trim()}\n`)
    .join("\n");
}

export async function uploadVideoToCloudinary(cloud: string, preset: string, videoUrl: string): Promise<string> {
  const form = new FormData();
  form.append("file", toDirectUrl(videoUrl));
  form.append("upload_preset", preset);
  const res = await fetch(`${CLOUDINARY_API}/${cloud}/video/upload`, { method: "POST", body: form });
  const data = (await res.json()) as { public_id?: string; error?: { message?: string } };
  if (!res.ok || !data.public_id) {
    throw new Error(`Cloudinary não conseguiu carregar o vídeo: ${data.error?.message || res.status}`);
  }
  return data.public_id;
}

/** Uploads the .srt as a "raw" asset so l_subtitles can reference it. */
export async function uploadSrtToCloudinary(cloud: string, preset: string, srt: string): Promise<string> {
  const publicId = `pmia_subs_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const form = new FormData();
  form.append("file", new Blob([srt], { type: "text/plain" }), `${publicId}.srt`);
  form.append("upload_preset", preset);
  form.append("public_id", publicId);
  const res = await fetch(`${CLOUDINARY_API}/${cloud}/raw/upload`, { method: "POST", body: form });
  const data = (await res.json()) as { public_id?: string; error?: { message?: string } };
  if (!res.ok) throw new Error(`Cloudinary não conseguiu carregar a legenda: ${data.error?.message || res.status}`);
  // Cloudinary may namespace the id (folder prefix); prefer what it returns.
  //
  // "raw" assets have no separate format field the way image/video do — the
  // delivery URL is just /raw/upload/<public_id>, so Cloudinary embeds the
  // extension it detected FROM THE FILENAME straight into the returned
  // public_id (it comes back as "...srt", not the bare id we sent). This
  // function's contract is a bare id — subtitleLayer() appends ".srt" itself
  // — so an unstripped id here produced a duplicated ".srt.srt" in the final
  // URL, which Cloudinary then rejected with a 400 (the layer's SRT
  // reference resolved to a file that doesn't exist).
  const returned = data.public_id || publicId;
  return returned.replace(/\.srt$/i, "");
}

/** Cloudinary transcodes any uploaded video to audio on demand. */
export function audioUrlFor(cloud: string, publicId: string): string {
  return `${CLOUDINARY_CDN}/${cloud}/video/upload/${publicId}.mp3`;
}

/**
 * The Cloudinary transformation fragment that burns an uploaded .srt onto the
 * video. Kept separate from buildSubtitledUrl so it can also be spliced into a
 * longer chain — the remix flow stacks it after its own flip/zoom/speed steps.
 */
export function subtitleLayer(subtitlesPublicId: string, style: SubtitleStyle = {}): string {
  const { fontSize = 24, fontFamily = "arial", color = "white", background = "black" } = style;
  // Cloudinary colours accept names or rgb:RRGGBB (not "#RRGGBB").
  const toColor = (c: string) => (c.startsWith("#") ? `rgb:${c.slice(1)}` : c);
  return `l_subtitles:${fontFamily}_${fontSize}:${subtitlesPublicId}.srt,co_${toColor(color)},b_${toColor(background)},fl_layer_apply`;
}

export function buildSubtitledUrl(
  cloud: string,
  publicId: string,
  subtitlesPublicId: string,
  style: SubtitleStyle = {}
): string {
  return `${CLOUDINARY_CDN}/${cloud}/video/upload/${subtitleLayer(subtitlesPublicId, style)}/q_auto/${publicId}.mp4`;
}

/** Sends the audio to Whisper and returns timestamped segments AND words. */
export async function transcribeAudio(
  openaiKey: string,
  audioUrl: string
): Promise<{ segments: SubtitleSegment[]; words: WordTimestamp[]; language: string; text: string }> {
  const upstream = await fetch(audioUrl);
  if (!upstream.ok) {
    throw new Error(`Não foi possível extrair o áudio do vídeo para transcrever (${upstream.status}).`);
  }
  const buf = await upstream.arrayBuffer();
  if (buf.byteLength > MAX_AUDIO_BYTES) {
    throw new Error("Áudio muito grande para transcrever (limite ~25 MB do Whisper). Use um vídeo mais curto.");
  }

  const form = new FormData();
  form.append("file", new Blob([buf], { type: "audio/mpeg" }), "audio.mp3");
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  // Both granularities: segments still back the returned .srt transcript,
  // words are what the burst captions are timed against.
  form.append("timestamp_granularities[]", "segment");
  form.append("timestamp_granularities[]", "word");

  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${openaiKey}` },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Whisper falhou ao transcrever: ${res.status} – ${await res.text()}`);
  }
  const data = (await res.json()) as {
    segments?: { start: number; end: number; text: string }[];
    words?: { word: string; start: number; end: number }[];
    language?: string;
    text?: string;
  };
  return {
    segments: (data.segments || []).map((s) => ({ start: s.start, end: s.end, text: s.text })),
    words: (data.words || []).map((w) => ({ word: w.word, start: w.start, end: w.end })),
    language: data.language || "unknown",
    text: data.text || "",
  };
}

/**
 * Splits each segment's text into words and spreads them evenly across the
 * segment's time span. Used when there's no real per-word data — segments
 * supplied by the caller (a translated/edited transcript) don't carry word
 * timestamps, so this is the closest approximation without re-transcribing.
 */
export function wordsFromSegments(segments: SubtitleSegment[]): WordTimestamp[] {
  const words: WordTimestamp[] = [];
  for (const seg of segments) {
    const tokens = seg.text.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const span = (seg.end - seg.start) / tokens.length;
    tokens.forEach((word, i) => {
      words.push({ word, start: seg.start + i * span, end: seg.start + (i + 1) * span });
    });
  }
  return words;
}

/**
 * Groups words into small timed bursts (1-4 words), breaking early on a
 * long pause so a burst never straddles a natural pause in speech.
 */
export function groupWordsIntoBursts(
  words: WordTimestamp[],
  opts: { maxWords?: number; maxGapSeconds?: number } = {}
): SubtitleBurst[] {
  const { maxWords = 3, maxGapSeconds = 0.6 } = opts;
  const bursts: SubtitleBurst[] = [];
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

function burstFrom(words: WordTimestamp[]): SubtitleBurst {
  return {
    text: words.map((w) => w.word).join(" ").trim(),
    start: words[0].start,
    end: words[words.length - 1].end,
  };
}

/**
 * Cloudinary text overlays: comma and slash are transformation delimiters,
 * so both — and anything else unsafe in a URL path segment — need percent
 * encoding. encodeURIComponent already turns "," into "%2C" and "/" into
 * "%2F", which is what Cloudinary expects.
 */
function encodeOverlayText(text: string): string {
  return encodeURIComponent(text);
}

/** One l_text layer for a single burst, visible only during its time window. */
export function burstLayer(burst: SubtitleBurst, style: SubtitleStyle = {}): string {
  const { fontSize = 44, fontFamily = "arial", color = "#FFD60A", background, position = "south", offset = 160 } = style;
  // Cloudinary colours accept names or rgb:RRGGBB (not "#RRGGBB").
  const toColor = (c: string) => (c.startsWith("#") ? `rgb:${c.slice(1)}` : c);
  const text = encodeOverlayText(burst.text);
  const gravity = `g_${position}`;
  const positionParam = position === "center" ? "" : `,y_${offset}`;
  const backgroundParam = background ? `,b_${toColor(background)}` : "";
  // du_ (duration), not eo_ (end offset): eo_ is Cloudinary's parameter for
  // trimming a source clip that already has its own duration (video/audio
  // overlays); a generated text layer has none, and Cloudinary documents
  // du_ as the "how long to display" parameter for exactly that case. Two
  // consecutive bursts rendered with eo_ showed the earlier burst's text
  // still on screen after its window ended, overlapping the next burst's
  // text at the same position — switching to du_ is the fix Cloudinary's
  // own docs point at for this.
  const duration = Math.max(0, burst.end - burst.start).toFixed(2);
  return `l_text:${fontFamily}_${fontSize}_bold:${text},co_${toColor(color)}${backgroundParam}${positionParam},${gravity},so_${burst.start.toFixed(2)},du_${duration},fl_layer_apply`;
}

/** One layer per burst — meant to be spliced into a longer transformation chain (the remix flow stacks these after its own flip/zoom/speed steps). */
export function burstLayers(bursts: SubtitleBurst[], style: SubtitleStyle = {}): string[] {
  return bursts.map((b) => burstLayer(b, style));
}

export function buildBurstSubtitledUrl(
  cloud: string,
  publicId: string,
  bursts: SubtitleBurst[],
  style: SubtitleStyle = {}
): string {
  return `${CLOUDINARY_CDN}/${cloud}/video/upload/${burstLayers(bursts, style).join("/")}/q_auto/${publicId}.mp4`;
}

/**
 * Transcribes a video that is ALREADY uploaded to Cloudinary and returns the
 * .srt's public id, ready to be referenced by subtitleLayer(). The remix flow
 * needs this split out, since it uploads the video itself and then stacks the
 * subtitle layer onto its own transformation chain.
 */
export async function transcribeAndUploadSrt(
  cloud: string,
  preset: string,
  openaiKey: string,
  publicId: string
): Promise<{ subtitlesPublicId: string; language: string; transcript: string; segmentCount: number }> {
  const { segments, language, text } = await transcribeAudio(openaiKey, audioUrlFor(cloud, publicId));
  if (segments.length === 0) {
    throw new Error("Nenhuma fala foi detectada no vídeo — não há o que legendar.");
  }
  const subtitlesPublicId = await uploadSrtToCloudinary(cloud, preset, segmentsToSrt(segments));
  return { subtitlesPublicId, language, transcript: text, segmentCount: segments.length };
}

/**
 * Transcribes a video that is ALREADY uploaded to Cloudinary and returns
 * ready-to-burn bursts — the remix flow's counterpart to
 * transcribeAndUploadSrt(), used since burst captions need no raw file
 * upload: the text is embedded straight into the transformation URL.
 */
export async function transcribeAndBuildBursts(
  openaiKey: string,
  cloud: string,
  publicId: string,
  opts: { maxWords?: number; maxGapSeconds?: number } = {}
): Promise<{ bursts: SubtitleBurst[]; language: string; transcript: string; segmentCount: number }> {
  const { segments, words, language, text } = await transcribeAudio(openaiKey, audioUrlFor(cloud, publicId));
  if (segments.length === 0) {
    throw new Error("Nenhuma fala foi detectada no vídeo — não há o que legendar.");
  }
  const effectiveWords = words.length > 0 ? words : wordsFromSegments(segments);
  const bursts = groupWordsIntoBursts(effectiveWords, opts);
  return { bursts, language, transcript: text, segmentCount: segments.length };
}

export interface BurnSubtitlesParams {
  cloud: string;
  preset: string;
  openaiKey: string;
  videoUrl: string;
  style?: SubtitleStyle;
  /** Pre-written segments — skips transcription when the caller already has them. */
  segments?: SubtitleSegment[];
}

export interface BurnSubtitlesResult {
  videoUrl: string;
  srt: string;
  language: string;
  transcript: string;
  segmentCount: number;
}

/** Full pipeline: upload -> transcribe (unless segments given) -> burn as timed bursts -> hosted URL. */
export async function burnSubtitles(params: BurnSubtitlesParams): Promise<BurnSubtitlesResult> {
  const { cloud, preset, openaiKey, videoUrl, style, segments } = params;

  const publicId = await uploadVideoToCloudinary(cloud, preset, videoUrl);

  let finalSegments = segments;
  let words: WordTimestamp[] = [];
  let language = "fornecido";
  let transcript = "";
  if (!finalSegments || finalSegments.length === 0) {
    const result = await transcribeAudio(openaiKey, audioUrlFor(cloud, publicId));
    finalSegments = result.segments;
    words = result.words;
    language = result.language;
    transcript = result.text;
  } else {
    transcript = finalSegments.map((s) => s.text.trim()).join(" ");
  }

  if (finalSegments.length === 0) {
    throw new Error("Nenhuma fala foi detectada no vídeo — não há o que legendar.");
  }

  const srt = segmentsToSrt(finalSegments);
  // Real Whisper timestamps when transcription ran here; otherwise (segments
  // supplied by the caller) approximate per-word timing from the segment span.
  const effectiveWords = words.length > 0 ? words : wordsFromSegments(finalSegments);
  const bursts = groupWordsIntoBursts(effectiveWords, { maxWords: style?.maxWords, maxGapSeconds: style?.maxGapSeconds });
  const subtitledUrl = buildBurstSubtitledUrl(cloud, publicId, bursts, style);

  // Cloudinary renders derived assets lazily; warming it here means the URL is
  // already playable when it reaches the social platform.
  await fetch(subtitledUrl).catch(() => {});

  return {
    videoUrl: subtitledUrl,
    srt,
    language,
    transcript,
    segmentCount: finalSegments.length,
  };
}
