import { narrationResultError } from "../../cf-shared/narration";
// Cliente da API do HyperFrames Studio.
//
// Trata um caso que as outras telas não têm: o módulo pode estar DESLIGADO.
// A flag mora no servidor, então quem descobre é a própria chamada — e a tela
// precisa distinguir "desligado" de "quebrado", porque a ação do usuário é
// completamente diferente nos dois casos.

import { apiFetch } from "@/lib/apiClient";
import { getActiveGeminiSlot, notifyProviderErrorIfQuotaRelated } from "@/services/aiService";
import { getActiveAppLanguage } from "@/services/promptManager";
import type { AspectRatio, HyperframesProject, ProjectSummary, RenderQuality, RenderServerHealth } from "../../cf-shared/hyperframes";

export type { HyperframesProject, ProjectSummary, RenderQuality };

/** O módulo está desligado — não é falha, é configuração. */
export class ModuloDesligado extends Error {
  constructor(public readonly comoLigar: string) {
    super("O HyperFrames Studio está desligado.");
    this.name = "ModuloDesligado";
  }
}

async function chamar<T>(caminho: string, init?: RequestInit): Promise<T> {
  const r = await apiFetch(`/api/hyperframes${caminho}`, init);
  const dados = (await r.json().catch(() => ({}))) as Record<string, unknown>;

  if (r.status === 503 && typeof dados.comoLigar === "string") {
    throw new ModuloDesligado(dados.comoLigar);
  }
  if (!r.ok) throw new Error((dados.error as string) || `Erro ${r.status}`);
  return dados as T;
}

const corpoJson = (corpo: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(corpo),
});

export const getRenderServerHealth = () => chamar<RenderServerHealth>("/health");

export const listProjects = () => chamar<{ projects: ProjectSummary[] }>("/projects");

export const getProject = (id: string) => chamar<{ project: HyperframesProject }>(`/projects/${id}`);

export const createProject = (dados: Record<string, unknown>) =>
  chamar<{ project: HyperframesProject }>("/projects", corpoJson(dados));

export const updateProject = (id: string, patch: Record<string, unknown>) =>
  chamar<{ project: HyperframesProject }>(`/projects/${id}`, {
    ...corpoJson(patch),
    method: "PATCH",
  });

export interface RenderJob {
  jobId: string;
  /** Versão do servidor que processou — ver servidorDeRenderDesatualizado. */
  workerVersion?: string;
  status: string;
  progress: number;
  stage?: string;
  failedStage?: string;
  errorMessage?: string;
  outputUrl?: string;
  /** Nome e URL de download criados no Worker a partir do título do tema. */
  downloadName?: string;
  downloadUrl?: string;
  /** Capa estável do tema para a prévia e a biblioteca. */
  coverUrl?: string;
  renderProfile?: "draft" | "final";
  crf?: number;
  preset?: string;
  outputProbe?: {
    duration: number | null;
    width: number | null;
    height: number | null;
    fps: number | null;
    videoCodec: string | null;
    pixelFormat: string | null;
    videoBitrate: number | null;
    audioCodec: string | null;
    audioBitrate: number | null;
    audioSampleRate: number | null;
    fileSize: number | null;
    hasAudio: boolean;
  };
}

export const requestRender = (projectId: string, quality: RenderQuality) =>
  chamar<{ jobId: string; status: string; reaproveitado?: boolean }>(
    `/projects/${projectId}/render`,
    corpoJson({ quality }),
  );

export const getRenderStatus = (jobId: string) => chamar<{ job: RenderJob }>(`/render/${jobId}`);
export const listRenderJobs = () => chamar<{ jobs: RenderJob[] }>("/render");

/** Cancela um job em andamento e libera o Container associado a ele. */
export const cancelRender = (jobId: string) =>
  chamar<{ job: RenderJob }>(`/render/${encodeURIComponent(jobId)}/cancel`, corpoJson({}));

export interface GeneratedVideoScript {
  title: string;
  script: string;
  provider: "openai" | "openrouter" | "gemini";
  model: string;
  durationSeconds: number;
  targetWords: number;
  wordCount: number;
  researched: boolean;
  researchWarning?: string;
  sources: Array<{ title?: string; url: string }>;
}

/** Pesquisa o tema e escreve um roteiro de narração compatível com o tempo escolhido. */
export async function generateVideoScript(options: {
  topic: string;
  durationSeconds: number;
  provider: "openai" | "openrouter" | "gemini";
  research: boolean;
  language?: string;
}): Promise<GeneratedVideoScript> {
  const payload = {
    ...options,
    language: options.language || getActiveAppLanguage(),
    geminiSlot: getActiveGeminiSlot(),
  };
  const response = await apiFetch("/api/hyperframes-script", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const errText = (data.error as string) || `Erro ${response.status}`;
    notifyProviderErrorIfQuotaRelated(errText, options.provider, response.status, {
      code: data.code as string | undefined,
      taskKind: data.taskKind as string | undefined,
      retryAfterSeconds: data.retryAfterSeconds as number | undefined,
    });
    throw new Error(errText);
  }
  return data as unknown as GeneratedVideoScript;
}

export interface FreeSceneAsset {
  query: string;
  url: string;
  sourceUrl: string;
  sourcePage?: string;
  title?: string;
  creator?: string;
  license: string;
  licenseUrl?: string;
  width?: number;
  height?: number;
  stored: boolean;
}

/** Busca apenas fotografias CC0/domínio público; não usa Kie.ai nem créditos pagos. */
export interface FreeSceneAssetsResult {
  assets: Array<FreeSceneAsset | null>;
  /** As buscas efetivamente usadas — traduzidas, quando deu. */
  queries: string[];
  /** Verdadeiro quando o servidor converteu as buscas para inglês. */
  traduzidas: boolean;
  provider: "openverse";
  paidCreditsRequired: false;
}

/**
 * O TEXTO DAS CENAS VAI JUNTO, e não só a busca pronta: o corte feito aqui no
 * navegador sai em português quando o assunto foge do dicionário fixo, e o
 * acervo é indexado em inglês. Com o texto, o servidor converte antes de
 * buscar — foi a falta disso que fez vídeo sair sem imagem nenhuma.
 */
export async function findFreeSceneAssets(
  queries: string[],
  format: { width: number; height: number },
  contexto: { sceneTexts?: string[]; topic?: string } = {},
): Promise<FreeSceneAssetsResult> {
  const response = await apiFetch("/api/hyperframes-assets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      queries,
      sceneTexts: contexto.sceneTexts,
      topic: contexto.topic,
      width: format.width,
      height: format.height,
    }),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error((data.error as string) || `Erro ${response.status}`);
  return data as unknown as FreeSceneAssetsResult;
}

export interface MusicTrack {
  url: string;
  sourceUrl: string;
  sourcePage?: string;
  title: string;
  creator?: string;
  license: string;
  licenseUrl?: string;
  seconds: number;
  stored: boolean;
}

/** Climas oferecidos na tela — nomes de sentimento, não de gênero musical. */
export const CLIMAS_MUSICA = [
  { id: "calmo", label: "Calmo" },
  { id: "alegre", label: "Alegre" },
  { id: "energetico", label: "Energético" },
  { id: "epico", label: "Épico" },
  { id: "suave", label: "Suave" },
  { id: "eletronico", label: "Eletrônico" },
] as const;

/**
 * Busca uma trilha gratuita para o vídeo.
 *
 * A duração vai junto porque manda mais que qualquer outra coisa: faixa mais
 * curta que o vídeo entrega silêncio no fim, e silêncio no fim soa como
 * defeito.
 */
export async function findFreeMusic(mood: string, seconds: number): Promise<MusicTrack> {
  const response = await apiFetch("/api/hyperframes-music", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mood, seconds }),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error((data.error as string) || `Erro ${response.status}`);
  return data.track as MusicTrack;
}

export interface TimedCaption {
  texto: string;
  inicio: number;
  fim: number;
}

export type NarrationProvider = "gemini" | "openai" | "edge";
export type GeminiTtsModel = "gemini-3.8-flash-lite-tts" | "gemini-3.8-flash-tts";

export interface Narration {
  provider?: NarrationProvider;
  model?: string;
  paidCreditsRequired?: boolean;
  url: string;
  seconds: number;
  voice?: string;
  captions: TimedCaption[];
  bytes: number;
  /** O texto que foi realmente narrado (pode ter sido cortado para caber). */
  textUsed?: string;
  /** true quando o roteiro foi encurtado para caber na duração escolhida. */
  trimmed?: boolean;
  wordsOriginal?: number;
  wordsUsed?: number;
  targetSeconds?: number | null;
}

/** Vozes do Studio (mapeadas prioritariamente para o Gemini 3.8 TTS e OpenAI). */
export const VOZES_NARRACAO = [
  { id: "francisca", label: "Francisca (Kore)" },
  { id: "antonio", label: "Antônio (Charon)" },
  { id: "thalita", label: "Thalita (Zephyr)" },
  { id: "puck", label: "Puck (Dinâmica)" },
  { id: "fenrir", label: "Fenrir (Narrador)" },
] as const;

export const PROVEDORES_NARRACAO: { id: "gemini" | "openai"; label: string }[] = [
  { id: "gemini", label: "✨ Gemini 3.8 TTS (Principal)" },
  { id: "openai", label: "🤖 OpenAI TTS" },
];

export const MODELOS_GEMINI_TTS: { id: GeminiTtsModel; label: string }[] = [
  { id: "gemini-3.8-flash-lite-tts", label: "Gemini 3.8 Flash Lite TTS (Rápido / Padrão)" },
  { id: "gemini-3.8-flash-tts", label: "Gemini 3.8 Flash TTS (Voice Design / Expressivo)" },
];

/**
 * Gera a narração e devolve a URL do áudio com as legendas já cronometradas.
 * Prioriza o Google Gemini 3.8 TTS por padrão, mantendo a OpenAI disponível.
 */
export async function generateNarration(
  text: string,
  voice: string,
  targetSeconds?: number,
  signal?: AbortSignal,
  options?: { provider?: NarrationProvider; model?: GeminiTtsModel },
): Promise<Narration> {
  // Com targetSeconds, o servidor encaixa a fala na duração escolhida: corta o
  // que não cabe e, se sobrar tempo demais, fala um pouco mais devagar.
  const response = await apiFetch("/api/hyperframes-tts", {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      voice,
      geminiSlot: getActiveGeminiSlot(),
      ...(targetSeconds ? { targetSeconds } : {}),
      ...(options?.provider ? { provider: options.provider } : {}),
      ...(options?.model ? { model: options.model } : {}),
    }),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const errText = (data.error as string) || `Erro ${response.status}`;
    const errProvider = (data.provider as string) || options?.provider || "gemini";
    if (errProvider === "gemini" || errProvider === "openai") {
      notifyProviderErrorIfQuotaRelated(errText, errProvider, response.status, {
        code: data.code as string | undefined,
      });
    }
    throw new Error(errText);
  }
  const problem = narrationResultError(data, targetSeconds);
  if (problem) throw new Error(problem);
  if (typeof data.url !== "string" || !/^https?:\/\//.test(data.url) || !(Number(data.bytes) > 0)) {
    throw new Error("O serviço de voz não devolveu um arquivo de áudio válido.");
  }
  return data as unknown as Narration;
}


export type BytePlusMediaKind = "image" | "video";

export interface BytePlusMediaJob {
  id: string;
  kind: BytePlusMediaKind;
  status: "queued" | "processing" | "completed" | "failed" | "cancelled";
  prompt: string;
  url?: string;
  error?: string;
}

function bytePlusError(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  for (const key of ["message", "error", "detail", "code"]) {
    const message = bytePlusError(item[key]);
    if (message) return message;
  }
  try { return JSON.stringify(value); } catch { return null; }
}

async function bytePlusRequest<T>(body: Record<string, unknown>): Promise<T> {
  const response = await apiFetch("/api/hyperframes-byteplus", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(bytePlusError(data.error) || bytePlusError(data) || `Erro ${response.status}`);
  return data as T;
}

/** Gera uma imagem Seedream ou inicia um vídeo Seedance, sempre pelo backend seguro. */
export const generateBytePlusMedia = (
  kind: BytePlusMediaKind,
  prompt: string,
  options: { ratio: AspectRatio; duration?: number; model?: string; imageUrls?: string[] },
) => bytePlusRequest<{ job: BytePlusMediaJob }>({ action: "create", kind, prompt, geminiSlot: getActiveGeminiSlot(), ...options });

/** Consulta o vídeo Seedance e devolve a URL R2 assim que ele estiver pronto. */
export const getBytePlusMediaStatus = (jobId: string) =>
  bytePlusRequest<{ job: BytePlusMediaJob }>({ action: "status", jobId });

/** Interrompe o acompanhamento local sem permitir que consultas futuras revivam o job. */
export const cancelBytePlusMedia = (jobId: string) =>
  bytePlusRequest<{ job: BytePlusMediaJob }>({ action: "cancel", jobId });
