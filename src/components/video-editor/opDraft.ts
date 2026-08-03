import type { OperationType } from "./operationChips";

export interface OpDraft {
  id: string;
  type: OperationType;
  start?: string;
  end?: string;
  fontSize?: string;
  color?: string;
  highlightColor?: string;
  maxWords?: string;
  imageUrl?: string;
  position?: string;
  opacity?: string;
  nextClipUrl?: string;
  transition?: string;
  durationSec?: string;
  audioUrl?: string;
  mode?: string;
  volume?: string;
  rawArgs?: string;
  // delogo — native pixel rectangle, normally driven by DelogoRegionPicker.
  x?: string;
  y?: string;
  width?: string;
  height?: string;
  // chromakey
  keyColor?: string;
  similarity?: string;
  blend?: string;
  backgroundColor?: string;
  // silence_trim
  thresholdDb?: string;
  minSilenceDurationSec?: string;
  paddingSec?: string;
}

export function newDraft(type: OperationType): OpDraft {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, type };
}

/** Parses a form string field into a number, or undefined for blank/invalid — every numeric field in OpDraft is string-typed because it's bound directly to an <Input> value. */
export function n(v: string | undefined): number | undefined {
  if (v === undefined || v.trim() === "") return undefined;
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Converts the form drafts into the wire format edit_video/video-edit-run expect. */
export function buildOperationsPayload(drafts: OpDraft[]): Record<string, unknown>[] {
  return drafts.map((d) => {
    switch (d.type) {
      case "trim":
        return { type: "trim", start: n(d.start) ?? 0, end: n(d.end) ?? 0 };
      case "burn_captions": {
        const style: Record<string, unknown> = {};
        if (n(d.fontSize) !== undefined) style.fontSize = n(d.fontSize);
        if (d.color) style.color = d.color;
        if (d.highlightColor) style.highlightColor = d.highlightColor;
        if (n(d.maxWords) !== undefined) style.maxWords = n(d.maxWords);
        return Object.keys(style).length > 0 ? { type: "burn_captions", style } : { type: "burn_captions" };
      }
      case "watermark":
        return { type: "watermark", imageUrl: d.imageUrl || "", position: d.position || "southeast", opacity: n(d.opacity) ?? 1 };
      case "concat_transition":
        return {
          type: "concat_transition",
          nextClipUrl: d.nextClipUrl || "",
          transition: d.transition || "cut",
          ...(n(d.durationSec) !== undefined ? { durationSec: n(d.durationSec) } : {}),
        };
      case "audio_track":
        return { type: "audio_track", audioUrl: d.audioUrl || "", mode: d.mode || "mix", volume: n(d.volume) ?? 1 };
      case "delogo":
        return { type: "delogo", x: n(d.x) ?? 0, y: n(d.y) ?? 0, width: n(d.width) ?? 0, height: n(d.height) ?? 0 };
      case "chromakey": {
        const op: Record<string, unknown> = { type: "chromakey" };
        if (d.keyColor) op.keyColor = d.keyColor;
        if (n(d.similarity) !== undefined) op.similarity = n(d.similarity);
        if (n(d.blend) !== undefined) op.blend = n(d.blend);
        if (d.backgroundColor) op.backgroundColor = d.backgroundColor;
        return op;
      }
      case "silence_trim": {
        const op: Record<string, unknown> = { type: "silence_trim" };
        if (n(d.thresholdDb) !== undefined) op.thresholdDb = n(d.thresholdDb);
        if (n(d.minSilenceDurationSec) !== undefined) op.minSilenceDurationSec = n(d.minSilenceDurationSec);
        if (n(d.paddingSec) !== undefined) op.paddingSec = n(d.paddingSec);
        return op;
      }
      case "raw_filter":
        return { type: "raw_filter", ffmpegArgs: (d.rawArgs || "").split("\n").map((s) => s.trim()).filter(Boolean) };
      default:
        return { type: d.type };
    }
  });
}
