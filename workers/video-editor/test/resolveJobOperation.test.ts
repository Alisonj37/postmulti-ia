import { describe, it, expect } from "vitest";
import { assetUrlFor, toResolvedOperation } from "../src/resolveJobOperation";

// Regression coverage for the "Failed to parse URL from undefined" bug:
// container/server.mjs used to read rawOp.assetUrl (a field that never
// existed) instead of the operation's real field name (imageUrl/audioUrl/
// nextClipUrl), so every watermark/audio_track/concat_transition job failed
// downloading its asset.

describe("assetUrlFor", () => {
  it("reads imageUrl for watermark", () => {
    expect(assetUrlFor({ type: "watermark", imageUrl: "https://x/logo.png" })).toBe("https://x/logo.png");
  });

  it("reads audioUrl for audio_track", () => {
    expect(assetUrlFor({ type: "audio_track", audioUrl: "https://x/track.mp3" })).toBe("https://x/track.mp3");
  });

  it("reads nextClipUrl for concat_transition", () => {
    expect(assetUrlFor({ type: "concat_transition", nextClipUrl: "https://x/next.mp4" })).toBe("https://x/next.mp4");
  });

  it("returns undefined for operation types with no remote asset", () => {
    expect(assetUrlFor({ type: "trim", start: 0, end: 1 })).toBeUndefined();
    expect(assetUrlFor({ type: "raw_filter", ffmpegArgs: [] })).toBeUndefined();
    expect(assetUrlFor({ type: "burn_captions", words: [] })).toBeUndefined();
  });

  it("returns undefined instead of a made-up field name when the URL is missing", () => {
    expect(assetUrlFor({ type: "watermark" })).toBeUndefined();
  });
});

describe("toResolvedOperation", () => {
  it("carries the downloaded local path through for watermark, keeping imageUrl on the op for reference", () => {
    const resolved = toResolvedOperation({ type: "watermark", imageUrl: "https://x/logo.png", position: "south", opacity: 0.8 }, "/tmp/watermark-0.png");
    expect(resolved).toEqual({
      op: { type: "watermark", imageUrl: "https://x/logo.png", position: "south", opacity: 0.8 },
      assetPath: "/tmp/watermark-0.png",
    });
  });

  it("carries the downloaded local path through for audio_track", () => {
    const resolved = toResolvedOperation({ type: "audio_track", audioUrl: "https://x/track.mp3", mode: "mix", volume: 0.5 }, "/tmp/audio-0.mp3");
    expect(resolved).toEqual({
      op: { type: "audio_track", audioUrl: "https://x/track.mp3", mode: "mix", volume: 0.5 },
      assetPath: "/tmp/audio-0.mp3",
    });
  });

  it("carries the downloaded local path and currentDurationSec through for concat_transition", () => {
    const resolved = toResolvedOperation(
      { type: "concat_transition", nextClipUrl: "https://x/next.mp4", transition: "fade", durationSec: 1, currentDurationSec: 10 },
      "/tmp/next-0.mp4",
    );
    expect(resolved).toEqual({
      op: { type: "concat_transition", nextClipUrl: "https://x/next.mp4", transition: "fade", durationSec: 1 },
      assetPath: "/tmp/next-0.mp4",
      currentDurationSec: 10,
    });
  });

  it("passes trim and raw_filter through with no assetPath", () => {
    expect(toResolvedOperation({ type: "trim", start: 0, end: 5 })).toEqual({ op: { type: "trim", start: 0, end: 5 } });
    expect(toResolvedOperation({ type: "raw_filter", ffmpegArgs: ["-vf", "hue=s=0"] })).toEqual({
      op: { type: "raw_filter", ffmpegArgs: ["-vf", "hue=s=0"] },
    });
  });

  it("throws for an unknown operation type", () => {
    expect(() => toResolvedOperation({ type: "sparkles" })).toThrow(/desconhecida/);
  });
});
