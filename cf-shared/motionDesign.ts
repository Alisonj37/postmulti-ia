import { ehMovimentoDeCamera, type MovimentoDeCamera } from "./movimentoDeCamera";

export const TEXT_ANIMATIONS = ["fadeIn", "slideUp", "slideLeft", "slideRight", "scaleIn"] as const;
export const MOTION_FONTS = {
  sans: '"Liberation Sans",Arial,sans-serif',
  serif: '"Liberation Serif",Georgia,serif',
  mono: '"Liberation Mono","Courier New",monospace',
} as const;
export interface MotionDesign {
  version: 1;
  name: string;
  background: string;
  primary: string;
  accent: string;
  text: string;
  font: keyof typeof MOTION_FONTS;
  textAnimation: typeof TEXT_ANIMATIONS[number];
  camera: MovimentoDeCamera;
  transition: "fade" | "crossfade" | "slide" | "zoom";
  pace: "calm" | "balanced" | "dynamic";
  intensity: number;
  titleScale: number;
}
export interface MotionProfile { id: string; design: MotionDesign; updatedAt: string }
export const DEFAULT_MOTION_DESIGN: MotionDesign = {
  version: 1, name: "PostMulti IA", background: "#070b14", primary: "#38bdf8",
  accent: "#7c3aed", text: "#ffffff", font: "sans", textAnimation: "slideUp",
  camera: "kenBurns", transition: "crossfade", pace: "balanced", intensity: 60, titleScale: 1,
};
export const MOTION_PRESETS: Array<{ id: string; label: string; labelEn: string; design: MotionDesign }> = [
  { id: "brand", label: "PostMulti IA", labelEn: "PostMulti IA", design: DEFAULT_MOTION_DESIGN },
  { id: "cinema", label: "Cinemático", labelEn: "Cinematic", design: { ...DEFAULT_MOTION_DESIGN, name: "Cinemático", primary: "#e8c36a", accent: "#6b3c28", font: "serif", textAnimation: "fadeIn", camera: "pushIn", pace: "calm", intensity: 35 } },
  { id: "news", label: "Notícia", labelEn: "News", design: { ...DEFAULT_MOTION_DESIGN, name: "Notícia", primary: "#ef4444", accent: "#1d4ed8", textAnimation: "slideLeft", camera: "zoomIn", transition: "slide", pace: "dynamic", intensity: 50 } },
  { id: "product", label: "Produto premium", labelEn: "Premium product", design: { ...DEFAULT_MOTION_DESIGN, name: "Produto premium", primary: "#a7f3d0", accent: "#065f46", textAnimation: "scaleIn", camera: "productFocus", pace: "calm", intensity: 45 } },
];
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const color = (value: unknown, fallback: string) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
const bounded = (value: unknown, fallback: number, min: number, max: number) => typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
function choice<T extends string>(value: unknown, choices: readonly T[], fallback: T): T {
  return typeof value === "string" && choices.includes(value as T) ? value as T : fallback;
}
/** Only typed settings reach CSS/GSAP. Prompts and stored data never become executable code. */
export function normalizeMotionDesign(value: unknown): MotionDesign {
  const v = record(value), d = DEFAULT_MOTION_DESIGN;
  return {
    version: 1,
    // eslint-disable-next-line no-control-regex -- remove control characters from user supplied labels
    name: typeof v.name === "string" ? v.name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80) || d.name : d.name,
    background: color(v.background, d.background), primary: color(v.primary, d.primary),
    accent: color(v.accent, d.accent), text: color(v.text, d.text),
    font: choice(v.font, ["sans", "serif", "mono"], d.font),
    textAnimation: choice(v.textAnimation, TEXT_ANIMATIONS, d.textAnimation),
    camera: typeof v.camera === "string" && ehMovimentoDeCamera(v.camera) ? v.camera : d.camera,
    transition: choice(v.transition, ["fade", "crossfade", "slide", "zoom"], d.transition),
    pace: choice(v.pace, ["calm", "balanced", "dynamic"], d.pace),
    intensity: bounded(v.intensity, d.intensity, 0, 100), titleScale: bounded(v.titleScale, d.titleScale, 0.75, 1.25),
  };
}
export function motionDesignCss(value: unknown): string {
  const d = normalizeMotionDesign(value);
  return `
    body { font-family:${MOTION_FONTS[d.font]}; background:${d.background}; }
    .hf-scene,.hf-body,.hf-caption { color:${d.text}; }
    .hf-media { background:${d.background}; }
    .hf-media-fallback,.layout-closing-card .hf-media { background:linear-gradient(135deg,${d.background},${d.accent}); }
    .hf-media-fallback::before { background:radial-gradient(circle,${d.primary},transparent 66%); }
    .hf-media-fallback::after { background:radial-gradient(circle,${d.accent},transparent 66%); }
    .hf-brand { color:${d.primary}; }
    .hf-cta { background:${d.primary}; color:${d.background}; }
    .layout-breaking-news .hf-copy { border-left-color:${d.primary}; }
    .layout-breaking-news::before { background:${d.primary}; color:${d.background}; }
  `;
}
export function parseMotionDesign(text: string): MotionDesign {
  const clean = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const parsed: unknown = JSON.parse(clean);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !("name" in parsed)) throw new Error("A IA não retornou um estilo válido. Tente novamente.");
  return normalizeMotionDesign(parsed);
}
