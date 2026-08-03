// Pure, unit-testable math for the timeline's pointer-drag interactions
// (trim handles, playhead, delogo region) — kept free of DOM/React so drag
// math can be tested without mounting a component.

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function pxToSeconds(px: number, pxPerSecond: number): number {
  if (pxPerSecond <= 0) return 0;
  return px / pxPerSecond;
}

export function secondsToPx(seconds: number, pxPerSecond: number): number {
  return seconds * pxPerSecond;
}

/** mm:ss.d — compact enough for a floating drag badge, precise enough for frame-level trims. */
export function formatTimecode(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const m = Math.floor(safe / 60);
  const s = safe - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
}

export interface TrimDragResult {
  start: number;
  end: number;
}

/** Dragging the start handle: clamp to [0, end - minGapSec]. */
export function dragTrimStart(proposedStart: number, end: number, durationSec: number, minGapSec = 0.1): TrimDragResult {
  return { start: clamp(proposedStart, 0, end - minGapSec), end };
}

/** Dragging the end handle: clamp to [start + minGapSec, durationSec]. */
export function dragTrimEnd(start: number, proposedEnd: number, durationSec: number, minGapSec = 0.1): TrimDragResult {
  return { start, end: clamp(proposedEnd, start + minGapSec, durationSec) };
}

/** Converts an on-screen pixel rectangle (relative to the video element's displayed box) into the video's native pixel rectangle — what delogo's wire format expects. */
export function displayRectToNativeRect(
  rect: { x: number; y: number; width: number; height: number },
  displayed: { width: number; height: number },
  native: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  if (displayed.width <= 0 || displayed.height <= 0) return { x: 0, y: 0, width: 0, height: 0 };
  const scaleX = native.width / displayed.width;
  const scaleY = native.height / displayed.height;
  return {
    x: Math.round(rect.x * scaleX),
    y: Math.round(rect.y * scaleY),
    width: Math.round(rect.width * scaleX),
    height: Math.round(rect.height * scaleY),
  };
}

/** Inverse of displayRectToNativeRect — for drawing the native-pixel delogo rect back onto the displayed video box. */
export function nativeRectToDisplayRect(
  rect: { x: number; y: number; width: number; height: number },
  displayed: { width: number; height: number },
  native: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  if (native.width <= 0 || native.height <= 0) return { x: 0, y: 0, width: 0, height: 0 };
  const scaleX = displayed.width / native.width;
  const scaleY = displayed.height / native.height;
  return {
    x: rect.x * scaleX,
    y: rect.y * scaleY,
    width: rect.width * scaleX,
    height: rect.height * scaleY,
  };
}

/** Where a video's content actually lands inside its `object-contain` box (letterboxed if the aspect ratios don't match) — needed so the delogo picker's overlay lines up with the real pixels, not the (possibly larger) box around them. */
export function computeContainRect(
  box: { width: number; height: number },
  native: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  if (box.width <= 0 || box.height <= 0 || native.width <= 0 || native.height <= 0) return { x: 0, y: 0, width: 0, height: 0 };
  const boxAspect = box.width / box.height;
  const nativeAspect = native.width / native.height;
  if (nativeAspect > boxAspect) {
    const width = box.width;
    const height = width / nativeAspect;
    return { x: 0, y: (box.height - height) / 2, width, height };
  }
  const height = box.height;
  const width = height * nativeAspect;
  return { x: (box.width - width) / 2, y: 0, width, height };
}

/** Reorders an array by moving the item at `fromIndex` to `toIndex` (both clamped), used by the chip row's drag-reorder. */
export function reorder<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex || fromIndex < 0 || fromIndex >= items.length) return items;
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(clamp(toIndex, 0, next.length), 0, moved);
  return next;
}
