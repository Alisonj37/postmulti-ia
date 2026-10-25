// Whisper transcription + a Cloudinary audio-extraction helper, shared by
// whatever needs word-level speech timestamps for a video: the MCP tools
// add_subtitles_to_video and remix_and_publish_video, and the video-editor's
// edit_video (via cf-shared/videoEditor.ts).
//
// The actual caption BURNING no longer happens here — it moved to
// workers/video-editor (a real ffmpeg pipeline rendering .ass subtitles with
// per-word karaoke, see workers/video-editor/src/ass.ts). This file's only
// remaining job is getting from "a video URL" to "word timestamps": upload
// to Cloudinary just far enough to get an audio track Whisper can read
// (Whisper only accepts a handful of containers and caps uploads at ~25 MB;
// Cloudinary's on-demand .mp3 derivative satisfies both no matter what the
// original video was), then transcribe it.

import { fetchPublic, publicHttpUrl } from "./mediaStore";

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

/** Google Drive share links aren't directly downloadable — rewrite them. */
export function toDirectUrl(url: string): string {
  const m =
    url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([\w-]+)/) || url.match(/[?&]id=([\w-]+)/);
  if (m && url.includes("drive.google.com")) {
    return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  }
  return url;
}

export async function uploadVideoToCloudinary(cloud: string, preset: string, videoUrl: string): Promise<string> {
  const safeVideoUrl = publicHttpUrl(toDirectUrl(videoUrl)).toString();
  const form = new FormData();
  form.append("file", safeVideoUrl);
  form.append("upload_preset", preset);
  const res = await fetch(`${CLOUDINARY_API}/${cloud}/video/upload`, { method: "POST", body: form });
  const data = (await res.json()) as { public_id?: string; error?: { message?: string } };
  if (!res.ok || !data.public_id) {
    throw new Error(`Cloudinary não conseguiu carregar o vídeo: ${data.error?.message || res.status}`);
  }
  return data.public_id;
}

/** Cloudinary transcodes any uploaded video to audio on demand. */
export function audioUrlFor(cloud: string, publicId: string): string {
  return `${CLOUDINARY_CDN}/${cloud}/video/upload/${publicId}.mp3`;
}

/** Sends the audio to Whisper and returns timestamped segments AND words. */
export async function transcribeAudio(
  openaiKey: string,
  audioUrl: string
): Promise<{ segments: SubtitleSegment[]; words: WordTimestamp[]; language: string; text: string }> {
  const upstream = await fetchPublic(audioUrl);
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
  // Both granularities: segments back the transcript/segment-count callers
  // still report, words are what caption burning is timed against.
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
