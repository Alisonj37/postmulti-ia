import { apiFetch } from "@/lib/apiClient";
import type { MotionDesign, MotionProfile } from "../../cf-shared/motionDesign";
import type { MotionComposition, MotionCompositionRequest } from "../../cf-shared/motionComposition";

async function call<T>(body?: unknown): Promise<T> {
  const response = await apiFetch("/api/hyperframes-motion", body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Erro ${response.status}`);
  return data as T;
}
export const listMotionProfiles = () => call<{ profiles: MotionProfile[] }>();
export const saveMotionProfile = (design: MotionDesign, id?: string) => call<{ profile: MotionProfile }>({ action: "save", design, id });
export const deleteMotionProfile = (id: string) => call<{ deleted: boolean }>({ action: "delete", id });
export const generateMotionDesign = (prompt: string, current: MotionDesign, provider: "openai" | "openrouter") =>
  call<{ design: MotionDesign }>({ action: "design", prompt, current, provider });

export interface GeneratedMotion {
  composition: MotionComposition;
  html: string;
  aspectRatio: MotionCompositionRequest["aspectRatio"];
  durationSeconds: number;
}
export const generateMotionComposition = (input: MotionCompositionRequest, provider: "openai" | "openrouter", model?: string) =>
  call<GeneratedMotion>({ action: "compose", ...input, provider, ...(model?.trim() ? { model: model.trim() } : {}) });
