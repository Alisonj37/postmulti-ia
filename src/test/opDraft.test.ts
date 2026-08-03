import { describe, it, expect } from "vitest";
import { buildOperationsPayload, newDraft, n } from "../components/video-editor/opDraft";

describe("n", () => {
  it("parses a numeric string", () => {
    expect(n("1.5")).toBe(1.5);
  });
  it("returns undefined for blank/invalid input", () => {
    expect(n(undefined)).toBeUndefined();
    expect(n("")).toBeUndefined();
    expect(n("  ")).toBeUndefined();
    expect(n("abc")).toBeUndefined();
  });
});

describe("buildOperationsPayload", () => {
  it("builds a trim operation, defaulting missing bounds to 0", () => {
    expect(buildOperationsPayload([{ ...newDraft("trim"), start: "1.5", end: "3" }])).toEqual([{ type: "trim", start: 1.5, end: 3 }]);
    expect(buildOperationsPayload([newDraft("trim")])).toEqual([{ type: "trim", start: 0, end: 0 }]);
  });

  it("builds burn_captions with only the style fields the user actually set", () => {
    expect(buildOperationsPayload([newDraft("burn_captions")])).toEqual([{ type: "burn_captions" }]);
    expect(buildOperationsPayload([{ ...newDraft("burn_captions"), fontSize: "40", highlightColor: "#FFD60A" }])).toEqual([
      { type: "burn_captions", style: { fontSize: 40, highlightColor: "#FFD60A" } },
    ]);
  });

  it("builds watermark with sensible defaults", () => {
    expect(buildOperationsPayload([{ ...newDraft("watermark"), imageUrl: "https://x/logo.png" }])).toEqual([
      { type: "watermark", imageUrl: "https://x/logo.png", position: "southeast", opacity: 1 },
    ]);
  });

  it("builds delogo from the picked rectangle", () => {
    expect(buildOperationsPayload([{ ...newDraft("delogo"), x: "10", y: "20", width: "100", height: "50" }])).toEqual([
      { type: "delogo", x: 10, y: 20, width: 100, height: 50 },
    ]);
  });

  it("builds chromakey with only the fields the user set, defaults left to the backend", () => {
    expect(buildOperationsPayload([newDraft("chromakey")])).toEqual([{ type: "chromakey" }]);
    expect(buildOperationsPayload([{ ...newDraft("chromakey"), similarity: "0.25", backgroundColor: "#000000" }])).toEqual([
      { type: "chromakey", similarity: 0.25, backgroundColor: "#000000" },
    ]);
  });

  it("builds silence_trim with only the fields the user set", () => {
    expect(buildOperationsPayload([newDraft("silence_trim")])).toEqual([{ type: "silence_trim" }]);
    expect(buildOperationsPayload([{ ...newDraft("silence_trim"), thresholdDb: "-35", paddingSec: "0.2" }])).toEqual([
      { type: "silence_trim", thresholdDb: -35, paddingSec: 0.2 },
    ]);
  });

  it("builds concat_transition, omitting durationSec for a hard cut", () => {
    expect(buildOperationsPayload([{ ...newDraft("concat_transition"), nextClipUrl: "https://x/next.mp4", transition: "cut" }])).toEqual([
      { type: "concat_transition", nextClipUrl: "https://x/next.mp4", transition: "cut" },
    ]);
  });

  it("builds audio_track with default mode/volume", () => {
    expect(buildOperationsPayload([{ ...newDraft("audio_track"), audioUrl: "https://x/track.mp3" }])).toEqual([
      { type: "audio_track", audioUrl: "https://x/track.mp3", mode: "mix", volume: 1 },
    ]);
  });

  it("splits raw_filter's textarea into one ffmpeg arg per line, dropping blank lines", () => {
    expect(buildOperationsPayload([{ ...newDraft("raw_filter"), rawArgs: "-vf\nhue=s=0\n\n" }])).toEqual([
      { type: "raw_filter", ffmpegArgs: ["-vf", "hue=s=0"] },
    ]);
  });
});
