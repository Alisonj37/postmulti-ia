// Mirrors cf-shared/subtitles.ts's WordTimestamp shape. Duplicated rather than
// imported: this Worker deploys independently (its own wrangler.toml/CI job)
// from the Pages project, so it doesn't share a build graph with cf-shared.

export interface WordTimestamp {
  word: string;
  start: number;
  end: number;
}

export interface CaptionStyle {
  /** Font size in points. Default 44. */
  fontSize?: number;
  /** Font family installed in the container image. Default "Arial". */
  fontFamily?: string;
  /** Colour of the word not currently being spoken, e.g. "&FFFFFF&" (ASS BGR hex) or a CSS-style "#rrggbb". Default white. */
  color?: string;
  /** Colour the current word switches to while it's being spoken (the karaoke sweep). Default a bright accent yellow. */
  highlightColor?: string;
  /** Words per burst shown on screen at once (1-4 typical). Default 3. */
  maxWords?: number;
  /** A pause this long or longer starts a new burst, even under maxWords. Default 0.6s. */
  maxGapSeconds?: number;
}

export type VideoOperation =
  | { type: "trim"; start: number; end: number }
  | { type: "burn_captions"; words: WordTimestamp[]; style?: CaptionStyle }
  | { type: "watermark"; imageUrl: string; position: "north" | "south" | "east" | "west" | "center" | "northeast" | "northwest" | "southeast" | "southwest"; opacity?: number }
  /** currentDurationSec (transitions other than "cut" only) is the duration in seconds of the pipeline's output so far, needed to time the crossfade offset — the caller computes it since it isn't known until this op runs. nextClipIsImage marks nextClipUrl as a still image rather than a video; the Container converts it into a short silent video clip (nextClipImageDurationSec, default 3s) before running the normal concat/xfade filter, so this operation's own filtergraph never has to special-case images. */
  | { type: "concat_transition"; nextClipUrl: string; transition: "fade" | "cut" | "wipeleft" | "wiperight"; durationSec?: number; currentDurationSec?: number; nextClipIsImage?: boolean; nextClipImageDurationSec?: number }
  | { type: "audio_track"; audioUrl: string; mode: "mix" | "replace"; volume?: number }
  /** Removes a static logo/watermark by blur-interpolating it from surrounding pixels (ffmpeg's delogo) — NOT AI inpainting, only works for a fixed rectangular region. Coordinates are pixel ints in the SOURCE video's native resolution. */
  | { type: "delogo"; x: number; y: number; width: number; height: number }
  /** Green/blue-screen key, composited over a solid color. Arbitrary background images are out of scope for this operation — see backgroundColor only. */
  | { type: "chromakey"; keyColor?: string; similarity?: number; blend?: number; backgroundColor?: string }
  /** Detects silent stretches (ffmpeg silencedetect) and cuts them out. `segments` isn't part of the wire format — the Container's own detection pass fills it in against the actual current pipeline file right before this op runs; see resolveJobOperation.ts. */
  | { type: "silence_trim"; thresholdDb?: number; minSilenceDurationSec?: number; paddingSec?: number }
  /** Escape hatch: raw ffmpeg filtergraph/args for anything the structured operations don't cover. */
  | { type: "raw_filter"; ffmpegArgs: string[] };

export type JobStatus = "queued" | "processing" | "done" | "error";

/**
 * Etapa concreta em que o job está. `status` continua sendo o estado grosso
 * que a UI antiga já entende (não muda nada para quem só olha ele); `stage`
 * diz ONDE dentro do processamento o job está — e, quando algo falha, em que
 * etapa falhou. Sem isto, um job travado era indistinguível de um job lento:
 * os dois apareciam como "processing" para sempre.
 */
export type JobStage =
  | "queued"
  | "downloading"
  | "transcribing"
  | "rendering"
  | "uploading"
  | "completed"
  | "failed"
  | "cancelled";

export interface VideoJobRecord {
  status: JobStatus;
  stage?: JobStage;
  /** Etapa em que o job falhou — preenchida junto com `error`, para o relato dizer onde quebrou. */
  failedStage?: JobStage;
  step?: string;
  /** R2 object key under PMIA_MEDIA once done — not a full URL, since this Worker doesn't know the Pages project's public origin. The caller builds `${origin}/media/${resultKey}`. */
  resultKey?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
}
