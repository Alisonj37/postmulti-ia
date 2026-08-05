// Bridges the wire format a job arrives in (remote URLs a caller supplies:
// video_url, imageUrl, audioUrl, nextClipUrl...) and the local-path format
// planFfmpegPipeline expects once those assets are downloaded. Kept as one
// small, tested module specifically because the container previously read
// the WRONG field name here (a made-up "assetUrl" that never existed on any
// operation) — every watermark/audio_track/concat_transition job failed
// with "Failed to parse URL from undefined" until a live test caught it.
// One canonical mapping, covered by tests, is what keeps that from
// happening silently again.

import type { CaptionStyle, VideoOperation, WordTimestamp } from "./types.js";
import type { ResolvedOperation } from "./ffmpegOps.js";

export interface RawJobOperation {
  type: string;
  [key: string]: unknown;
}

/** Which raw field holds the remote URL to download for operation types that need one — undefined for types with no external asset (trim, raw_filter) or that need no download (burn_captions generates its .ass locally). */
export function assetUrlFor(rawOp: RawJobOperation): string | undefined {
  switch (rawOp.type) {
    case "watermark":
      return typeof rawOp.imageUrl === "string" ? rawOp.imageUrl : undefined;
    case "audio_track":
      return typeof rawOp.audioUrl === "string" ? rawOp.audioUrl : undefined;
    case "concat_transition":
      return typeof rawOp.nextClipUrl === "string" ? rawOp.nextClipUrl : undefined;
    default:
      // trim, raw_filter, delogo, chromakey, silence_trim carry no remote asset.
      return undefined;
  }
}

/**
 * Builds the ResolvedOperation planFfmpegPipeline expects from a raw wire
 * operation, given the local path (if any) its asset was already
 * downloaded/written to, and — silence_trim only — the keep-segments the
 * caller computed by inspecting the actual current pipeline file (this data
 * doesn't exist on the wire; it can't be downloaded like an asset URL).
 */
export function toResolvedOperation(rawOp: RawJobOperation, assetPath?: string, segments?: { start: number; end: number }[]): ResolvedOperation {
  switch (rawOp.type) {
    case "burn_captions":
      return {
        op: { type: "burn_captions", words: rawOp.words as WordTimestamp[], style: rawOp.style as CaptionStyle | undefined },
        assetPath,
      };
    case "watermark":
      return {
        op: {
          type: "watermark",
          imageUrl: rawOp.imageUrl as string,
          position: rawOp.position as Extract<VideoOperation, { type: "watermark" }>["position"],
          opacity: rawOp.opacity as number | undefined,
        },
        assetPath,
      };
    case "audio_track":
      return {
        op: {
          type: "audio_track",
          audioUrl: rawOp.audioUrl as string,
          mode: rawOp.mode as Extract<VideoOperation, { type: "audio_track" }>["mode"],
          volume: rawOp.volume as number | undefined,
        },
        assetPath,
      };
    case "concat_transition":
      return {
        op: {
          type: "concat_transition",
          nextClipUrl: rawOp.nextClipUrl as string,
          transition: rawOp.transition as Extract<VideoOperation, { type: "concat_transition" }>["transition"],
          durationSec: rawOp.durationSec as number | undefined,
          currentDurationSec: rawOp.currentDurationSec as number | undefined,
          nextClipIsImage: rawOp.nextClipIsImage as boolean | undefined,
          nextClipImageDurationSec: rawOp.nextClipImageDurationSec as number | undefined,
        },
        assetPath,
        currentDurationSec: rawOp.currentDurationSec as number | undefined,
      };
    case "trim":
      return { op: { type: "trim", start: rawOp.start as number, end: rawOp.end as number } };
    case "delogo":
      return {
        op: { type: "delogo", x: Number(rawOp.x), y: Number(rawOp.y), width: Number(rawOp.width), height: Number(rawOp.height) },
      };
    case "chromakey":
      return {
        op: {
          type: "chromakey",
          keyColor: rawOp.keyColor as string | undefined,
          similarity: rawOp.similarity as number | undefined,
          blend: rawOp.blend as number | undefined,
          backgroundColor: rawOp.backgroundColor as string | undefined,
        },
      };
    case "silence_trim":
      return {
        op: {
          type: "silence_trim",
          thresholdDb: rawOp.thresholdDb as number | undefined,
          minSilenceDurationSec: rawOp.minSilenceDurationSec as number | undefined,
          paddingSec: rawOp.paddingSec as number | undefined,
        },
        segments,
      };
    case "raw_filter":
      return { op: { type: "raw_filter", ffmpegArgs: rawOp.ffmpegArgs as string[] } };
    default:
      throw new Error(`Operação desconhecida: ${rawOp.type}`);
  }
}
