export interface MotionVisualOptions {
  background: string;
  text: string;
  primary: string;
  accent: string;
  sceneCount: number;
  textReveal: "words" | "letters" | "block";
  treatment: "realistic" | "graphic";
}

export const DEFAULT_MOTION_VISUAL: MotionVisualOptions = {
  background: "#f8fafc", text: "#0f172a", primary: "#2563eb", accent: "#f97316",
  sceneCount: 6, textReveal: "words", treatment: "realistic",
};

/** Shared by saved drafts and the API: only bounded, typed values reach CSS. */
export function normalizeMotionVisual(raw: unknown): MotionVisualOptions {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const result = { ...DEFAULT_MOTION_VISUAL };
  for (const key of ["background", "text", "primary", "accent"] as const) {
    if (typeof input[key] === "string" && /^#[a-f0-9]{6}$/i.test(input[key])) result[key] = input[key].toLowerCase();
  }
  if (typeof input.sceneCount === "number" && Number.isFinite(input.sceneCount)) result.sceneCount = Math.max(1, Math.min(12, Math.round(input.sceneCount)));
  if (input.textReveal === "letters" || input.textReveal === "block") result.textReveal = input.textReveal;
  if (input.treatment === "graphic") result.treatment = input.treatment;
  return result;
}
