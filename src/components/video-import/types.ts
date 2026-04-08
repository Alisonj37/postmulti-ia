export interface SubtitleEntry {
  id: string;
  start: number; // seconds
  end: number;
  text: string;
}

export type VideoTransition = "zoom" | "glitch" | "swipe" | "fade" | "spin" | "flash";
export type TransitionIntensity = "soft" | "normal" | "impact";
export type SubtitleTransition = "pop" | "karaoke" | "slide-up" | "flash";
export type SubtitleStyle = "white-classic" | "bold-yellow" | "black-box" | "bold-outline";
export type SubtitlePosition = "bottom" | "center" | "top";

export const VIDEO_TRANSITIONS: { value: VideoTransition; label: string; icon: string; desc: string }[] = [
  { value: "zoom", label: "Zoom In/Out", icon: "🔍", desc: "Aproxima ou afasta entre cenas" },
  { value: "glitch", label: "Glitch", icon: "⚡", desc: "Efeito digital estilo TikTok" },
  { value: "swipe", label: "Swipe", icon: "👉", desc: "Desliza para o lado" },
  { value: "fade", label: "Fade", icon: "🌑", desc: "Escurece e ilumina suavemente" },
  { value: "spin", label: "Spin", icon: "🌀", desc: "Gira na troca de cena" },
  { value: "flash", label: "Flash", icon: "💥", desc: "Corte com flash branco/preto" },
];

export const TRANSITION_INTENSITIES: { value: TransitionIntensity; label: string }[] = [
  { value: "soft", label: "Suave" },
  { value: "normal", label: "Normal" },
  { value: "impact", label: "Impactante" },
];

export const SUBTITLE_TRANSITIONS: { value: SubtitleTransition; label: string; icon: string; desc: string }[] = [
  { value: "pop", label: "Pop", icon: "💫", desc: "Escala estilo TikTok" },
  { value: "karaoke", label: "Karaokê", icon: "🎤", desc: "Muda cor no ritmo da fala" },
  { value: "slide-up", label: "Slide Up", icon: "⬆️", desc: "Sobe de baixo" },
  { value: "flash", label: "Flash", icon: "✨", desc: "Destaca palavra em amarelo" },
];

export const SUBTITLE_STYLES: { value: SubtitleStyle; label: string; preview: string }[] = [
  { value: "white-classic", label: "Branca Clássica", preview: "text-white" },
  { value: "bold-yellow", label: "Negrito Amarelo", preview: "text-yellow-400 font-bold" },
  { value: "black-box", label: "Caixa Preta", preview: "bg-black/80 text-white px-2" },
  { value: "bold-outline", label: "Contorno Bold", preview: "text-white font-black" },
];

export const SUBTITLE_POSITIONS: { value: SubtitlePosition; label: string }[] = [
  { value: "bottom", label: "Inferior" },
  { value: "center", label: "Central" },
  { value: "top", label: "Superior" },
];
