import { describe, it, expect } from "vitest";
import { durationProbeArgs, parseDuration, silenceDetectArgs, parseSilenceIntervals, computeKeepSegments } from "../src/silenceDetect";

describe("durationProbeArgs / parseDuration", () => {
  it("builds the ffprobe args for a bare duration on stdout", () => {
    expect(durationProbeArgs("/tmp/in.mp4")).toEqual([
      "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", "/tmp/in.mp4",
    ]);
  });

  it("parses a plain float from stdout", () => {
    expect(parseDuration("12.345600\n")).toBeCloseTo(12.3456);
  });

  it("throws a clear error when ffprobe didn't return a number", () => {
    expect(() => parseDuration("N/A\n")).toThrow(/duração/);
  });
});

describe("silenceDetectArgs", () => {
  it("builds the -af silencedetect args, decoding to null", () => {
    expect(silenceDetectArgs("/tmp/in.mp4", -30, 0.5)).toEqual([
      "-i", "/tmp/in.mp4", "-af", "silencedetect=noise=-30dB:d=0.5", "-f", "null", "-",
    ]);
  });
});

describe("parseSilenceIntervals", () => {
  it("pairs up silence_start/silence_end lines from ffmpeg's stderr", () => {
    const stderr = [
      "[silencedetect @ 0x1] silence_start: 2.5",
      "[silencedetect @ 0x1] silence_end: 4.1 | silence_duration: 1.6",
      "[silencedetect @ 0x1] silence_start: 10",
      "[silencedetect @ 0x1] silence_end: 12.25 | silence_duration: 2.25",
    ].join("\n");
    expect(parseSilenceIntervals(stderr)).toEqual([
      { start: 2.5, end: 4.1 },
      { start: 10, end: 12.25 },
    ]);
  });

  it("returns an empty array when no silence was detected", () => {
    expect(parseSilenceIntervals("frame=  120 fps=30\n")).toEqual([]);
  });

  it("drops a trailing silence_start with no matching silence_end (clip ended mid-silence)", () => {
    const stderr = "[silencedetect] silence_start: 5\n[silencedetect] silence_end: 7 | silence_duration: 2\n[silencedetect] silence_start: 20\n";
    expect(parseSilenceIntervals(stderr)).toEqual([{ start: 5, end: 7 }]);
  });
});

describe("computeKeepSegments", () => {
  it("keeps everything when there's no silence at all", () => {
    expect(computeKeepSegments(10, [])).toEqual([{ start: 0, end: 10 }]);
  });

  it("keeps the segments around a silence in the middle", () => {
    expect(computeKeepSegments(10, [{ start: 4, end: 6 }], { paddingSec: 0 })).toEqual([
      { start: 0, end: 4 },
      { start: 6, end: 10 },
    ]);
  });

  it("drops the leading segment when silence starts at 0", () => {
    expect(computeKeepSegments(10, [{ start: 0, end: 3 }], { paddingSec: 0 })).toEqual([{ start: 3, end: 10 }]);
  });

  it("drops the trailing segment when silence runs to the end", () => {
    expect(computeKeepSegments(10, [{ start: 7, end: 10 }], { paddingSec: 0 })).toEqual([{ start: 0, end: 7 }]);
  });

  it("shrinks silence inward by paddingSec so cuts don't clip speech at the boundary", () => {
    expect(computeKeepSegments(10, [{ start: 4, end: 6 }], { paddingSec: 0.2 })).toEqual([
      { start: 0, end: 4.2 },
      { start: 5.8, end: 10 },
    ]);
  });

  it("merges two overlapping silence intervals into one gap instead of a negative-length sliver between them", () => {
    expect(computeKeepSegments(10, [{ start: 4, end: 5.5 }, { start: 5, end: 6 }], { paddingSec: 0 })).toEqual([
      { start: 0, end: 4 },
      { start: 6, end: 10 },
    ]);
  });

  it("returns an empty array when the entire clip is silent", () => {
    expect(computeKeepSegments(10, [{ start: 0, end: 10 }], { paddingSec: 0 })).toEqual([]);
  });

  it("filters out a tiny kept sliver between two silences, keeping the larger segment", () => {
    // Silence [2,2.98] then [3,10] leaves only a 0.02s non-silent sliver at
    // [2.98,3] — too small to be worth keeping as its own segment.
    expect(
      computeKeepSegments(10, [{ start: 2, end: 2.98 }, { start: 3, end: 10 }], { paddingSec: 0, minKeepSegmentSec: 0.05 }),
    ).toEqual([{ start: 0, end: 2 }]);
  });
});
