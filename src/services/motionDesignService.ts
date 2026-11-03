import { apiFetch } from "@/lib/apiClient";
import { notifyProviderErrorIfQuotaRelated } from "@/services/aiService";
import { getActiveAppLanguage } from "@/services/promptManager";
import type { MotionDesign, MotionProfile } from "../../cf-shared/motionDesign";
import type { MotionComposition, MotionCompositionRequest } from "../../cf-shared/motionComposition";

export type MotionAiProvider = "openai" | "openrouter" | "gemini";

async function call<T>(body?: Record<string, unknown>, fallbackProvider: MotionAiProvider = "gemini"): Promise<T> {
  const response = await apiFetch(
    "/api/hyperframes-motion",
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const errText = (data.error as string) || `Erro ${response.status}`;
    notifyProviderErrorIfQuotaRelated(errText, fallbackProvider, response.status, {
      code: data.code as string | undefined,
      taskKind: data.taskKind as string | undefined,
      retryAfterSeconds: data.retryAfterSeconds as number | undefined,
    });
    throw new Error(errText);
  }
  return data as T;
}

export const listMotionProfiles = () => call<{ profiles: MotionProfile[] }>();
export const saveMotionProfile = (design: MotionDesign, id?: string) =>
  call<{ profile: MotionProfile }>({ action: "save", design, id });
export const deleteMotionProfile = (id: string) =>
  call<{ deleted: boolean }>({ action: "delete", id });

export const generateMotionDesign = (
  prompt: string,
  current: MotionDesign,
  provider: MotionAiProvider,
  language?: string,
) =>
  call<{ design: MotionDesign }>(
    {
      action: "design",
      prompt,
      current,
      provider,
      language: language || getActiveAppLanguage(),
    },
    provider,
  );

export interface GeneratedMotion {
  composition: MotionComposition;
  html: string;
  aspectRatio: MotionCompositionRequest["aspectRatio"];
  durationSeconds: number;
}

export const generateMotionComposition = (
  input: MotionCompositionRequest,
  provider: MotionAiProvider,
  model?: string,
  language?: string,
) =>
  call<GeneratedMotion>(
    {
      action: "compose",
      ...input,
      provider,
      language: language || getActiveAppLanguage(),
      ...(model?.trim() ? { model: model.trim() } : {}),
    },
    provider,
  );
