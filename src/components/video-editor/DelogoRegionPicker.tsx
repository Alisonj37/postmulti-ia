import { useRef } from "react";
import { displayRectToNativeRect, nativeRectToDisplayRect, clamp } from "./timelineMath";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Draggable/resizable rectangle overlaid on the paused preview, for picking
 * a delogo region. Wire format is native pixels (see types.ts's delogo op),
 * converted here so the caller never has to think about display-vs-native
 * scaling. One resize handle (bottom-right) rather than all four corners —
 * a deliberate scope cut for this first slice, not an oversight: it covers
 * the common case (drag to roughly the logo, resize once) without the
 * extra interaction surface of four independent handles.
 */
export function DelogoRegionPicker({
  region,
  onChange,
  displayedSize,
  nativeSize,
}: {
  region: Rect;
  onChange: (region: Rect) => void;
  displayedSize: { width: number; height: number };
  nativeSize: { width: number; height: number };
}) {
  const dragState = useRef<{ mode: "move" | "resize"; startX: number; startY: number; startRect: Rect } | null>(null);

  if (displayedSize.width <= 0 || displayedSize.height <= 0) return null;

  const display = nativeRectToDisplayRect(region, displayedSize, nativeSize);

  const commit = (next: Rect) => {
    const clamped = {
      x: clamp(next.x, 0, displayedSize.width - 4),
      y: clamp(next.y, 0, displayedSize.height - 4),
      width: clamp(next.width, 4, displayedSize.width - next.x),
      height: clamp(next.height, 4, displayedSize.height - next.y),
    };
    onChange(displayRectToNativeRect(clamped, displayedSize, nativeSize));
  };

  const startDrag = (mode: "move" | "resize") => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    dragState.current = { mode, startX: e.clientX, startY: e.clientY, startRect: display };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragState.current) return;
    const { mode, startX, startY, startRect } = dragState.current;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (mode === "move") {
      commit({ ...startRect, x: startRect.x + dx, y: startRect.y + dy });
    } else {
      commit({ ...startRect, width: startRect.width + dx, height: startRect.height + dy });
    }
  };

  const endDrag = (e: React.PointerEvent) => {
    if (dragState.current) (e.target as Element).releasePointerCapture(e.pointerId);
    dragState.current = null;
  };

  return (
    <div
      className="absolute cursor-move"
      style={{
        left: display.x,
        top: display.y,
        width: display.width,
        height: display.height,
        border: "2px solid var(--accent-secondary)",
        background: "rgba(123, 97, 255, 0.15)",
        boxShadow: "0 0 0 9999px rgba(0,0,0,0.35)",
      }}
      onPointerDown={startDrag("move")}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
    >
      <div
        className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-sm cursor-nwse-resize"
        style={{ background: "var(--accent-secondary)", boxShadow: "var(--shadow-glow)" }}
        onPointerDown={startDrag("resize")}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
      />
    </div>
  );
}
