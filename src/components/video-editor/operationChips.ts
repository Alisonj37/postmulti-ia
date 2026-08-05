import {
  Scissors,
  Subtitles,
  ImagePlus,
  SplitSquareHorizontal,
  Music,
  Code2,
  Eraser,
  Palette,
  VolumeX,
  type LucideIcon,
} from "lucide-react";

export type OperationType =
  | "trim"
  | "burn_captions"
  | "watermark"
  | "concat_transition"
  | "audio_track"
  | "delogo"
  | "chromakey"
  | "silence_trim"
  | "raw_filter";

export type OperationCategory = "cut" | "effect" | "audio" | "advanced";

/** One category = one accent color, so the chip row reads as grouped at a glance without needing a legend. */
export const CATEGORY_ACCENT: Record<OperationCategory, string> = {
  cut: "var(--accent-primary)",
  effect: "var(--accent-secondary)",
  audio: "var(--accent-warning)",
  advanced: "var(--text-secondary)",
};

export const OPERATION_META: Record<OperationType, { label: string; icon: LucideIcon; category: OperationCategory }> = {
  trim: { label: "Cortar trecho", icon: Scissors, category: "cut" },
  silence_trim: { label: "Cortar silêncios (IA)", icon: VolumeX, category: "cut" },
  concat_transition: { label: "Juntar clipe (transição)", icon: SplitSquareHorizontal, category: "cut" },
  burn_captions: { label: "Legenda com karaokê", icon: Subtitles, category: "effect" },
  watermark: { label: "Marca d'água", icon: ImagePlus, category: "effect" },
  delogo: { label: "Remover marca d'água", icon: Eraser, category: "effect" },
  chromakey: { label: "Chroma key (fundo verde)", icon: Palette, category: "effect" },
  audio_track: { label: "Faixa de áudio", icon: Music, category: "audio" },
  raw_filter: { label: "Filtro ffmpeg avançado", icon: Code2, category: "advanced" },
};

export const OPERATION_TYPES = Object.keys(OPERATION_META) as OperationType[];

/** Types offered in the manual "add operation" menu — excludes concat_transition, which is now driven entirely by the clip pool (ClipStrip) instead of a hand-typed nextClipUrl field. concat_transition chips can still exist (e.g. from the AI text planner) and render fine via OPERATION_META; they're just not offered as a manual add. */
export const MANUAL_ADD_OPERATION_TYPES = OPERATION_TYPES.filter((t) => t !== "concat_transition");
