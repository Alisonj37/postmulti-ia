// Server-side subtitle burning, shared by the MCP tool add_subtitles_to_video.
//
// The app's "Legendar Vídeo" page burns subtitles in the BROWSER with
// ffmpeg.wasm, which a Cloudflare Worker can't do (no SharedArrayBuffer, and
// the CPU budget is nowhere near enough). So the server path uses Cloudinary
// instead, which renders the overlay on its own infrastructure:
//
//   1. upload the video to Cloudinary          -> publicId
//   2. ask Cloudinary for the audio track      -> <publicId>.mp3
//   3. transcribe it with OpenAI Whisper       -> timestamped segments
//   4. upload the generated .srt as a raw file -> subtitlesPublicId
//   5. build a delivery URL with l_subtitles   -> burned-in video
//
// Step 2 matters: Whisper only accepts a handful of containers and caps
// uploads at ~25 MB, and Cloudinary's .mp3 derivative satisfies both no
// matter what the original video was.

const CLOUDINARY_API = "https://api.cloudinary.com/v1_1";
const CLOUDINARY_CDN = "https://res.cloudinary.com";

/** Whisper's upload ceiling. */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export interface SubtitleSegment {
  start: number;
  end: number;
  text: string;
}

export interface SubtitleStyle {
  /** Font size in points (Cloudinary layer spec). Default 24. */
  fontSize?: number;
  /** Font family known to Cloudinary. Default "arial". */
  fontFamily?: string;
  /** Text colour, e.g. "white" or "#ffcc00". Default "white". */
  color?: string;
  /** Background colour behind the text. Default "black" (readable over any footage). */
  background?: string;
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

/** Sends the audio to Whisper and returns timestamped segments. */
export async function transcribeAudio(
  openaiKey: string,
  audioUrl: string
): Promise<{ segments: SubtitleSegment[]; language: string; text: string }> {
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
  form.append("timestamp_granularities[]", "segment");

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
    language?: string;
    text?: string;
  };
  return {
    segments: (data.segments || []).map((s) => ({ start: s.start, end: s.end, text: s.text })),
    language: data.language || "unknown",
    text: data.text || "",
  };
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

/** Full pipeline: upload -> transcribe (unless segments given) -> burn -> hosted URL. */
export async function burnSubtitles(params: BurnSubtitlesParams): Promise<BurnSubtitlesResult> {
  const { cloud, preset, openaiKey, videoUrl, style, segments } = params;

  const publicId = await uploadVideoToCloudinary(cloud, preset, videoUrl);

  let finalSegments = segments;
  let language = "fornecido";
  let transcript = "";
  if (!finalSegments || finalSegments.length === 0) {
    const result = await transcribeAudio(openaiKey, audioUrlFor(cloud, publicId));
    finalSegments = result.segments;
    language = result.language;
    transcript = result.text;
  } else {
    transcript = finalSegments.map((s) => s.text.trim()).join(" ");
  }

  if (finalSegments.length === 0) {
    throw new Error("Nenhuma fala foi detectada no vídeo — não há o que legendar.");
  }

  const srt = segmentsToSrt(finalSegments);
  const subtitlesPublicId = await uploadSrtToCloudinary(cloud, preset, srt);
  const subtitledUrl = buildSubtitledUrl(cloud, publicId, subtitlesPublicId, style);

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
