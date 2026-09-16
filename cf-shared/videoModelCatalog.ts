/**
 * Catálogo único dos motores de vídeo usados pelo Estúdio de Séries.
 *
 * `billing` descreve quem cobra a geração. Não existe vídeo realmente grátis:
 * BytePlus pode consumir a cota promocional da própria conta antes de cobrar;
 * Kie.ai e Gemini Omni consomem créditos da conta Kie.ai (BYOK).
 */
export type VideoProvider = "byteplus" | "kieai";
export type VideoBilling = "provider_quota" | "paid_credits";
export type VideoInputKind = "first_frame" | "reference" | "text" | "multimodal";

export interface SeriesVideoModelDef {
  id: string;
  label: string;
  provider: VideoProvider;
  family: "seedance" | "veo" | "gemini-omni";
  billing: VideoBilling;
  nativeAudio: boolean;
  multiSpeaker: boolean;
  inputKind: VideoInputKind;
  durations: readonly number[];
  maxReferenceImages: number;
  note: string;
}

const BYTEPLUS_DURATIONS = [4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const KIE_FLEX_DURATIONS = [4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const KIE_V1_DURATIONS = [5, 10] as const;

export const SERIES_BYTEPLUS_VIDEO_MODELS: readonly SeriesVideoModelDef[] = [
  {
    id: "dreamina-seedance-2-5-260628", label: "Seedance 2.5 — mais recente + áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: true, multiSpeaker: true,
    inputKind: "reference", durations: BYTEPLUS_DURATIONS, maxReferenceImages: 1,
    note: "Áudio nativo. Usa primeiro a cota promocional disponível na sua conta BytePlus e depois a cobrança da conta.",
  },
  {
    id: "dreamina-seedance-2-0-260128", label: "Seedance 2.0 — qualidade + áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: true, multiSpeaker: true,
    inputKind: "reference", durations: BYTEPLUS_DURATIONS, maxReferenceImages: 1,
    note: "Áudio nativo. Usa primeiro a cota promocional disponível na sua conta BytePlus e depois a cobrança da conta.",
  },
  {
    id: "dreamina-seedance-2-0-fast-260128", label: "Seedance 2.0 Fast — rápido + áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: true, multiSpeaker: true,
    inputKind: "reference", durations: BYTEPLUS_DURATIONS, maxReferenceImages: 1,
    note: "Versão rápida com áudio nativo. Usa a cota ou cobrança da sua conta BytePlus.",
  },
  {
    id: "dreamina-seedance-2-0-mini-260615", label: "Seedance 2.0 Mini — econômico + áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: true, multiSpeaker: true,
    inputKind: "reference", durations: BYTEPLUS_DURATIONS, maxReferenceImages: 1,
    note: "Versão econômica com áudio nativo. Usa a cota ou cobrança da sua conta BytePlus.",
  },
  {
    id: "seedance-1-5-pro-251215", label: "Seedance 1.5 Pro — fala e lip-sync", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: true, multiSpeaker: true,
    inputKind: "first_frame", durations: BYTEPLUS_DURATIONS, maxReferenceImages: 1,
    note: "Áudio nativo. Usa primeiro a cota promocional disponível na sua conta BytePlus e depois a cobrança da conta.",
  },
  {
    id: "seedance-1-0-pro-250528", label: "Seedance 1.0 Pro — vídeo sem áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: false, multiSpeaker: false,
    inputKind: "first_frame", durations: BYTEPLUS_DURATIONS, maxReferenceImages: 1,
    note: "Não gera fala nativa. Usa a cota ou cobrança da sua conta BytePlus.",
  },
  {
    id: "seedance-1-0-pro-fast-251015", label: "Seedance 1.0 Pro Fast — vídeo sem áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: false, multiSpeaker: false,
    inputKind: "first_frame", durations: BYTEPLUS_DURATIONS, maxReferenceImages: 1,
    note: "Versão rápida sem fala nativa. Usa a cota ou cobrança da sua conta BytePlus.",
  },
];

/** Todos os modelos Seedance publicados pela Kie.ai, além de Veo e Gemini Omni. */
export const SERIES_KIE_VIDEO_MODELS: readonly SeriesVideoModelDef[] = [
  { id: "bytedance/seedance-2", label: "Seedance 2.0 — qualidade + áudio", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "reference", durations: KIE_FLEX_DURATIONS, maxReferenceImages: 3, note: "Consome créditos Kie.ai; suporta áudio nativo e referências multimodais." },
  { id: "bytedance/seedance-2-fast", label: "Seedance 2.0 Fast — rápido + áudio", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "reference", durations: KIE_FLEX_DURATIONS, maxReferenceImages: 3, note: "Consome créditos Kie.ai; versão rápida com áudio nativo." },
  { id: "bytedance/seedance-2-mini", label: "Seedance 2.0 Mini — econômico + áudio", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "reference", durations: KIE_FLEX_DURATIONS, maxReferenceImages: 3, note: "Consome créditos Kie.ai; opção econômica com áudio nativo." },
  { id: "bytedance/seedance-2.5", label: "Seedance 2.5 — mais recente + áudio", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "reference", durations: KIE_FLEX_DURATIONS, maxReferenceImages: 3, note: "Consome créditos Kie.ai; áudio nativo habilitável." },
  { id: "bytedance/seedance-1.5-pro", label: "Seedance 1.5 Pro — fala e lip-sync", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "first_frame", durations: KIE_FLEX_DURATIONS, maxReferenceImages: 2, note: "Consome créditos Kie.ai; áudio nativo aumenta o custo da geração." },
  { id: "bytedance/v1-pro-fast-image-to-video", label: "Seedance V1 Pro Fast — imagem para vídeo, mudo", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: false, multiSpeaker: false, inputKind: "first_frame", durations: KIE_V1_DURATIONS, maxReferenceImages: 1, note: "Consome créditos Kie.ai; não gera fala nativa." },
  { id: "bytedance/v1-pro-image-to-video", label: "Seedance V1 Pro — imagem para vídeo, mudo", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: false, multiSpeaker: false, inputKind: "first_frame", durations: KIE_V1_DURATIONS, maxReferenceImages: 1, note: "Consome créditos Kie.ai; não gera fala nativa." },
  { id: "bytedance/v1-pro-text-to-video", label: "Seedance V1 Pro — texto para vídeo, mudo", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: false, multiSpeaker: false, inputKind: "text", durations: KIE_V1_DURATIONS, maxReferenceImages: 0, note: "Consome créditos Kie.ai; ignora o quadro revisado e não gera fala nativa." },
  { id: "bytedance/v1-lite-image-to-video", label: "Seedance V1 Lite — imagem para vídeo, mudo", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: false, multiSpeaker: false, inputKind: "first_frame", durations: KIE_V1_DURATIONS, maxReferenceImages: 1, note: "Consome créditos Kie.ai; não gera fala nativa." },
  { id: "bytedance/v1-lite-text-to-video", label: "Seedance V1 Lite — texto para vídeo, mudo", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: false, multiSpeaker: false, inputKind: "text", durations: KIE_V1_DURATIONS, maxReferenceImages: 0, note: "Consome créditos Kie.ai; ignora o quadro revisado e não gera fala nativa." },
  { id: "veo3_fast", label: "Veo 3.1 Fast — áudio nativo", provider: "kieai", family: "veo", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "reference", durations: [5, 10], maxReferenceImages: 3, note: "Consome créditos Kie.ai; geração Veo com áudio." },
  { id: "google/gemini-omni-flash-1-1", label: "Gemini Omni 1.1 Flash — personagens + áudio", provider: "kieai", family: "gemini-omni", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "multimodal", durations: [4, 6, 8, 10], maxReferenceImages: 7, note: "Consome créditos Kie.ai; até 7 unidades de material e até 3 IDs de personagem." },
  { id: "gemini-omni-video", label: "Gemini Omni Video — personagens + áudio", provider: "kieai", family: "gemini-omni", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "multimodal", durations: [4, 6, 8, 10], maxReferenceImages: 7, note: "Consome créditos Kie.ai; aceita imagens, IDs de personagem e IDs de áudio." },
];

export const ALL_SERIES_VIDEO_MODELS = [...SERIES_BYTEPLUS_VIDEO_MODELS, ...SERIES_KIE_VIDEO_MODELS] as const;

export function findSeriesVideoModel(provider: VideoProvider, id: string | undefined): SeriesVideoModelDef {
  const models = provider === "byteplus" ? SERIES_BYTEPLUS_VIDEO_MODELS : SERIES_KIE_VIDEO_MODELS;
  return models.find((model) => model.id === id) ?? models[0];
}

export function supportsNativeDialogue(provider: VideoProvider, id: string | undefined): boolean {
  return findSeriesVideoModel(provider, id).nativeAudio;
}
