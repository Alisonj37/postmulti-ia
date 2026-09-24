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
  /** Áudios de referência (voz) aceitos no modo referência. 0 = não aceita. */
  maxReferenceAudios: number;
  /**
   * Aceita as fotos do elenco direto no vídeo (modo referência), em vez de só
   * o quadro inicial revisado. No Seedance os dois modos não se combinam na
   * mesma geração: ou primeiro quadro, ou referências.
   */
  referenceMode: boolean;
  note: string;
}

const faixa = (de: number, ate: number) => Array.from({ length: ate - de + 1 }, (_, i) => de + i);
// Seedance 1.x: 4–12 s. Seedance 2.0 (e Fast/Mini): 4–15 s. Seedance 2.5: 4–30 s.
// Limites de 2.x conferidos em fontes públicas de terceiros (a documentação
// oficial da BytePlus/Kie.ai deve ser reconferida quando mudar).
const SEEDANCE_1_DURATIONS = faixa(4, 12);
const SEEDANCE_2_DURATIONS = faixa(4, 15);
const SEEDANCE_25_DURATIONS = faixa(4, 30);
const KIE_V1_DURATIONS = [5, 10] as const;
/** Seedance 2.x: até 9 imagens e 3 áudios de referência por geração. */
const SEEDANCE_2_REFS = { maxReferenceImages: 9, maxReferenceAudios: 3, referenceMode: true } as const;
const SEM_MODO_REFERENCIA = { maxReferenceAudios: 0, referenceMode: false } as const;

export const SERIES_BYTEPLUS_VIDEO_MODELS: readonly SeriesVideoModelDef[] = [
  {
    id: "dreamina-seedance-2-5-260628", label: "Seedance 2.5 — mais recente + áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: true, multiSpeaker: true,
    inputKind: "reference", durations: SEEDANCE_25_DURATIONS, ...SEEDANCE_2_REFS,
    note: "Áudio nativo. Usa primeiro a cota promocional disponível na sua conta BytePlus e depois a cobrança da conta.",
  },
  {
    id: "dreamina-seedance-2-0-260128", label: "Seedance 2.0 — qualidade + áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: true, multiSpeaker: true,
    inputKind: "reference", durations: SEEDANCE_2_DURATIONS, ...SEEDANCE_2_REFS,
    note: "Áudio nativo. Usa primeiro a cota promocional disponível na sua conta BytePlus e depois a cobrança da conta.",
  },
  {
    id: "dreamina-seedance-2-0-fast-260128", label: "Seedance 2.0 Fast — rápido + áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: true, multiSpeaker: true,
    inputKind: "reference", durations: SEEDANCE_2_DURATIONS, ...SEEDANCE_2_REFS,
    note: "Versão rápida com áudio nativo. Usa a cota ou cobrança da sua conta BytePlus.",
  },
  {
    id: "dreamina-seedance-2-0-mini-260615", label: "Seedance 2.0 Mini — econômico + áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: true, multiSpeaker: true,
    inputKind: "reference", durations: SEEDANCE_2_DURATIONS, ...SEEDANCE_2_REFS,
    note: "Versão econômica com áudio nativo. Usa a cota ou cobrança da sua conta BytePlus.",
  },
  {
    id: "seedance-1-5-pro-251215", label: "Seedance 1.5 Pro — fala e lip-sync", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: true, multiSpeaker: true,
    inputKind: "first_frame", durations: SEEDANCE_1_DURATIONS, maxReferenceImages: 1, ...SEM_MODO_REFERENCIA,
    note: "Áudio nativo. Usa primeiro a cota promocional disponível na sua conta BytePlus e depois a cobrança da conta.",
  },
  {
    id: "seedance-1-0-pro-250528", label: "Seedance 1.0 Pro — vídeo sem áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: false, multiSpeaker: false,
    inputKind: "first_frame", durations: SEEDANCE_1_DURATIONS, maxReferenceImages: 1, ...SEM_MODO_REFERENCIA,
    note: "Não gera fala nativa. Usa a cota ou cobrança da sua conta BytePlus.",
  },
  {
    id: "seedance-1-0-pro-fast-251015", label: "Seedance 1.0 Pro Fast — vídeo sem áudio", provider: "byteplus",
    family: "seedance", billing: "provider_quota", nativeAudio: false, multiSpeaker: false,
    inputKind: "first_frame", durations: SEEDANCE_1_DURATIONS, maxReferenceImages: 1, ...SEM_MODO_REFERENCIA,
    note: "Versão rápida sem fala nativa. Usa a cota ou cobrança da sua conta BytePlus.",
  },
];

/** Todos os modelos Seedance publicados pela Kie.ai, além de Veo e Gemini Omni. */
export const SERIES_KIE_VIDEO_MODELS: readonly SeriesVideoModelDef[] = [
  { id: "bytedance/seedance-2", label: "Seedance 2.0 — qualidade + áudio", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "reference", durations: SEEDANCE_2_DURATIONS, ...SEEDANCE_2_REFS, note: "Consome créditos Kie.ai; suporta áudio nativo e referências multimodais." },
  { id: "bytedance/seedance-2-fast", label: "Seedance 2.0 Fast — rápido + áudio", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "reference", durations: SEEDANCE_2_DURATIONS, ...SEEDANCE_2_REFS, note: "Consome créditos Kie.ai; versão rápida com áudio nativo." },
  { id: "bytedance/seedance-2-mini", label: "Seedance 2.0 Mini — econômico + áudio", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "reference", durations: SEEDANCE_2_DURATIONS, ...SEEDANCE_2_REFS, note: "Consome créditos Kie.ai; opção econômica com áudio nativo." },
  { id: "bytedance/seedance-2.5", label: "Seedance 2.5 — mais recente + áudio", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "reference", durations: SEEDANCE_25_DURATIONS, ...SEEDANCE_2_REFS, note: "Consome créditos Kie.ai; áudio nativo habilitável." },
  { id: "bytedance/seedance-1.5-pro", label: "Seedance 1.5 Pro — fala e lip-sync", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "first_frame", durations: SEEDANCE_1_DURATIONS, maxReferenceImages: 2, ...SEM_MODO_REFERENCIA, note: "Consome créditos Kie.ai; áudio nativo aumenta o custo da geração." },
  { id: "bytedance/v1-pro-fast-image-to-video", label: "Seedance V1 Pro Fast — imagem para vídeo, mudo", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: false, multiSpeaker: false, inputKind: "first_frame", durations: KIE_V1_DURATIONS, maxReferenceImages: 1, ...SEM_MODO_REFERENCIA, note: "Consome créditos Kie.ai; não gera fala nativa." },
  { id: "bytedance/v1-pro-image-to-video", label: "Seedance V1 Pro — imagem para vídeo, mudo", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: false, multiSpeaker: false, inputKind: "first_frame", durations: KIE_V1_DURATIONS, maxReferenceImages: 1, ...SEM_MODO_REFERENCIA, note: "Consome créditos Kie.ai; não gera fala nativa." },
  { id: "bytedance/v1-pro-text-to-video", label: "Seedance V1 Pro — texto para vídeo, mudo", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: false, multiSpeaker: false, inputKind: "text", durations: KIE_V1_DURATIONS, maxReferenceImages: 0, ...SEM_MODO_REFERENCIA, note: "Consome créditos Kie.ai; ignora o quadro revisado e não gera fala nativa." },
  { id: "bytedance/v1-lite-image-to-video", label: "Seedance V1 Lite — imagem para vídeo, mudo", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: false, multiSpeaker: false, inputKind: "first_frame", durations: KIE_V1_DURATIONS, maxReferenceImages: 1, ...SEM_MODO_REFERENCIA, note: "Consome créditos Kie.ai; não gera fala nativa." },
  { id: "bytedance/v1-lite-text-to-video", label: "Seedance V1 Lite — texto para vídeo, mudo", provider: "kieai", family: "seedance", billing: "paid_credits", nativeAudio: false, multiSpeaker: false, inputKind: "text", durations: KIE_V1_DURATIONS, maxReferenceImages: 0, ...SEM_MODO_REFERENCIA, note: "Consome créditos Kie.ai; ignora o quadro revisado e não gera fala nativa." },
  { id: "veo3_fast", label: "Veo 3.1 Fast — áudio nativo", provider: "kieai", family: "veo", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "reference", durations: [5, 10], maxReferenceImages: 3, ...SEM_MODO_REFERENCIA, note: "Consome créditos Kie.ai; geração Veo com áudio." },
  { id: "google/gemini-omni-flash-1-1", label: "Gemini Omni 1.1 Flash — personagens + áudio", provider: "kieai", family: "gemini-omni", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "multimodal", durations: [4, 6, 8, 10], maxReferenceImages: 7, ...SEM_MODO_REFERENCIA, note: "Consome créditos Kie.ai; até 7 unidades de material e até 3 IDs de personagem." },
  { id: "gemini-omni-video", label: "Gemini Omni Video — personagens + áudio", provider: "kieai", family: "gemini-omni", billing: "paid_credits", nativeAudio: true, multiSpeaker: true, inputKind: "multimodal", durations: [4, 6, 8, 10], maxReferenceImages: 7, ...SEM_MODO_REFERENCIA, note: "Consome créditos Kie.ai; aceita imagens, IDs de personagem e IDs de áudio." },
];

export const ALL_SERIES_VIDEO_MODELS = [...SERIES_BYTEPLUS_VIDEO_MODELS, ...SERIES_KIE_VIDEO_MODELS] as const;

export function findSeriesVideoModel(provider: VideoProvider, id: string | undefined): SeriesVideoModelDef {
  const models = provider === "byteplus" ? SERIES_BYTEPLUS_VIDEO_MODELS : SERIES_KIE_VIDEO_MODELS;
  return models.find((model) => model.id === id) ?? models[0];
}

export function supportsNativeDialogue(provider: VideoProvider, id: string | undefined): boolean {
  return findSeriesVideoModel(provider, id).nativeAudio;
}
