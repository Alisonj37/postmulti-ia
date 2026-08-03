import type { RefObject, ReactNode } from "react";
import { Play, Pause } from "lucide-react";
import { formatTimecode } from "./timelineMath";

export function ScrubberPreview({
  videoUrl,
  videoRef,
  playing,
  onTogglePlay,
  currentTime,
  duration,
  onLoadedMetadata,
  onTimeUpdate,
  overlay,
}: {
  videoUrl: string;
  videoRef: RefObject<HTMLVideoElement>;
  playing: boolean;
  onTogglePlay: () => void;
  currentTime: number;
  duration: number;
  onLoadedMetadata: (duration: number, width: number, height: number) => void;
  onTimeUpdate: (t: number) => void;
  overlay?: ReactNode;
}) {
  return (
    <div className="relative w-full rounded-xl overflow-hidden bg-black" style={{ boxShadow: "var(--shadow-glow)" }}>
      <video
        ref={videoRef}
        src={videoUrl}
        className="w-full aspect-video object-contain bg-black cursor-pointer"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          onLoadedMetadata(v.duration, v.videoWidth, v.videoHeight);
        }}
        onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
        onClick={onTogglePlay}
        playsInline
      />
      {overlay}
      <button
        onClick={onTogglePlay}
        className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:brightness-125"
        style={{ background: "rgba(8,11,18,0.65)", border: "1px solid var(--border-subtle)" }}
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        {formatTimecode(currentTime)} / {formatTimecode(duration)}
      </button>
    </div>
  );
}
