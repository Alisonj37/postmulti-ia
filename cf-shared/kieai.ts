// Server-side Kie.ai client (Cloudflare Functions) — the single place that
// speaks Kie.ai's HTTP API. Used by functions/api/kie-generate.ts (the app's
// browser pages), functions/api/generate-image.ts and the MCP tools in
// functions/_middleware.ts.
//
// Kie.ai exposes TWO different API families and the right one depends on the
// model:
//
//   1. "Market"/jobs API — everything except Veo (Seedance, GPT Image,
//      Nano Banana, InfiniteTalk):
//        POST /api/v1/jobs/createTask   { model, input, callBackUrl? }
//                                       -> { code, msg, data: { taskId } }
//        GET  /api/v1/jobs/recordInfo?taskId=...
//                                       -> { code, msg, data: { state, resultJson, failMsg } }
//      `resultJson` is a JSON *string* holding { "resultUrls": [ "..." ] }.
//      States seen: waiting | queuing | generating | success | fail.
//
//   2. Dedicated Veo API — only for Veo 3.1:
//        POST /api/v1/veo/generate      -> { code, msg, data: { taskId } }
//        GET  /api/v1/veo/record-info?taskId=...
//
// Both wrap their payload in { code, msg, data } and use HTTP 200 even for
// application-level errors, so `code` must be checked separately from
// res.ok. Kie.ai's own message is always propagated verbatim — a wrong model
// id is by far the most likely failure here, and its error text names the
// offending model, so swallowing it would make the problem invisible.

import { SERIES_KIE_VIDEO_MODELS } from "./videoModelCatalog";

const KIE_BASE = "https://api.kie.ai/api/v1";

/** Which API family a model has to be sent to. */
export type KieFamily = "jobs" | "veo";

export interface KieModelDef {
  id: string;
  label: string;
  family: KieFamily;
  /** Market id to use when an input image is supplied (image models with a separate edit endpoint). */
  editId?: string;
  nativeAudio?: boolean;
  multiSpeaker?: boolean;
}

// NOTE: these ids come from Kie.ai's published docs. If Kie.ai renames one,
// the API replies with an explicit "model not found"-style message that this
// client surfaces as-is — fix the id here and nothing else changes.
export const KIE_IMAGE_MODELS: readonly KieModelDef[] = [
  { id: "gpt-image-2-text-to-image", label: "GPT Image 2", family: "jobs", editId: "gpt-image-2-image-to-image" },
  { id: "google/nano-banana", label: "Nano Banana", family: "jobs", editId: "google/nano-banana-edit" },
  { id: "nano-banana-pro", label: "Nano Banana Pro", family: "jobs" },
  { id: "nano-banana-2", label: "Nano Banana 2", family: "jobs" },
];

const LEGACY_KIE_VIDEO_MODELS: readonly KieModelDef[] = [
  { id: "veo3", label: "Veo 3.1", family: "veo" },
  { id: "veo3_fast", label: "Veo 3.1 Fast", family: "veo" },
  { id: "veo3_lite", label: "Veo 3.1 Lite", family: "veo" },
];

export const KIE_VIDEO_MODELS: readonly KieModelDef[] = [
  ...LEGACY_KIE_VIDEO_MODELS,
  ...SERIES_KIE_VIDEO_MODELS
    .filter((model) => !LEGACY_KIE_VIDEO_MODELS.some((legacy) => legacy.id === model.id))
    .map((model) => ({
      id: model.id,
      label: model.label,
      family: model.family === "veo" ? "veo" as const : "jobs" as const,
      nativeAudio: model.nativeAudio,
      multiSpeaker: model.multiSpeaker,
    })),
];

/** InfiniteTalk (image + audio -> lip-synced video), behind the Talking Objects page. */
export const KIE_TALKING_MODEL = "infinitalk/from-audio";

export const DEFAULT_KIE_IMAGE_MODEL = "gpt-image-2-text-to-image";
export const DEFAULT_KIE_VIDEO_MODEL = "veo3_fast";

export type KieAspectRatio = "1:1" | "16:9" | "9:16" | "3:2" | "2:3" | "4:3" | "3:4" | "4:5" | "5:4" | "auto";
export type KieVideoAspectRatio = "16:9" | "9:16" | "auto";

/**
 * O que a API do Veo deve fazer com as imagens enviadas.
 *
 * - `reference`: as imagens são REFERÊNCIA DE IDENTIDADE — o rosto, a roupa e o
 *   corpo da pessoa se mantêm ao longo do vídeo inteiro. De 1 a 3 imagens.
 * - `first_last`: a primeira imagem é o quadro inicial e a segunda (opcional) o
 *   quadro final. O vídeo é a transição entre elas. De 1 a 2 imagens.
 *
 * São coisas diferentes e a API precisa saber qual é: sem `generationType` ela
 * não trata as imagens como referência de identidade, e o vídeo sai com outra
 * pessoa. Era exatamente o que acontecia aqui — o campo nunca era enviado.
 */
export type KieVideoImageMode = "reference" | "first_last";

/** Limites da API do Veo por modo. Estourar significa erro do outro lado, então é barrado aqui. */
export const VEO_MAX_REFERENCE_IMAGES = 3;
export const VEO_MAX_FIRST_LAST_IMAGES = 2;

export interface VeoGenerationPlan {
  generationType: "TEXT_2_VIDEO" | "REFERENCE_2_VIDEO" | "FIRST_AND_LAST_FRAMES_2_VIDEO";
  imageUrls: string[];
}

/**
 * Decide o generationType e confere a quantidade de imagens.
 *
 * Erra alto em vez de cortar a lista em silêncio: quem mandou cinco fotos
 * escolheu cinco de propósito, e receber um vídeo feito com três sem aviso
 * nenhum é pior do que ser mandado de volta para escolher.
 */
export function planVeoGeneration(imageUrls: string[] | undefined, mode: KieVideoImageMode = "reference"): VeoGenerationPlan {
  const urls = (imageUrls ?? []).filter((u) => !!u && u.trim()).map((u) => u.trim());
  if (urls.length === 0) return { generationType: "TEXT_2_VIDEO", imageUrls: [] };

  if (mode === "first_last") {
    if (urls.length > VEO_MAX_FIRST_LAST_IMAGES) {
      throw new Error(
        `No modo primeiro/último quadro o Veo aceita no máximo ${VEO_MAX_FIRST_LAST_IMAGES} imagens (a inicial e a final). Você enviou ${urls.length}.`,
      );
    }
    return { generationType: "FIRST_AND_LAST_FRAMES_2_VIDEO", imageUrls: urls };
  }

  if (urls.length > VEO_MAX_REFERENCE_IMAGES) {
    throw new Error(
      `O Veo aceita no máximo ${VEO_MAX_REFERENCE_IMAGES} imagens de referência e você enviou ${urls.length}. Escolha as ${VEO_MAX_REFERENCE_IMAGES} que mostram melhor o rosto e a roupa — mais imagens não deixam a identidade mais fiel.`,
    );
  }
  return { generationType: "REFERENCE_2_VIDEO", imageUrls: urls };
}

export function findImageModel(id: string | undefined): KieModelDef {
  return KIE_IMAGE_MODELS.find((m) => m.id === id) ?? KIE_IMAGE_MODELS[0];
}
export function findVideoModel(id: string | undefined): KieModelDef {
  return KIE_VIDEO_MODELS.find((m) => m.id === id) ?? KIE_VIDEO_MODELS.find((m) => m.id === DEFAULT_KIE_VIDEO_MODEL)!;
}

interface KieEnvelope<T> {
  code?: number;
  msg?: string;
  message?: string;
  data?: T;
}

/** Kie.ai answers 200 with an error `code` for app-level failures, so both layers are checked. */
async function kiePost<T>(path: string, apiKey: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${KIE_BASE}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let payload: KieEnvelope<T>;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`Kie.ai respondeu algo inesperado (${res.status}): ${text.slice(0, 300)}`);
  }
  if (!res.ok || (payload.code !== undefined && payload.code !== 200)) {
    const detail = payload.msg || payload.message || text.slice(0, 300);
    throw new Error(`Kie.ai recusou a solicitação (${payload.code ?? res.status}): ${detail}`);
  }
  if (!payload.data) throw new Error("Kie.ai não retornou dados na resposta.");
  return payload.data;
}

async function kieGet<T>(path: string, apiKey: string): Promise<T | null> {
  const res = await fetch(`${KIE_BASE}${path}`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) return null;
  const text = await res.text();
  try {
    const payload = JSON.parse(text) as KieEnvelope<T>;
    return payload.data ?? null;
  } catch {
    return null;
  }
}

/** `resultJson` arrives as a JSON string, not an object. */
function parseResultUrls(resultJson: unknown): string[] {
  if (!resultJson) return [];
  let parsed: unknown = resultJson;
  if (typeof resultJson === "string") {
    try {
      parsed = JSON.parse(resultJson);
    } catch {
      return [];
    }
  }
  const urls = (parsed as { resultUrls?: unknown })?.resultUrls;
  return Array.isArray(urls) ? urls.map((u) => String(u)) : [];
}

// ---- Market / jobs family ----

interface JobsRecord {
  state?: string;
  resultJson?: string;
  failMsg?: string;
  failCode?: string | number;
}

async function jobsCreate(apiKey: string, model: string, input: Record<string, unknown>): Promise<string> {
  const data = await kiePost<{ taskId?: string }>("/jobs/createTask", apiKey, { model, input });
  if (!data.taskId) throw new Error(`Kie.ai não retornou taskId para o modelo "${model}".`);
  return data.taskId;
}

// ---- Dedicated Veo family ----

interface VeoRecord {
  successFlag?: number;
  response?: { resultUrls?: unknown };
  resultUrls?: unknown;
  errorMessage?: string;
}

async function veoCreate(apiKey: string, body: Record<string, unknown>): Promise<string> {
  const data = await kiePost<{ taskId?: string }>("/veo/generate", apiKey, body);
  if (!data.taskId) throw new Error("Kie.ai não retornou taskId para a geração de vídeo (Veo).");
  return data.taskId;
}

// ---- Public helpers ----

export interface KieTaskRef {
  taskId: string;
  family: KieFamily;
}

export interface KieTaskStatus {
  status: "processing" | "completed" | "failed";
  urls: string[];
  error?: string;
}

/** Consulta única, própria para jobs persistentes e polling curto no navegador. */
export async function getKieTaskStatus(apiKey: string, task: KieTaskRef): Promise<KieTaskStatus> {
  if (task.family === "veo") {
    const data = await kieGet<VeoRecord>(`/veo/record-info?taskId=${encodeURIComponent(task.taskId)}`, apiKey);
    if (!data) return { status: "processing", urls: [] };
    const urls = Array.isArray(data.response?.resultUrls)
      ? (data.response!.resultUrls as unknown[]).map((u) => String(u))
      : Array.isArray(data.resultUrls)
        ? (data.resultUrls as unknown[]).map((u) => String(u))
        : [];
    if (urls.length > 0) return { status: "completed", urls };
    if (data.errorMessage) return { status: "failed", urls: [], error: `Kie.ai falhou ao gerar o vídeo: ${data.errorMessage}` };
    return { status: "processing", urls: [] };
  }

  const data = await kieGet<JobsRecord>(`/jobs/recordInfo?taskId=${encodeURIComponent(task.taskId)}`, apiKey);
  if (!data) return { status: "processing", urls: [] };
  if (data.state === "fail") {
    return { status: "failed", urls: [], error: `Kie.ai falhou ao gerar: ${data.failMsg || data.failCode || "motivo não informado"}` };
  }
  if (data.state === "success") {
    const urls = parseResultUrls(data.resultJson);
    return urls.length > 0
      ? { status: "completed", urls }
      : { status: "failed", urls: [], error: "Kie.ai concluiu a tarefa mas não retornou nenhuma URL de resultado." };
  }
  return { status: "processing", urls: [] };
}

async function waitKieTask(apiKey: string, task: KieTaskRef, attempts: number, intervalMs: number): Promise<string[]> {
  for (let index = 0; index < attempts; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    const result = await getKieTaskStatus(apiKey, task);
    if (result.status === "completed") return result.urls;
    if (result.status === "failed") throw new Error(result.error || "Kie.ai não concluiu a geração.");
  }
  throw new Error("Tempo esgotado aguardando o Kie.ai concluir a geração. A tarefa pode continuar no provedor.");
}

export interface GenerateKieImageParams {
  prompt: string;
  aspectRatio?: KieAspectRatio;
  model?: string;
  /** Reference image — switches to the model's image-to-image variant when it has one. */
  inputImage?: string;
  /** Multiple ordered references for series/character continuity. */
  inputImages?: string[];
}

export async function createKieImageTask(apiKey: string, params: GenerateKieImageParams): Promise<KieTaskRef> {
  const def = findImageModel(params.model);
  const inputImages = [...new Set([...(params.inputImages ?? []), ...(params.inputImage ? [params.inputImage] : [])]
    .map((value) => value.trim()).filter(Boolean))];
  if (inputImages.length > 10) throw new Error("A geração de imagem Kie.ai aceita no máximo 10 referências neste fluxo.");
  if (inputImages.some((value) => !/^https:\/\//i.test(value))) throw new Error("As referências da Kie.ai precisam usar URLs HTTPS.");
  const useEdit = inputImages.length > 0 && !!def.editId;
  const model = useEdit ? def.editId! : def.id;
  const input: Record<string, unknown> = { prompt: params.prompt, aspect_ratio: params.aspectRatio || "1:1" };
  if (inputImages.length > 0) {
    // GPT Image 2 documents `input_urls`; Nano Banana keeps its own `image_urls` shape.
    if (model.startsWith("gpt-image-")) input.input_urls = inputImages;
    else input.image_urls = inputImages;
  }
  return { taskId: await jobsCreate(apiKey, model, input), family: "jobs" };
}

/** ~2min budget: image generation is the fastest of the three media types. */
export async function generateKieImage(apiKey: string, params: GenerateKieImageParams): Promise<string> {
  const task = await createKieImageTask(apiKey, params);
  const urls = await waitKieTask(apiKey, task, 40, 3000);
  return urls[0];
}

export interface GenerateKieVideoParams {
  prompt: string;
  model?: string;
  aspectRatio?: KieVideoAspectRatio;
  imageUrls?: string[];
  /** O que fazer com as imagens. Padrão: referência de identidade. */
  imageMode?: KieVideoImageMode;
  duration?: number;
  /** Pede trilha, vozes e sincronia labial ao próprio modelo quando suportado. */
  generateAudio?: boolean;
  /** IDs persistentes criados no Gemini Omni Character (máximo 3). */
  characterIds?: string[];
  /** IDs criados no endpoint Gemini Omni Audio. */
  audioIds?: string[];
  /** Seedance 2.x: áudios de voz de referência (até 3, só no modo referência). */
  referenceAudioUrls?: string[];
}

export async function createKieVideoTask(apiKey: string, params: GenerateKieVideoParams): Promise<KieTaskRef> {
  const def = findVideoModel(params.model);
  const imageUrls = [...new Set((params.imageUrls ?? []).map((value) => value.trim()).filter(Boolean))];
  if (imageUrls.some((value) => !/^https:\/\//i.test(value))) throw new Error("As referências de vídeo Kie.ai precisam usar URLs HTTPS.");
  const aspectRatio = params.aspectRatio || "16:9";
  const duration = params.duration || 5;
  const generateAudio = params.generateAudio === true;
  if (generateAudio && def.nativeAudio === false) {
    throw new Error(`${def.label} não gera fala nativa. Escolha Seedance 1.5/2.x, Veo ou Gemini Omni, ou use o modo sem fala.`);
  }
  if (def.family === "veo") {
    const plan = planVeoGeneration(imageUrls, params.imageMode);
    return {
      taskId: await veoCreate(apiKey, {
        prompt: params.prompt,
        model: def.id,
        aspectRatio,
        generationType: plan.generationType,
        ...(plan.imageUrls.length > 0 ? { imageUrls: plan.imageUrls } : {}),
      }),
      family: "veo",
    };
  }
  const input: Record<string, unknown> = { prompt: params.prompt, aspect_ratio: aspectRatio, duration };
  if (def.id.startsWith("bytedance/seedance-2")) {
    if (params.imageMode === "first_last") {
      if (imageUrls.length > 2) throw new Error("O Seedance da Kie.ai aceita no máximo o primeiro e o último quadro.");
      if (imageUrls[0]) input.first_frame_url = imageUrls[0];
      if (imageUrls[1]) input.last_frame_url = imageUrls[1];
    } else {
      if (imageUrls.length > 9) throw new Error("Escolha no máximo 9 referências para o Seedance da Kie.ai.");
      if (imageUrls.length > 0) input.reference_image_urls = imageUrls;
    }
    const audios = [...new Set((params.referenceAudioUrls ?? []).map((value) => value.trim()).filter(Boolean))];
    if (audios.length > 0) {
      if (params.imageMode === "first_last" || imageUrls.length === 0) {
        throw new Error("A voz de referência só funciona no modo referência, junto com as fotos do elenco.");
      }
      if (audios.length > 3) throw new Error("Use no máximo 3 áudios de referência de voz.");
      if (audios.some((value) => !/^https:\/\//i.test(value))) throw new Error("Os áudios de referência precisam usar URLs HTTPS.");
      input.reference_audio_urls = audios;
    }
    input.generate_audio = generateAudio;
    input.resolution = "720p";
  } else if (def.id === "bytedance/seedance-1.5-pro") {
    if (imageUrls.length > 2) throw new Error("O Seedance 1.5 Pro aceita no máximo 2 imagens de entrada.");
    if (imageUrls.length > 0) input.input_urls = imageUrls;
    input.fixed_lens = false;
    input.generate_audio = generateAudio;
    input.resolution = "720p";
    input.nsfw_checker = false;
  } else if (def.id.startsWith("bytedance/v1-")) {
    input.duration = String(duration);
    input.resolution = "720p";
    input.nsfw_checker = true;
    if (def.id.includes("image-to-video")) {
      if (imageUrls.length !== 1) throw new Error(`${def.label} exige exatamente uma imagem inicial.`);
      input.image_url = imageUrls[0];
      input.camera_fixed = false;
      input.seed = -1;
    }
  } else if (def.id === "google/gemini-omni-flash-1-1" || def.id === "gemini-omni-video") {
    const characterIds = [...new Set((params.characterIds ?? []).map((value) => value.trim()).filter(Boolean))];
    const audioIds = [...new Set((params.audioIds ?? []).map((value) => value.trim()).filter(Boolean))];
    if (characterIds.length > 3) throw new Error("O Gemini Omni aceita no máximo 3 IDs de personagem.");
    const units = imageUrls.length + characterIds.length;
    if (units > 7) throw new Error("Os materiais do Gemini Omni ultrapassam 7 unidades (imagens + personagens).");
    delete input.aspect_ratio;
    input.duration = String(duration);
    if (imageUrls.length > 0) input.image_urls = imageUrls;
    if (characterIds.length > 0) input.character_ids = characterIds;
    if (audioIds.length > 0) input.audio_ids = audioIds;
  } else if (imageUrls.length > 0) {
    input.input_urls = imageUrls;
  }
  return { taskId: await jobsCreate(apiKey, def.id, input), family: "jobs" };
}

/** ~5min budget: Veo/Seedance routinely take 1-3 minutes. */
export async function generateKieVideo(apiKey: string, params: GenerateKieVideoParams): Promise<string> {
  const task = await createKieVideoTask(apiKey, params);
  const urls = await waitKieTask(apiKey, task, 60, 5000);
  return urls[0];
}

export interface GenerateKieTalkingVideoParams {
  imageUrl: string;
  audioUrl: string;
  prompt?: string;
}

export async function createKieTalkingVideoTask(apiKey: string, params: GenerateKieTalkingVideoParams): Promise<KieTaskRef> {
  const input: Record<string, unknown> = { image_url: params.imageUrl, audio_url: params.audioUrl };
  if (params.prompt) input.prompt = params.prompt;
  return { taskId: await jobsCreate(apiKey, KIE_TALKING_MODEL, input), family: "jobs" };
}

/** ~5min budget: InfiniteTalk is on the same order as video generation. */
export async function generateKieTalkingVideo(apiKey: string, params: GenerateKieTalkingVideoParams): Promise<string> {
  const task = await createKieTalkingVideoTask(apiKey, params);
  const urls = await waitKieTask(apiKey, task, 60, 5000);
  return urls[0];
}
