import { describe, it, expect } from "vitest";
import {
  clamp,
  pxToSeconds,
  secondsToPx,
  formatTimecode,
  dragTrimStart,
  dragTrimEnd,
  displayRectToNativeRect,
  nativeRectToDisplayRect,
  computeContainRect,
  reorder,
} from "../components/video-editor/timelineMath";

describe("clamp", () => {
  it("clamps within range", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });
});

describe("pxToSeconds / secondsToPx", () => {
  it("round-trips", () => {
    expect(pxToSeconds(200, 20)).toBe(10);
    expect(secondsToPx(10, 20)).toBe(200);
  });

  it("returns 0 for a non-positive scale instead of dividing by zero", () => {
    expect(pxToSeconds(200, 0)).toBe(0);
  });
});

describe("formatTimecode", () => {
  it("formats seconds as mm:ss.d", () => {
    expect(formatTimecode(65.4)).toBe("01:05.4");
    expect(formatTimecode(3.06)).toBe("00:03.1");
  });

  it("floors negative/invalid input to 00:00.0", () => {
    expect(formatTimecode(-5)).toBe("00:00.0");
    expect(formatTimecode(NaN)).toBe("00:00.0");
  });
});

describe("dragTrimStart / dragTrimEnd", () => {
  it("clamps the start handle to not cross the end handle", () => {
    expect(dragTrimStart(3, 5, 10)).toEqual({ start: 3, end: 5 });
    expect(dragTrimStart(6, 5, 10)).toEqual({ start: 4.9, end: 5 });
    expect(dragTrimStart(-2, 5, 10)).toEqual({ start: 0, end: 5 });
  });

  it("clamps the end handle to not cross the start handle or the clip duration", () => {
    expect(dragTrimEnd(3, 7, 10)).toEqual({ start: 3, end: 7 });
    expect(dragTrimEnd(3, 2, 10)).toEqual({ start: 3, end: 3.1 });
    expect(dragTrimEnd(3, 15, 10)).toEqual({ start: 3, end: 10 });
  });
});

describe("displayRectToNativeRect / nativeRectToDisplayRect", () => {
  it("scales a displayed rectangle up to the video's native resolution", () => {
    const rect = displayRectToNativeRect({ x: 10, y: 10, width: 50, height: 20 }, { width: 320, height: 180 }, { width: 1280, height: 720 });
    expect(rect).toEqual({ x: 40, y: 40, width: 200, height: 80 });
  });

  it("round-trips native -> display -> native", () => {
    const native = { x: 100, y: 50, width: 300, height: 150 };
    const displayed = nativeRectToDisplayRect(native, { width: 320, height: 180 }, { width: 1280, height: 720 });
    const backToNative = displayRectToNativeRect(displayed, { width: 320, height: 180 }, { width: 1280, height: 720 });
    expect(backToNative).toEqual(native);
  });

  it("returns a zero rect instead of dividing by zero when dimensions aren't known yet", () => {
    expect(displayRectToNativeRect({ x: 1, y: 1, width: 1, height: 1 }, { width: 0, height: 0 }, { width: 1280, height: 720 })).toEqual({
      x: 0, y: 0, width: 0, height: 0,
    });
    expect(nativeRectToDisplayRect({ x: 1, y: 1, width: 1, height: 1 }, { width: 320, height: 180 }, { width: 0, height: 0 })).toEqual({
      x: 0, y: 0, width: 0, height: 0,
    });
  });
});

describe("computeContainRect", () => {
  it("letterboxes vertically when the video is wider (relative) than the box", () => {
    // Box is 16:9 (320x180); native is a wide 2:1 (1000x500) — fills full width, bars top/bottom.
    expect(computeContainRect({ width: 320, height: 180 }, { width: 1000, height: 500 })).toEqual({
      x: 0, y: 10, width: 320, height: 160,
    });
  });

  it("letterboxes horizontally (pillarboxes) for a portrait video in a landscape box", () => {
    // Box is 320x180 (16:9); native is portrait 9:16 — fills full height, bars left/right.
    const rect = computeContainRect({ width: 320, height: 180 }, { width: 9, height: 16 });
    expect(rect.y).toBe(0);
    expect(rect.height).toBe(180);
    expect(rect.x).toBeGreaterThan(0);
  });

  it("fills the box exactly when aspect ratios match", () => {
    expect(computeContainRect({ width: 320, height: 180 }, { width: 1920, height: 1080 })).toEqual({
      x: 0, y: 0, width: 320, height: 180,
    });
  });

  it("returns a zero rect when any dimension is unknown yet", () => {
    expect(computeContainRect({ width: 0, height: 0 }, { width: 1920, height: 1080 })).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});

describe("reorder", () => {
  it("moves an item forward", () => {
    expect(reorder(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
  });

  it("moves an item backward", () => {
    expect(reorder(["a", "b", "c", "d"], 3, 1)).toEqual(["a", "d", "b", "c"]);
  });

  it("is a no-op when from === to", () => {
    const items = ["a", "b", "c"];
    expect(reorder(items, 1, 1)).toBe(items);
  });

  it("is a no-op for an out-of-range fromIndex", () => {
    const items = ["a", "b", "c"];
    expect(reorder(items, 5, 0)).toBe(items);
  });
});
