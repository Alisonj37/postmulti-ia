import { useRef, useState } from "react";
import { Plus, X, GripVertical } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ThumbnailStrip } from "./ThumbnailStrip";
import { OPERATION_META, MANUAL_ADD_OPERATION_TYPES, CATEGORY_ACCENT, type OperationType } from "./operationChips";
import { clamp, dragTrimStart, dragTrimEnd, formatTimecode } from "./timelineMath";

export interface TimelineChip {
  id: string;
  type: OperationType;
}

const TRACK_HEIGHT = 72;

export function Timeline({
  videoUrl,
  duration,
  trimStart,
  trimEnd,
  onTrimChange,
  currentTime,
  onSeek,
  chips,
  selectedChipId,
  onSelectChip,
  onReorderChips,
  onRemoveChip,
  onAddChip,
}: {
  videoUrl: string;
  duration: number;
  trimStart: number;
  trimEnd: number;
  onTrimChange: (start: number, end: number) => void;
  currentTime: number;
  onSeek: (t: number) => void;
  chips: TimelineChip[];
  selectedChipId: string | null;
  onSelectChip: (id: string | null) => void;
  onReorderChips: (from: number, to: number) => void;
  onRemoveChip: (id: string) => void;
  onAddChip: (type: OperationType) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: "start" | "end" | "playhead"; pxPerSecond: number } | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const draggedIndexRef = useRef<number | null>(null);

  const safeDuration = duration > 0 ? duration : 1;
  const pxPerSecond = () => (trackRef.current?.getBoundingClientRect().width ?? 0) / safeDuration;

  const beginDrag = (mode: "start" | "end" | "playhead") => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    dragRef.current = { mode, pxPerSecond: pxPerSecond() };
  };

  const onTrackPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const offsetX = clamp(e.clientX - rect.left, 0, rect.width);
    const seconds = offsetX / dragRef.current.pxPerSecond;

    if (dragRef.current.mode === "start") {
      const { start, end } = dragTrimStart(seconds, trimEnd, safeDuration);
      onTrimChange(start, end);
    } else if (dragRef.current.mode === "end") {
      const { start, end } = dragTrimEnd(trimStart, seconds, safeDuration);
      onTrimChange(start, end);
    } else {
      onSeek(clamp(seconds, 0, safeDuration));
    }
  };

  const endDrag = (e: React.PointerEvent) => {
    if (dragRef.current) (e.target as Element).releasePointerCapture(e.pointerId);
    dragRef.current = null;
  };

  const onTrackClick = (e: React.MouseEvent) => {
    if (!trackRef.current || dragRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const seconds = ((e.clientX - rect.left) / rect.width) * safeDuration;
    onSeek(clamp(seconds, 0, safeDuration));
  };

  const startPct = (trimStart / safeDuration) * 100;
  const endPct = (trimEnd / safeDuration) * 100;
  const playheadPct = (currentTime / safeDuration) * 100;

  return (
    <div className="space-y-4">
      {/* Filmstrip + trim handles + playhead */}
      <div
        ref={trackRef}
        className="relative rounded-lg overflow-visible select-none touch-none"
        style={{ height: TRACK_HEIGHT }}
        onPointerMove={onTrackPointerMove}
        onPointerUp={endDrag}
        onClick={onTrackClick}
      >
        <div className="absolute inset-0 rounded-lg overflow-hidden" style={{ border: "1px solid var(--border-subtle)" }}>
          <ThumbnailStrip videoUrl={videoUrl} durationSec={duration} />
          {/* Dim the trimmed-away regions */}
          <div className="absolute inset-y-0 left-0 bg-black/60" style={{ width: `${startPct}%` }} />
          <div className="absolute inset-y-0 right-0 bg-black/60" style={{ width: `${100 - endPct}%` }} />
        </div>

        {/* Trim handles */}
        <TrimHandle position={startPct} time={trimStart} onPointerDown={beginDrag("start")} />
        <TrimHandle position={endPct} time={trimEnd} onPointerDown={beginDrag("end")} />

        {/* Playhead */}
        <div
          className="absolute top-[-4px] bottom-[-4px] w-[2px] cursor-ew-resize"
          style={{ left: `${playheadPct}%`, background: "var(--accent-primary)", boxShadow: "var(--shadow-glow)" }}
          onPointerDown={beginDrag("playhead")}
        >
          <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full" style={{ background: "var(--accent-primary)" }} />
        </div>
      </div>

      {/* Operation chips */}
      <div className="flex flex-wrap items-center gap-2">
        {chips.map((chip, index) => {
          const meta = OPERATION_META[chip.type];
          const Icon = meta.icon;
          const accent = CATEGORY_ACCENT[meta.category];
          const selected = chip.id === selectedChipId;
          const isDragTarget = dragOverIndex === index;
          return (
            <div
              key={chip.id}
              draggable
              onDragStart={() => {
                draggedIndexRef.current = index;
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverIndex(index);
              }}
              onDragLeave={() => setDragOverIndex((cur) => (cur === index ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                const from = draggedIndexRef.current;
                setDragOverIndex(null);
                draggedIndexRef.current = null;
                if (from === null || from === index) return;
                onReorderChips(from, index);
              }}
              onDragEnd={() => {
                setDragOverIndex(null);
                draggedIndexRef.current = null;
              }}
              onClick={() => onSelectChip(chip.id)}
              className={`group flex items-center gap-1.5 rounded-full pl-2.5 pr-1.5 py-1.5 text-xs font-medium cursor-pointer transition-all ${isDragTarget ? "translate-x-1" : ""}`}
              style={{
                background: "var(--bg-elevated)",
                border: `1px solid ${selected ? accent : "var(--border-subtle)"}`,
                boxShadow: selected ? "var(--shadow-glow)" : "none",
                color: "var(--text-primary)",
              }}
            >
              <GripVertical className="w-3 h-3 opacity-40 group-hover:opacity-70" />
              <Icon className="w-3.5 h-3.5" style={{ color: accent }} />
              <span>{meta.label}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveChip(chip.id);
                }}
                className="rounded-full p-0.5 opacity-50 hover:opacity-100 hover:bg-white/10 transition"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition hover:brightness-125"
              style={{ background: "var(--gradient-accent)", color: "white" }}
            >
              <Plus className="w-3.5 h-3.5" />
              Adicionar operação
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {MANUAL_ADD_OPERATION_TYPES.map((type) => {
              const meta = OPERATION_META[type];
              const Icon = meta.icon;
              return (
                <DropdownMenuItem key={type} onClick={() => onAddChip(type)} className="gap-2">
                  <Icon className="w-4 h-4" style={{ color: CATEGORY_ACCENT[meta.category] }} />
                  {meta.label}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

function TrimHandle({ position, time, onPointerDown }: { position: number; time: number; onPointerDown: (e: React.PointerEvent) => void }) {
  const [hover, setHover] = useState(false);
  return (
    <div
      className="absolute top-[-4px] bottom-[-4px] w-2 cursor-ew-resize flex items-center justify-center"
      style={{ left: `calc(${position}% - 4px)` }}
      onPointerDown={(e) => {
        setHover(true);
        onPointerDown(e);
      }}
      onPointerUp={() => setHover(false)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <div className="w-1.5 h-full rounded-full" style={{ background: "var(--accent-primary)", boxShadow: "var(--shadow-glow)" }} />
      {hover && (
        <div
          className="absolute -top-7 px-1.5 py-0.5 rounded text-[10px] font-mono whitespace-nowrap"
          style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-accent)", color: "var(--text-primary)" }}
        >
          {formatTimecode(time)}
        </div>
      )}
    </div>
  );
}
