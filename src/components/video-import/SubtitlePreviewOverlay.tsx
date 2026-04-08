import type { SubtitleStyle, SubtitlePosition, SubtitleTransition } from "./types";

interface SubtitlePreviewOverlayProps {
  text: string;
  style: SubtitleStyle;
  position: SubtitlePosition;
  transition: SubtitleTransition;
}

export default function SubtitlePreviewOverlay({ text, style, position, transition }: SubtitlePreviewOverlayProps) {
  const posClass = position === "top" ? "top-4" : position === "center" ? "top-1/2 -translate-y-1/2" : "bottom-4";

  const styleClass = {
    "white-classic": "text-white text-lg font-semibold drop-shadow-lg",
    "bold-yellow": "text-yellow-400 text-lg font-bold drop-shadow-lg",
    "black-box": "bg-black/80 text-white text-lg font-semibold px-3 py-1 rounded",
    "bold-outline": "text-white text-lg font-black drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]",
  }[style];

  const animClass = {
    pop: "animate-bounce",
    karaoke: "",
    "slide-up": "animate-pulse",
    flash: "",
  }[transition];

  if (!text) return null;

  return (
    <div className={`absolute left-0 right-0 ${posClass} flex justify-center pointer-events-none z-10`}>
      <span className={`${styleClass} ${animClass} text-center max-w-[90%]`}>
        {text}
      </span>
    </div>
  );
}
