import { describe, it, expect } from "vitest";
import { buildClipJoinOperations, type ClipItem } from "../components/video-editor/ClipItem";

function clip(overrides: Partial<ClipItem>): ClipItem {
  return { id: Math.random().toString(36), url: "https://x/clip.mp4", type: "video", name: "clip", ...overrides };
}

describe("buildClipJoinOperations", () => {
  it("returns no operations for a single clip (nothing to join)", () => {
    expect(buildClipJoinOperations([clip({})], 10)).toEqual([]);
  });

  it("joins a second video clip with a hard cut by default, no currentDurationSec needed", () => {
    const clips = [clip({ url: "https://x/a.mp4", durationSec: 10 }), clip({ url: "https://x/b.mp4", durationSec: 5 })];
    expect(buildClipJoinOperations(clips, 10)).toEqual([{ type: "concat_transition", nextClipUrl: "https://x/b.mp4", transition: "cut" }]);
  });

  it("includes durationSec and currentDurationSec for a non-cut transition", () => {
    const clips = [
      clip({ url: "https://x/a.mp4", durationSec: 10, transitionToNext: "fade", transitionDurationSec: 2 }),
      clip({ url: "https://x/b.mp4", durationSec: 5 }),
    ];
    expect(buildClipJoinOperations(clips, 10)).toEqual([
      { type: "concat_transition", nextClipUrl: "https://x/b.mp4", transition: "fade", durationSec: 2, currentDurationSec: 10 },
    ]);
  });

  it("marks an image clip with nextClipIsImage/nextClipImageDurationSec, defaulting to 3s", () => {
    const clips = [clip({ url: "https://x/a.mp4", durationSec: 10 }), clip({ url: "https://x/photo.jpg", type: "image" })];
    expect(buildClipJoinOperations(clips, 10)).toEqual([
      { type: "concat_transition", nextClipUrl: "https://x/photo.jpg", transition: "cut", nextClipIsImage: true, nextClipImageDurationSec: 3 },
    ]);
  });

  it("honors a custom image duration", () => {
    const clips = [clip({ url: "https://x/a.mp4", durationSec: 10 }), clip({ url: "https://x/photo.jpg", type: "image", durationSec: 6 })];
    expect(buildClipJoinOperations(clips, 10)[0]).toMatchObject({ nextClipImageDurationSec: 6 });
  });

  it("accumulates running duration correctly across 3+ clips, cut vs crossfade", () => {
    const clips = [
      clip({ url: "https://x/a.mp4", durationSec: 10, transitionToNext: "cut" }),
      clip({ url: "https://x/b.mp4", durationSec: 8, transitionToNext: "fade", transitionDurationSec: 2 }),
      clip({ url: "https://x/c.mp4", durationSec: 4 }),
    ];
    const ops = buildClipJoinOperations(clips, 10);
    // op1: cut, running 10 -> 18 (no currentDurationSec on a cut)
    expect(ops[0]).toEqual({ type: "concat_transition", nextClipUrl: "https://x/b.mp4", transition: "cut" });
    // op2: fade joining c, currentDurationSec is the running total right before this op (18)
    expect(ops[1]).toEqual({ type: "concat_transition", nextClipUrl: "https://x/c.mp4", transition: "fade", durationSec: 2, currentDurationSec: 18 });
  });
});
