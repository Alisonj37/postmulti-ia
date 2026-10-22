import { useRef, useState, useEffect, useMemo, useCallback } from "react";
import {
  Scissors,
  Trash2,
  Plus,
  ZoomIn,
  ZoomOut,
  Maximize2,
  GripVertical,
  Film,
  Image as ImageIcon,
  Sparkles,
  Type,
  Music,
  Check,
  ChevronRight,
  MoveHorizontal,
  Clock,
  Layers,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Slider } from "@/components/ui/slider";
import { toast } from "sonner";
import type { ClipItem, ClipTransition } from "./ClipItem";
import { DEFAULT_IMAGE_DURATION_SEC } from "./ClipItem";
import { buildSegments, totalDuration, locate, type Segment } from "./sequence";
import { formatTimecode, clamp } from "./timelineMath";
import { OPERATION_META, MANUAL_ADD_OPERATION_TYPES, CATEGORY_ACCENT, type OperationType } from "./operationChips";
import type { OpDraft } from "./opDraft";
import { ThumbnailStrip } from "./ThumbnailStrip";

const TRANSITIONS: { value: ClipTransition; label: string }[] = [
  { value: "cut", label: "Corte seco" },
  { value: "fade", label: "Fade (Dissolver)" },
  { value: "wipeleft", label: "Wipe ← (Deslizar)" },
  { value: "wiperight", label: "Wipe → (Deslizar)" },
];

export interface CapCutTimelineProps {
  clips: ClipItem[];
  onClipsChange: (clips: ClipItem[]) => void;
  selectedClipId: string | null;
  onSelectClip: (clipId: string | null) => void;

  chips: OpDraft[];
  onChipsChange: (chips: OpDraft[]) => void;
  selectedChipId: string | null;
  onSelectChip: (chipId: string | null) => void;

  firstClipTrim: { start: number; end: number };
  onFirstClipTrimChange: (start: number, end: number) => void;

  currentTime: number;
  duration: number; // total duration in seconds
  onSeek: (seconds: number) => void;

  onAddMediaClick?: () => void;
  onAddOperation?: (type: OperationType) => void;
}

export function CapCutTimeline({
  clips,
  onClipsChange,
  selectedClipId,
  onSelectClip,
  chips,
  onChipsChange,
  selectedChipId,
  onSelectChip,
  firstClipTrim,
  onFirstClipTrimChange,
  currentTime,
  duration,
  onSeek,
  onAddMediaClick,
  onAddOperation,
}: CapCutTimelineProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  // Zoom factor: 1.0 = normal (e.g. 35px per second), ranges from 0.5 to 2.5
  const [zoom, setZoom] = useState(1.0);

  // Drag and drop state for clips reordering
  const [draggedClipIndex, setDraggedClipIndex] = useState<number | null>(null);
  const [dragOverClipIndex, setDragOverClipIndex] = useState<number | null>(null);

  // Resize/Trim drag state for a clip
  const [resizingClip, setResizingClip] = useState<{
    clipId: string;
    handle: "left" | "right";
    initialX: number;
    initialDuration: number;
    initialStart: number;
    initialEnd: number;
  } | null>(null);
  const [resizeTooltip, setResizeTooltip] = useState<{ x: number; text: string } | null>(null);

  // Playhead dragging state
  const isDraggingPlayhead = useRef(false);

  // Segments calculation for exact sequence timing
  const segments = useMemo(() => buildSegments(clips, firstClipTrim), [clips, firstClipTrim]);
  const seqTotal = useMemo(() => Math.max(totalDuration(segments), duration, 1), [segments, duration]);

  // Pixels per second based on zoom: at 1.0x, ~36px per second, min width guaranteed
  const basePxPerSecond = 36;
  const pxPerSecond = basePxPerSecond * zoom;
  const timelineContentWidth = Math.max(seqTotal * pxPerSecond + 160, 600);

  // Time ruler ticks calculation
  const rulerTicks = useMemo(() => {
    // Pick interval according to zoom
    const intervalSec = zoom >= 1.5 ? 1 : zoom >= 0.8 ? 2 : 5;
    const count = Math.ceil(seqTotal / intervalSec) + 2;
    const ticks = [];
    for (let i = 0; i <= count; i++) {
      const time = i * intervalSec;
      ticks.push({ time, x: time * pxPerSecond });
    }
    return ticks;
  }, [seqTotal, pxPerSecond, zoom]);

  // Handle click or drag on the ruler / timeline background to seek
  const handleSeekFromEvent = useCallback(
    (clientX: number) => {
      if (!scrollAreaRef.current) return;
      const rect = scrollAreaRef.current.getBoundingClientRect();
      const scrollLeft = scrollAreaRef.current.scrollLeft;
      const clickX = clientX - rect.left + scrollLeft;
      const targetSec = clamp(clickX / pxPerSecond, 0, seqTotal);
      onSeek(targetSec);
    },
    [pxPerSecond, seqTotal, onSeek],
  );

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    isDraggingPlayhead.current = true;
    (e.target as Element).setPointerCapture(e.pointerId);
    handleSeekFromEvent(e.clientX);
  };

  const handleRulerPointerMove = (e: React.PointerEvent) => {
    if (isDraggingPlayhead.current) {
      handleSeekFromEvent(e.clientX);
    }
  };

  const handleRulerPointerUp = (e: React.PointerEvent) => {
    if (isDraggingPlayhead.current) {
      isDraggingPlayhead.current = false;
      try {
        (e.target as Element).releasePointerCapture(e.pointerId);
      } catch {
        /* pointer already released */
      }
    }
  };

  // ── Drag & Drop Clip Reordering ───────────────────────────────────
  const handleClipDragStart = (e: React.DragEvent, index: number) => {
    setDraggedClipIndex(index);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", clips[index].id);
  };

  const handleClipDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedClipIndex === null || draggedClipIndex === index) return;
    setDragOverClipIndex(index);
  };

  const handleClipDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedClipIndex === null || draggedClipIndex === targetIndex) {
      setDraggedClipIndex(null);
      setDragOverClipIndex(null);
      return;
    }
    const next = [...clips];
    const [moved] = next.splice(draggedClipIndex, 1);
    next.splice(targetIndex, 0, moved);
    onClipsChange(next);
    setDraggedClipIndex(null);
    setDragOverClipIndex(null);
    toast.success(`Ordem dos clipes atualizada! ("${moved.name}")`);
  };

  const handleClipDragEnd = () => {
    setDraggedClipIndex(null);
    setDragOverClipIndex(null);
  };

  // ── Clip Resize / Trimming (Adjust Duration) ──────────────────────
  const startClipResize = (e: React.PointerEvent, clip: ClipItem, handle: "left" | "right") => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const initialDuration =
      clip.type === "image"
        ? clip.durationSec ?? DEFAULT_IMAGE_DURATION_SEC
        : clip.durationSec ?? 5;

    setResizingClip({
      clipId: clip.id,
      handle,
      initialX: e.clientX,
      initialDuration,
      initialStart: firstClipTrim.start,
      initialEnd: firstClipTrim.end,
    });
  };

  const onResizePointerMove = (e: React.PointerEvent) => {
    if (!resizingClip) return;
    const deltaX = e.clientX - resizingClip.initialX;
    const deltaSec = deltaX / pxPerSecond;
    const targetClipIndex = clips.findIndex((c) => c.id === resizingClip.clipId);
    if (targetClipIndex === -1) return;

    const clip = clips[targetClipIndex];

    if (resizingClip.handle === "right") {
      // Adjusting end / duration of clip
      if (targetClipIndex === 0 && clip.type === "video") {
        // First video clip: adjust trimEnd
        const newEnd = clamp(
          resizingClip.initialEnd + deltaSec,
          firstClipTrim.start + 0.2,
          clip.durationSec || 9999,
        );
        onFirstClipTrimChange(firstClipTrim.start, newEnd);
        const currentLen = newEnd - firstClipTrim.start;
        setResizeTooltip({ x: e.clientX, text: `Duração: ${formatTimecode(currentLen)}` });
      } else {
        // Other clip or image: adjust durationSec directly
        const newDuration = Math.max(0.5, resizingClip.initialDuration + deltaSec);
        const updated = clips.map((c) =>
          c.id === clip.id ? { ...c, durationSec: Number(newDuration.toFixed(2)) } : c,
        );
        onClipsChange(updated);
        setResizeTooltip({ x: e.clientX, text: `Duração: ${formatTimecode(newDuration)}` });
      }
    } else {
      // Left handle: adjust in-point (start) of first clip
      if (targetClipIndex === 0) {
        const newStart = clamp(
          resizingClip.initialStart + deltaSec,
          0,
          firstClipTrim.end - 0.2,
        );
        onFirstClipTrimChange(newStart, firstClipTrim.end);
        const currentLen = firstClipTrim.end - newStart;
        setResizeTooltip({ x: e.clientX, text: `Início: ${formatTimecode(newStart)} (Total: ${formatTimecode(currentLen)})` });
      }
    }
  };

  const endClipResize = (e: React.PointerEvent) => {
    if (resizingClip) {
      try {
        (e.target as Element).releasePointerCapture(e.pointerId);
      } catch {
        /* released */
      }
      setResizingClip(null);
      setResizeTooltip(null);
      toast.success("Duração ajustada!");
    }
  };

  // ── Split Tool (Dividir no cursor) ────────────────────────────────
  const handleSplit = () => {
    if (clips.length === 0) return;
    const loc = locate(segments, currentTime);
    if (!loc) {
      toast.info("Posicione o cursor sobre um clipe para cortar.");
      return;
    }

    const seg = segments[loc.index];
    const clip = clips[loc.index];
    const splitPoint = loc.localTime;

    if (splitPoint <= seg.inPoint + 0.2 || splitPoint >= seg.outPoint - 0.2) {
      toast.info("Posicione a agulha no interior do clipe (mínimo 0.2s da borda).");
      return;
    }

    if (loc.index === 0 && clip.type === "video") {
      // Split first clip: adjust trimEnd of clip 0, create clip 1 with rest
      const originalEnd = firstClipTrim.end;
      onFirstClipTrimChange(firstClipTrim.start, splitPoint);

      const splitClip: ClipItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        url: clip.url,
        type: "video",
        name: `${clip.name} (Parte 2)`,
        durationSec: originalEnd - splitPoint,
        transitionToNext: clip.transitionToNext,
      };

      const updated = [clip, splitClip, ...clips.slice(1)];
      onClipsChange(updated);
      toast.success(`Clipe dividido em ${formatTimecode(currentTime)}!`);
    } else {
      // Split an image or sub-clip
      const firstPartDuration = splitPoint - seg.inPoint;
      const secondPartDuration = seg.outPoint - splitPoint;

      const clip1: ClipItem = {
        ...clip,
        durationSec: Number(firstPartDuration.toFixed(2)),
      };
      const clip2: ClipItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        url: clip.url,
        type: clip.type,
        name: `${clip.name} (Parte 2)`,
        durationSec: Number(secondPartDuration.toFixed(2)),
        transitionToNext: clip.transitionToNext,
      };

      const updated = [
        ...clips.slice(0, loc.index),
        clip1,
        clip2,
        ...clips.slice(loc.index + 1),
      ];
      onClipsChange(updated);
      toast.success(`Clipe dividido em ${formatTimecode(currentTime)}!`);
    }
  };

  // ── Delete Selected Item ──────────────────────────────────────────
  const handleDeleteSelected = () => {
    if (selectedChipId) {
      onChipsChange(chips.filter((c) => c.id !== selectedChipId));
      onSelectChip(null);
      toast.success("Efeito removido da timeline.");
      return;
    }

    if (selectedClipId) {
      if (clips.length <= 1) {
        toast.error("O projeto precisa conter ao menos um clipe.");
        return;
      }
      const updated = clips.filter((c) => c.id !== selectedClipId);
      onClipsChange(updated);
      onSelectClip(null);
      toast.success("Clipe removido da sequência.");
    }
  };

  // ── Transition Change between Clipes ──────────────────────────────
  const handleTransitionChange = (clipIndex: number, transition: ClipTransition) => {
    const updated = clips.map((c, i) =>
      i === clipIndex ? { ...c, transitionToNext: transition } : c,
    );
    onClipsChange(updated);
    toast.success(`Transição alterada para ${transition}!`);
  };

  // Playhead position in pixels
  const playheadX = currentTime * pxPerSecond;

  return (
    <div
      ref={containerRef}
      className="flex flex-col bg-[#080B12] border border-slate-800/90 rounded-xl overflow-hidden shadow-2xl select-none"
      onPointerMove={onResizePointerMove}
      onPointerUp={endClipResize}
    >
      {/* ── Timeline Pro Toolbar ──────────────────────────────────── */}
      <div className="h-11 px-4 bg-[#0D111A] border-b border-slate-800/80 flex items-center justify-between gap-3 shrink-0">
        {/* Left Action Buttons */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleSplit}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 hover:text-cyan-400 text-xs font-medium transition-all active:scale-95"
            title="Dividir clipe na agulha atual (Split)"
          >
            <Scissors className="w-3.5 h-3.5 text-cyan-400" />
            <span>Dividir</span>
          </button>

          {(selectedChipId || selectedClipId) && (
            <button
              onClick={handleDeleteSelected}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-950/40 hover:bg-red-900/60 border border-red-800/40 text-red-300 text-xs font-medium transition-all active:scale-95"
              title="Excluir item selecionado da timeline"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Excluir</span>
            </button>
          )}

          <div className="w-px h-4 bg-slate-800 mx-1" />

          {/* Add Operation Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs font-medium transition-colors">
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar Efeito / Legenda</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="bg-[#0F1420] border-slate-800 text-slate-200">
              {MANUAL_ADD_OPERATION_TYPES.map((type) => {
                const meta = OPERATION_META[type];
                const Icon = meta.icon;
                return (
                  <DropdownMenuItem
                    key={type}
                    onClick={() => onAddOperation?.(type)}
                    className="gap-2.5 text-xs focus:bg-slate-800 focus:text-slate-100 cursor-pointer"
                  >
                    <Icon className="w-3.5 h-3.5" style={{ color: CATEGORY_ACCENT[meta.category] }} />
                    <div>
                      <div className="font-medium">{meta.label}</div>
                      <div className="text-[10px] text-slate-500">{meta.category}</div>
                    </div>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          {onAddMediaClick && (
            <button
              onClick={onAddMediaClick}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-slate-100 text-xs font-medium transition-colors"
              title="Adicionar mais vídeos ou imagens à sequência"
            >
              <Film className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden sm:inline">Adicionar Mídia</span>
            </button>
          )}
        </div>

        {/* Center: Monospace Timecode Display */}
        <div className="font-mono text-xs tabular-nums text-slate-400 hidden sm:flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="text-cyan-400 font-semibold">{formatTimecode(currentTime)}</span>
          <span className="text-slate-600">/</span>
          <span className="text-slate-300">{formatTimecode(seqTotal)}</span>
        </div>

        {/* Right: Zoom Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
            title="Reduzir Zoom (-)"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <div className="w-20 hidden md:block">
            <Slider
              value={[zoom * 100]}
              min={50}
              max={250}
              step={10}
              onValueChange={([val]) => setZoom(val / 100)}
              className="cursor-pointer"
            />
          </div>

          <button
            onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
            title="Aumentar Zoom (+)"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => setZoom(1.0)}
            className="text-[11px] px-1.5 py-0.5 rounded bg-slate-800/80 hover:bg-slate-800 text-slate-400 hover:text-slate-200 font-mono transition-colors"
            title="Redefinir Zoom para 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
        </div>
      </div>

      {/* ── Scrollable Multi-Track Deck ───────────────────────────── */}
      <div
        ref={scrollAreaRef}
        className="relative overflow-x-auto overflow-y-hidden max-h-[340px] focus:outline-none scrollbar-thin scrollbar-thumb-slate-800 scrollbar-track-transparent"
      >
        <div
          className="relative min-h-[220px] pb-6"
          style={{ width: `${timelineContentWidth}px` }}
        >
          {/* 1. Timecode Ruler */}
          <div
            ref={rulerRef}
            onPointerDown={handleRulerPointerDown}
            onPointerMove={handleRulerPointerMove}
            onPointerUp={handleRulerPointerUp}
            className="h-7 bg-[#0A0D15] border-b border-slate-800/80 relative cursor-pointer select-none"
          >
            {rulerTicks.map(({ time, x }) => (
              <div
                key={time}
                className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                style={{ left: `${x}px` }}
              >
                <span className="text-[10px] font-mono text-slate-500 pl-1 pt-0.5 tabular-nums">
                  {formatTimecode(time)}
                </span>
                <div className="w-px h-2 bg-slate-700/80" />
              </div>
            ))}
          </div>

          {/* 2. Track 1: FX, Captions & Events (Efeitos / Legendas) */}
          <div className="p-2 border-b border-slate-800/60 bg-[#070A10]/70 min-h-[46px] flex items-center gap-2">
            <div className="w-16 text-[10px] uppercase font-semibold text-slate-500 tracking-wider shrink-0 flex items-center gap-1">
              <Type className="w-3 h-3 text-cyan-400" /> FX / Texto
            </div>

            <div className="flex-1 flex flex-wrap items-center gap-2">
              {chips.length === 0 ? (
                <span className="text-[11px] text-slate-600 italic">
                  Nenhum efeito ou legenda aplicada. Clique em "+ Adicionar Efeito" acima.
                </span>
              ) : (
                chips.map((chip, index) => {
                  const meta = OPERATION_META[chip.type];
                  const Icon = meta.icon;
                  const accent = CATEGORY_ACCENT[meta.category];
                  const isSelected = chip.id === selectedChipId;

                  return (
                    <div
                      key={chip.id}
                      onClick={() => onSelectChip(chip.id)}
                      className={`group flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all border shadow-sm ${
                        isSelected
                          ? "ring-2 ring-cyan-400/80 bg-slate-800 text-white"
                          : "bg-slate-900/90 hover:bg-slate-800 border-slate-800 text-slate-300"
                      }`}
                      style={{
                        borderColor: isSelected ? accent : undefined,
                      }}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
                      <span className="truncate max-w-[140px]">{meta.label}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onChipsChange(chips.filter((c) => c.id !== chip.id));
                          if (selectedChipId === chip.id) onSelectChip(null);
                        }}
                        className="opacity-40 group-hover:opacity-100 hover:text-red-400 p-0.5 rounded transition-opacity ml-1"
                        title="Remover efeito"
                      >
                        ×
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* 3. Track 2: Main Video & Clip Strip (Trilha de Clipes V1) */}
          <div className="p-2 border-b border-slate-800/60 bg-[#06080E] relative min-h-[96px] flex items-center">
            <div className="w-16 text-[10px] uppercase font-semibold text-slate-500 tracking-wider shrink-0 flex items-center gap-1 self-start pt-4">
              <Film className="w-3 h-3 text-blue-400" /> Vídeo
            </div>

            {/* Sequence of Clips on Timeline */}
            <div className="flex items-center gap-1.5">
              {clips.map((clip, index) => {
                const seg = segments[index];
                const clipDuration = seg ? seg.duration : (clip.durationSec || 5);
                // Proportional width on timeline, minimum 110px
                const clipWidth = Math.max(clipDuration * pxPerSecond, 110);
                const isSelected = clip.id === selectedClipId;
                const isDragOver = dragOverClipIndex === index;
                const isBeingDragged = draggedClipIndex === index;

                return (
                  <div key={clip.id} className="flex items-center shrink-0">
                    {/* The Clip Block */}
                    <div
                      draggable
                      onDragStart={(e) => handleClipDragStart(e, index)}
                      onDragOver={(e) => handleClipDragOver(e, index)}
                      onDrop={(e) => handleClipDrop(e, index)}
                      onDragEnd={handleClipDragEnd}
                      onClick={() => onSelectClip(clip.id)}
                      className={`relative group rounded-lg h-20 overflow-hidden cursor-pointer select-none transition-all flex flex-col justify-between border ${
                        isSelected
                          ? "ring-2 ring-cyan-400 border-cyan-400 bg-slate-900 shadow-lg shadow-cyan-500/10"
                          : "border-slate-800 bg-slate-900/90 hover:border-slate-700 hover:bg-slate-800/80"
                      } ${isDragOver ? "translate-x-2 border-cyan-400" : ""} ${
                        isBeingDragged ? "opacity-30 scale-95" : ""
                      }`}
                      style={{ width: `${clipWidth}px` }}
                      title={`Clique para selecionar · Arraste para reordenar · Puxe as laterais para ajustar duração`}
                    >
                      {/* Video Thumbnails Strip / Filmstrip texture */}
                      {clip.type === "video" ? (
                        <div className="absolute inset-0 opacity-40 group-hover:opacity-60 transition-opacity">
                          <ThumbnailStrip videoUrl={clip.url} durationSec={clipDuration} />
                        </div>
                      ) : (
                        <div
                          className="absolute inset-0 opacity-20"
                          style={{
                            background:
                              "repeating-linear-gradient(45deg, #1e293b 0, #1e293b 10px, #0f172a 10px, #0f172a 20px)",
                          }}
                        />
                      )}

                      {/* Header Badge */}
                      <div className="relative z-10 px-2 py-1 bg-black/60 backdrop-blur-sm flex items-center justify-between text-[11px] font-medium text-slate-200">
                        <div className="flex items-center gap-1.5 truncate">
                          <GripVertical className="w-3 h-3 text-slate-500 cursor-grab active:cursor-grabbing shrink-0" />
                          {clip.type === "video" ? (
                            <Film className="w-3 h-3 text-cyan-400 shrink-0" />
                          ) : (
                            <ImageIcon className="w-3 h-3 text-emerald-400 shrink-0" />
                          )}
                          <span className="truncate">{clip.name}</span>
                        </div>

                        <span className="font-mono text-[10px] text-cyan-300 font-semibold tabular-nums shrink-0 ml-1">
                          {formatTimecode(clipDuration)}
                        </span>
                      </div>

                      {/* Bottom Order Badge */}
                      <div className="relative z-10 px-2 py-0.5 flex items-center justify-between text-[10px] text-slate-400 font-mono">
                        <span className="bg-black/50 px-1 rounded">#{index + 1}</span>
                        <span className="text-[9px] text-slate-500 uppercase">{clip.type}</span>
                      </div>

                      {/* Left Trim Handle (only for first clip or adjustable clips) */}
                      {index === 0 && (
                        <div
                          onPointerDown={(e) => startClipResize(e, clip, "left")}
                          className="absolute inset-y-0 left-0 w-3 bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center justify-center cursor-ew-resize z-20 transition-all opacity-80 hover:opacity-100 shadow-sm"
                          title="Arrastar para aparar início do clipe"
                        >
                          <div className="w-0.5 h-6 bg-slate-950 rounded-full" />
                        </div>
                      )}

                      {/* Right Duration Handle (for every clip to adjust duration) */}
                      <div
                        onPointerDown={(e) => startClipResize(e, clip, "right")}
                        className="absolute inset-y-0 right-0 w-3 bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center justify-center cursor-ew-resize z-20 transition-all opacity-80 hover:opacity-100 shadow-sm"
                        title="Arrastar para estender ou encurtar a duração"
                      >
                        <div className="w-0.5 h-6 bg-slate-950 rounded-full" />
                      </div>
                    </div>

                    {/* CapCut Transition Connector Button Between Adjacent Clips */}
                    {index < clips.length - 1 && (
                      <div className="px-1 z-10 shrink-0">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              className={`w-6 h-6 rounded-md flex items-center justify-center text-[10px] font-bold transition-all border shadow-sm ${
                                clip.transitionToNext && clip.transitionToNext !== "cut"
                                  ? "bg-cyan-500 text-slate-950 border-cyan-400 shadow-cyan-500/30"
                                  : "bg-slate-800/90 text-slate-400 hover:text-slate-100 hover:bg-slate-700 border-slate-700"
                              }`}
                              title={`Transição entre clipes: ${clip.transitionToNext || "Corte seco"}`}
                            >
                              ⧓
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="center" className="bg-[#0F1420] border-slate-800 text-slate-200">
                            <div className="px-2 py-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                              Transição com o próximo clipe
                            </div>
                            {TRANSITIONS.map((t) => (
                              <DropdownMenuItem
                                key={t.value}
                                onClick={() => handleTransitionChange(index, t.value)}
                                className="text-xs cursor-pointer focus:bg-slate-800 focus:text-slate-100 flex items-center justify-between"
                              >
                                <span>{t.label}</span>
                                {clip.transitionToNext === t.value && (
                                  <Check className="w-3.5 h-3.5 text-cyan-400" />
                                )}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Track 3: Audio Waveform Track (Trilha de Áudio A1) */}
          <div className="p-2 bg-[#070A10]/50 min-h-[40px] flex items-center gap-2">
            <div className="w-16 text-[10px] uppercase font-semibold text-slate-500 tracking-wider shrink-0 flex items-center gap-1">
              <Music className="w-3 h-3 text-emerald-400" /> Áudio
            </div>

            <div className="flex-1 h-6 rounded-md bg-slate-900/60 border border-slate-800/60 overflow-hidden flex items-center px-3 relative">
              <div
                className="w-full h-2 rounded opacity-50"
                style={{
                  background:
                    "repeating-linear-gradient(90deg, #10b981 0px, #10b981 2px, transparent 2px, transparent 4px)",
                }}
              />
              <span className="absolute right-2 text-[10px] font-mono text-slate-500">
                Áudio original integrado
              </span>
            </div>
          </div>

          {/* 5. Synchronized Playhead (Agulha Vermelha/Ciano da CapCut) */}
          <div
            className="absolute top-0 bottom-0 w-[2px] pointer-events-none z-30 transition-transform duration-75"
            style={{
              left: `${playheadX}px`,
              background: "#00C8FF",
              boxShadow: "0 0 10px #00C8FF, 0 0 20px rgba(0,200,255,0.4)",
            }}
          >
            {/* Playhead Head (Cabecinha da agulha no topo) */}
            <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-3.5 h-3.5 bg-cyan-400 rounded-sm rotate-45 shadow-md flex items-center justify-center">
              <div className="w-1 h-1 bg-slate-950 rounded-full" />
            </div>
          </div>

          {/* Floating Resize Tooltip */}
          {resizeTooltip && (
            <div
              className="fixed z-50 pointer-events-none px-2 py-1 rounded bg-slate-900 border border-cyan-400 text-cyan-300 font-mono text-xs shadow-xl"
              style={{ left: `${resizeTooltip.x + 10}px`, top: `50%` }}
            >
              {resizeTooltip.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
