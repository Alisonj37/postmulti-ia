import { z } from "zod";
import type { KVNamespace } from "./kvStore";
import { readList, readRecord } from "./kvStore";
import { FORMATOS } from "./hyperframes";
import { buildComposition } from "./hyperframesTemplates";
import type { ElementoDeContinuidade } from "./continuidade";
import {
  SERIES_BYTEPLUS_VIDEO_MODELS,
  SERIES_KIE_VIDEO_MODELS as VIDEO_CATALOG_KIE_MODELS,
  findSeriesVideoModel,
} from "./videoModelCatalog";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const text = z.string().max(4000);
const url = z.string().url().max(2048).refine((v) => /^https:\/\//i.test(v), "Use uma URL HTTPS de imagem.");
export const SERIES_GENERATION_PROVIDERS = ["byteplus", "kieai"] as const;
export type SeriesGenerationProvider = typeof SERIES_GENERATION_PROVIDERS[number];
const SERIES_KIE_IMAGE_IDS = ["gpt-image-2-text-to-image"] as const;
const SERIES_KIE_VIDEO_IDS = VIDEO_CATALOG_KIE_MODELS.map((model) => model.id);
export const SERIES_KIE_IMAGE_MODELS = [
  { id: SERIES_KIE_IMAGE_IDS[0], label: "GPT Image 2 — referências múltiplas" },
] as const;
export const SERIES_KIE_VIDEO_MODELS = VIDEO_CATALOG_KIE_MODELS;
export { SERIES_BYTEPLUS_VIDEO_MODELS };
const kieImageModel = z.enum(SERIES_KIE_IMAGE_IDS);
const kieVideoModel = z.string().refine((value) => SERIES_KIE_VIDEO_IDS.includes(value), "Modelo de vídeo Kie.ai inválido.");
const byteplusVideoModel = z.string().refine(
  (value) => SERIES_BYTEPLUS_VIDEO_MODELS.some((model) => model.id === value),
  "Modelo de vídeo BytePlus inválido.",
);
/** Fotos por personagem/elemento: frente, perfil, corpo inteiro e close do rosto. */
export const MAX_REFERENCIAS_POR_ELEMENTO = 4;
/** Seedream e GPT Image 2 aceitam até 10 imagens por geração nesta integração. */
const MAX_REFERENCIAS_DA_IMAGEM = 10;
const MAX_TOMADAS_GUARDADAS = 8;
const element = z.object({
  id, tipo: z.enum(["personagem", "cenario", "objeto", "estilo"]),
  nome: z.string().min(1).max(120), descricao: text,
  referenciaUrl: url.optional(),
  referenciaUrls: z.array(url).max(MAX_REFERENCIAS_POR_ELEMENTO).optional(),
});
export const SERIES_VIDEO_MODES = ["first_frame", "reference"] as const;
export type SeriesVideoMode = typeof SERIES_VIDEO_MODES[number];
const scene = z.object({
  id, title: z.string().max(120), direction: text, dialogue: text.default(""),
  elementIds: z.array(id).max(10), wardrobe: text.default(""),
  emotion: text.default(""), props: text.default(""),
  // first_frame: anima a imagem da cena revisada. reference: manda as fotos do
  // elenco direto ao Seedance 2.x. O provedor não aceita os dois juntos.
  videoMode: z.enum(SERIES_VIDEO_MODES).default("first_frame"),
  // Usa a imagem aprovada da cena anterior como referência de local/luz.
  continuePrevious: z.boolean().default(false),
});
export const seriesSchema = z.object({
  id, title: z.string().min(1).max(160), revision: z.number().int().nonnegative(),
  note: text.default(""), language: z.string().min(1).max(80).default("Português brasileiro"),
  aspectRatio: z.enum(["9:16", "16:9", "1:1", "4:5"]).default("9:16"),
  generationProvider: z.enum(SERIES_GENERATION_PROVIDERS).default("byteplus"),
  byteplusVideoModel: byteplusVideoModel.default("seedance-1-5-pro-251215"),
  kieImageModel: kieImageModel.default("gpt-image-2-text-to-image"),
  kieVideoModel: kieVideoModel.default("bytedance/seedance-2"),
  speechMode: z.enum(["native", "silent"]).default("native"),
  characterVoices: z.record(id, z.string().max(500)).default({}),
  // Áudio curto com a voz de cada personagem (Seedance 2.x, modo referência).
  characterVoiceRefs: z.record(id, url).default({}),
  omniCharacterIds: z.array(z.string().min(1).max(200)).max(3).default([]),
  omniAudioIds: z.array(z.string().min(1).max(200)).max(7).default([]),
  elements: z.array(element).max(100),
  episodes: z.array(z.object({
    id, title: z.string().min(1).max(160), summary: text.default(""),
    secondsPerScene: z.number().int().min(4).max(30).default(8),
    // Each episode snapshots its cast. Editing the series never rewrites a past episode.
    elements: z.array(element).max(100), scenes: z.array(scene).max(10),
  })).max(100),
  updatedAt: z.number().default(0),
}).superRefine((value, ctx) => {
  const unique = (ids: string[], label: string) => {
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: `IDs duplicados: ${label}.` });
  };
  unique(value.elements.map((e) => e.id), "elenco");
  unique(value.episodes.map((e) => e.id), "episódios");
  if (value.generationProvider === "kieai" && !["9:16", "16:9"].includes(value.aspectRatio)) {
    ctx.addIssue({ code: "custom", message: "Na Kie.ai, use o formato 9:16 ou 16:9 para manter imagem e vídeo compatíveis." });
  }
  for (const ep of value.episodes) {
    const videoModel = findSeriesVideoModel(
      value.generationProvider,
      value.generationProvider === "kieai" ? value.kieVideoModel : value.byteplusVideoModel,
    );
    if (!videoModel.durations.includes(ep.secondsPerScene)) {
      ctx.addIssue({ code: "custom", message: `${videoModel.label} aceita cenas de ${videoModel.durations.join(", ")} segundos.` });
    }
    if (value.speechMode === "native" && !videoModel.nativeAudio && ep.scenes.some((item) => item.dialogue.trim())) {
      ctx.addIssue({ code: "custom", message: `${videoModel.label} não gera fala. Escolha Seedance 1.5/2.x, Veo ou Gemini Omni.` });
    }
    if (!videoModel.referenceMode && ep.scenes.some((item) => item.videoMode === "reference")) {
      ctx.addIssue({ code: "custom", message: `${videoModel.label} não aceita as fotos do elenco no vídeo. Use o modo "quadro inicial" ou escolha o Seedance 2.0/2.5.` });
    }
    unique(ep.elements.map((e) => e.id), "elenco do episódio");
    unique(ep.scenes.map((s) => s.id), "cenas");
    for (const s of ep.scenes) {
      unique(s.elementIds, "elementos da cena");
      if (s.elementIds.some((key) => !ep.elements.some((e) => e.id === key))) {
        ctx.addIssue({ code: "custom", message: "Cena referencia um elemento que não existe no episódio." });
      }
    }
  }
});
export interface SeriesScene {
  id: string; title: string; direction: string; dialogue: string;
  elementIds: string[]; wardrobe: string; emotion: string; props: string;
  videoMode?: SeriesVideoMode; continuePrevious?: boolean;
}
export interface SeriesEpisode {
  id: string; title: string; summary: string; secondsPerScene: number;
  elements: ElementoDeContinuidade[]; scenes: SeriesScene[];
}
export interface VideoSeries {
  id: string; title: string; revision: number; note: string; language: string;
  aspectRatio: "9:16" | "16:9" | "1:1" | "4:5";
  generationProvider: SeriesGenerationProvider;
  byteplusVideoModel: string;
  kieImageModel: typeof SERIES_KIE_IMAGE_MODELS[number]["id"];
  kieVideoModel: string;
  speechMode: "native" | "silent";
  characterVoices: Record<string, string>;
  characterVoiceRefs?: Record<string, string>;
  omniCharacterIds: string[];
  omniAudioIds: string[];
  elements: ElementoDeContinuidade[]; episodes: SeriesEpisode[]; updatedAt: number;
}
export type SeriesSummary = Pick<VideoSeries, "id" | "title" | "revision" | "updatedAt">;
export interface SceneMedia {
  id: string; status: string; url?: string; error?: string;
}
/** `job` é a tomada escolhida; `takes` guarda as anteriores para comparar. */
interface SavedMedia { signature: string; job: SceneMedia; takes?: SceneMedia[] }
export type SeriesDependencies = {
  media: (body: Record<string, unknown>) => Promise<{ job: SceneMedia }>;
  compose: (body: Record<string, unknown>) => Promise<unknown>;
};
const seriesKey = (key: string) => `video_series:${id.parse(key)}`;
const INDEX = "video_series_index";

export function newEpisode(series: VideoSeries): SeriesEpisode {
  return {
    id: crypto.randomUUID(), title: `Episódio ${series.episodes.length + 1}`, summary: "",
    secondsPerScene: 10,
    elements: series.elements.map((e) => ({ ...e })), scenes: [],
  };
}

export interface ParsedDialogueLine { speakerId: string; speakerName: string; text: string }

/** Converte `Personagem: fala` em turnos verificáveis para impedir bocas simultâneas. */
export function parseSceneDialogue(dialogue: string, characters: ElementoDeContinuidade[]): ParsedDialogueLine[] {
  const raw = dialogue.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!raw.length) return [];
  const byName = new Map(characters.map((character) => [character.nome.trim().toLocaleLowerCase(), character]));
  return raw.map((line, index) => {
    const match = /^([^:]{1,120}):\s*(.+)$/.exec(line);
    if (!match) {
      if (characters.length === 1) return { speakerId: characters[0].id, speakerName: characters[0].nome, text: line };
      throw new Error(`Fala ${index + 1}: use o formato "Personagem: texto" para o modelo saber qual boca deve se mover.`);
    }
    const character = byName.get(match[1].trim().toLocaleLowerCase());
    if (!character) throw new Error(`Fala ${index + 1}: "${match[1].trim()}" não é um personagem selecionado nesta cena.`);
    return { speakerId: character.id, speakerName: character.nome, text: match[2].trim() };
  });
}

/** Fotos do elemento, a principal primeiro, sem repetição. */
export function referenciasDoElemento(element: Pick<ElementoDeContinuidade, "referenciaUrl" | "referenciaUrls">): string[] {
  return [...new Set([element.referenciaUrl, ...(element.referenciaUrls ?? [])].filter((v): v is string => !!v))]
    .slice(0, MAX_REFERENCIAS_POR_ELEMENTO);
}

/**
 * Distribui as fotos em rodadas: primeiro a principal de cada elemento, depois
 * a segunda de cada um, e assim por diante. Quando o limite do modelo aperta,
 * todo personagem continua com a foto principal — o que sobra são ângulos extras.
 */
function distribuirReferencias(listas: string[][], limite: number): string[] {
  const principais = [...new Set(listas.flatMap((lista) => lista.slice(0, 1)))];
  if (principais.length > limite) {
    throw new Error(`Esta cena tem ${principais.length} elementos com foto, mas o modelo aceita ${limite} referências. Tire elementos da cena.`);
  }
  const urls: string[] = [];
  for (let rodada = 0; rodada < MAX_REFERENCIAS_POR_ELEMENTO; rodada++) {
    for (const lista of listas) {
      const url = lista[rodada];
      if (url && !urls.includes(url) && urls.length < limite) urls.push(url);
    }
  }
  return urls;
}

export interface SceneExtras { previousFrameUrl?: string }

export function prepareSeriesScene(series: VideoSeries, episodeId: string, sceneId: string, extras: SceneExtras = {}) {
  const episode = series.episodes.find((e) => e.id === episodeId);
  const shot = episode?.scenes.find((s) => s.id === sceneId);
  if (!episode || !shot) throw new Error("Episódio ou cena não encontrado.");
  if (!shot.direction.trim()) throw new Error("Descreva as ações e a câmera da cena.");
  const selected = shot.elementIds.map((key) => episode.elements.find((e) => e.id === key)!);
  if (selected.some((e) => !e || !e.descricao.trim())) throw new Error("Preencha a descrição dos elementos selecionados.");
  if (selected.some((e) => e.tipo === "personagem" && !referenciasDoElemento(e).length)) {
    throw new Error("Cada personagem da cena precisa de uma imagem oficial de referência.");
  }
  const listas = selected.map((e) => referenciasDoElemento(e));
  const previous = extras.previousFrameUrl;
  const imageUrls = distribuirReferencias(listas, MAX_REFERENCIAS_DA_IMAGEM - (previous ? 1 : 0));
  if (previous && !imageUrls.includes(previous)) imageUrls.push(previous);
  const characters = selected.filter((element) => element.tipo === "personagem");
  const dialogueLines = parseSceneDialogue(shot.dialogue, characters);
  const selectedModel = findSeriesVideoModel(
    series.generationProvider,
    series.generationProvider === "kieai" ? series.kieVideoModel : series.byteplusVideoModel,
  );
  if (series.speechMode === "native" && dialogueLines.length > 0 && !selectedModel.nativeAudio) {
    throw new Error(`${selectedModel.label} cria vídeo mudo. Escolha um modelo com fala e lip-sync nativos.`);
  }
  const videoMode: SeriesVideoMode = shot.videoMode === "reference" ? "reference" : "first_frame";
  if (videoMode === "reference" && !selectedModel.referenceMode) {
    throw new Error(`${selectedModel.label} não aceita as fotos do elenco no vídeo. Use o modo "quadro inicial" ou escolha o Seedance 2.0/2.5.`);
  }

  // Modo referência: as fotos vão direto ao vídeo, com a numeração do vídeo.
  let videoImageUrls: string[] = [];
  const audioUrls: string[] = [];
  const audioOfSpeaker = new Map<string, number>();
  if (videoMode === "reference") {
    const limite = selectedModel.maxReferenceImages - (previous ? 1 : 0);
    videoImageUrls = distribuirReferencias(listas, limite);
    if (previous && !videoImageUrls.includes(previous)) videoImageUrls.push(previous);
    if (series.speechMode === "native") {
      for (const line of dialogueLines) {
        const voiceUrl = series.characterVoiceRefs?.[line.speakerId];
        if (!voiceUrl || audioOfSpeaker.has(line.speakerId)) continue;
        if (audioUrls.length >= selectedModel.maxReferenceAudios) {
          throw new Error(`O modelo aceita no máximo ${selectedModel.maxReferenceAudios} vozes de referência por cena.`);
        }
        if (!audioUrls.includes(voiceUrl)) audioUrls.push(voiceUrl);
        audioOfSpeaker.set(line.speakerId, audioUrls.indexOf(voiceUrl) + 1);
      }
    }
  }

  const identityLines = (urls: string[]) => selected.map((e, index) => {
    const indices = listas[index].filter((ref) => urls.includes(ref)).map((ref) => urls.indexOf(ref) + 1);
    // Uma foto só: exatamente o texto de antes, para não invalidar cenas já geradas.
    const ref = indices.length === 1 ? ` [reference image ${indices[0]}]`
      : indices.length > 1 ? ` [reference images ${indices.join(", ")} — same identity, different angles]` : "";
    return `${e.tipo}: ${e.nome}${ref}: ${e.descricao}`;
  });
  const previousLine = (urls: string[]) => previous
    ? `Previous shot [reference image ${urls.indexOf(previous) + 1}]: continue from it — same location, lighting and continuity of positions and props, unless the direction below changes them.`
    : "";
  const sceneLines = (withSummary: boolean) => [
    "Keep faces consistent. Clothing follows this scene; do not copy reference clothing when a new outfit is specified.",
    series.note,
    withSummary && episode.summary.trim() && `Episode context: ${episode.summary.trim()}`,
    `Scene direction: ${shot.direction}`,
    shot.wardrobe && `Wardrobe for this scene: ${shot.wardrobe}`,
    shot.emotion && `Emotion and objective: ${shot.emotion}`,
    shot.props && `Props: ${shot.props}`,
  ];
  const buildImagePrompt = (withSummary: boolean) => [
    "Cinematic scene. Preserve the identity and apparent age of each selected character. No captions or poster lettering.",
    ...identityLines(imageUrls), previousLine(imageUrls), ...sceneLines(withSummary),
  ].filter(Boolean).join("\n");
  const buildReferenceHeader = (withSummary: boolean) => [
    "Cinematic scene. The reference images are the official identity of each character, place and object: keep the same face, apparent age, body and hair in every frame. Do not copy the reference backgrounds or poses. No captions or poster lettering.",
    ...identityLines(videoImageUrls), previousLine(videoImageUrls), ...sceneLines(withSummary),
  ].filter(Boolean).join("\n");
  const dialoguePrompt = dialogueLines.length && series.speechMode === "native"
    ? [
        `Native synchronized production audio. Spoken language: ${series.language}. No narrator, no voice-over, no captions, no subtitles and no on-screen dialogue text.`,
        "Perform the following dialogue verbatim. Only one character speaks at a time. During each turn, only the named speaker moves their lips; every other visible character keeps their mouth naturally closed and reacts silently.",
        ...dialogueLines.map((line, index) => {
          const voice = series.characterVoices[line.speakerId]?.trim();
          const audio = audioOfSpeaker.get(line.speakerId);
          return `${index + 1}. ${line.speakerName}${voice ? ` (stable voice: ${voice})` : ""}${audio ? ` (voice: reference audio ${audio})` : ""}: "${line.text}"`;
        }),
        "Finish every spoken line before the final frame. Match mouth shapes and timing precisely to the spoken words.",
      ].join("\n")
    : "No spoken dialogue. No narration. Keep all mouths naturally closed.";
  const buildVideoPrompt = (withSummary: boolean) => [
    videoMode === "reference" ? buildReferenceHeader(withSummary) : buildImagePrompt(withSummary), dialoguePrompt,
  ].join("\n");
  const imagePrompt = buildImagePrompt(true);
  const videoPrompt = buildVideoPrompt(true);
  if (videoPrompt.length > 12000) throw new Error("A cena e suas descrições ultrapassam 12.000 caracteres. Reduza o texto antes de gerar.");
  return {
    episode, shot, imageUrls, imagePrompt, videoPrompt, dialogueLines, selectedModel, videoMode, videoImageUrls, audioUrls,
    // O resumo do episódio entra nas próximas gerações mas não invalida as já feitas.
    signatureImagePrompt: buildImagePrompt(false), signatureVideoPrompt: buildVideoPrompt(false),
  };
}

type ScenePlan = ReturnType<typeof prepareSeriesScene>;

async function fingerprint(value: unknown) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

type MediaKind = "image" | "video";
interface MediaKeyResult { key: string; signature: string; plan: ScenePlan; frame?: SavedMedia | null }

/**
 * Plano da cena com a imagem da cena anterior, quando a continuidade está
 * ligada. Com `strict`, falta de imagem anterior é erro; sem, devolve null
 * (a consulta de status só diz "nada gerado ainda").
 */
async function planFor(kv: KVNamespace, series: VideoSeries, episodeId: string, sceneId: string, strict: boolean): Promise<ScenePlan | null> {
  const episode = series.episodes.find((e) => e.id === episodeId);
  const index = episode?.scenes.findIndex((s) => s.id === sceneId) ?? -1;
  const shot = index >= 0 ? episode!.scenes[index] : undefined;
  let previousFrameUrl: string | undefined;
  if (shot?.continuePrevious && index > 0) {
    const previousScene = episode!.scenes[index - 1];
    const previousKey = await mediaKey(kv, series, episodeId, previousScene.id, "image", false).catch(() => null);
    const previous = previousKey ? await readRecord<SavedMedia>(kv, previousKey.key) : null;
    if (previous?.job.status === "completed" && previous.job.url) previousFrameUrl = previous.job.url;
    else if (strict) throw new Error(`Gere a imagem da cena anterior (${previousScene.title || "cena anterior"}) antes de continuar a partir dela.`);
    else return null;
  }
  return prepareSeriesScene(series, episodeId, sceneId, { previousFrameUrl });
}

async function mediaKey(kv: KVNamespace, series: VideoSeries, episodeId: string, sceneId: string, kind: MediaKind, strict = true): Promise<MediaKeyResult | null> {
  const plan = await planFor(kv, series, episodeId, sceneId, strict);
  if (!plan) return null;
  // Campos novos só entram na assinatura quando usados: cenas geradas antes
  // destas opções continuam com a mesma chave e não precisam ser refeitas.
  const extras: Record<string, unknown> = {};
  let frame: SavedMedia | null | undefined;
  if (kind === "video" && plan.videoMode === "reference") {
    extras.mode = "reference";
    extras.videoRefs = plan.videoImageUrls;
    if (plan.audioUrls.length) extras.voices = plan.audioUrls;
  } else if (kind === "video" && plan.selectedModel.inputKind !== "text") {
    const frameKey = await mediaKey(kv, series, episodeId, sceneId, "image", strict);
    frame = frameKey ? await readRecord<SavedMedia>(kv, frameKey.key) : null;
    // Depois de refazer a imagem, o vídeo passa a depender da tomada escolhida.
    if (frame?.takes?.length) extras.frame = frame.job.id;
  }
  // Immutable content-addressed media: later edits cannot overwrite previous clips.
  const signature = await fingerprint({ prompt: kind === "image" ? plan.signatureImagePrompt : plan.signatureVideoPrompt,
    refs: plan.imageUrls, ratio: series.aspectRatio, seconds: plan.episode.secondsPerScene,
    provider: series.generationProvider,
    model: kind === "image" ? series.kieImageModel : (series.generationProvider === "kieai" ? series.kieVideoModel : series.byteplusVideoModel),
    speechMode: series.speechMode, voices: series.characterVoices, omniCharacterIds: series.omniCharacterIds, omniAudioIds: series.omniAudioIds,
    ...(Object.keys(extras).length ? { extras } : {}) });
  return { key: `series_media:${series.id}:${episodeId}:${sceneId}:${kind}:${signature}`, signature, plan, frame };
}

const EM_ANDAMENTO = ["queued", "processing"];

export async function executeVideoSeries(
  kv: KVNamespace | undefined, action: string, args: Record<string, unknown>, deps?: SeriesDependencies,
): Promise<unknown> {
  if (!kv) throw new Error("Armazenamento não configurado.");
  if (action === "list") return { series: await readList<SeriesSummary>(kv, INDEX) };
  if (action === "save") {
    const parsed = seriesSchema.safeParse(args.series);
    if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join(" "));
    const series = parsed.data as VideoSeries;
    if (JSON.stringify(series).length > 500000) throw new Error("Série muito grande. Divida em temporadas.");
    const previous = await readRecord<VideoSeries>(kv, seriesKey(series.id));
    if ((previous?.revision || 0) !== series.revision) throw new Error("Esta série mudou. Recarregue antes de salvar para preservar as edições.");
    const saved = { ...series, revision: series.revision + 1, updatedAt: Date.now() };
    await kv.put(seriesKey(saved.id), JSON.stringify(saved));
    const all = await readList<SeriesSummary>(kv, INDEX);
    const { id: key, title, revision, updatedAt } = saved;
    await kv.put(INDEX, JSON.stringify([{ id: key, title, revision, updatedAt }, ...all.filter((s) => s.id !== key)]));
    return { series: saved };
  }
  const stored = await readRecord<VideoSeries>(kv, seriesKey(String(args.series_id || "")));
  if (!stored) throw new Error("Série não encontrada nesta conta.");
  const normalized = seriesSchema.safeParse(stored);
  if (!normalized.success) throw new Error("A série salva precisa ser revisada antes de gerar mídia.");
  const series = normalized.data as VideoSeries;
  if (action === "get") return { series };
  const episodeId = id.parse(args.episode_id);
  if (action === "compose") {
    const episode = series.episodes.find((e) => e.id === episodeId);
    if (!episode?.scenes.length) throw new Error("Adicione cenas ao episódio.");
    const clips = await Promise.all(episode.scenes.map(async (s) => {
      const media = await mediaKey(kv, series, episode.id, s.id, "video");
      const saved = media ? await readRecord<SavedMedia>(kv, media.key) : null;
      if (saved?.job.status !== "completed" || !saved.job.url) throw new Error(`Conclua o vídeo da cena ${s.title || s.id} e atualize seu status antes de montar.`);
      return { mediaUrl: saved.job.url, mediaType: "video" as const, layout: "media-fullscreen" as const,
        mediaFit: "contain" as const, includeMediaAudio: true, overlay: false };
    }));
    const dimensions = FORMATOS[series.aspectRatio];
    const compositionKey = `series_composition:${series.id}:${episode.id}:${await fingerprint({ title: series.title, episode, ratio: series.aspectRatio, clips })}`;
    const existingComposition = await readRecord<unknown>(kv, compositionKey);
    if (existingComposition) return existingComposition;
    const html = buildComposition("short-video-v1", { title: episode.title, scenes: clips,
      width: dimensions.width, height: dimensions.height,
      durationSeconds: episode.secondsPerScene * clips.length, equalSceneTiming: true });
    if (!deps) throw new Error("Renderer indisponível.");
    const result = await deps.compose({ title: `${series.title} — ${episode.title}`, templateId: "short-video-v1",
      aspectRatio: series.aspectRatio, fps: 30, html,
      files: { "series-episode.json": JSON.stringify({ seriesId: series.id, episode, revision: series.revision }) } });
    await kv.put(compositionKey, JSON.stringify(result));
    return result;
  }
  const sceneId = id.parse(args.scene_id);
  if (action === "prepare") {
    const plan = await planFor(kv, series, episodeId, sceneId, true);
    if (!plan) throw new Error("Cena indisponível.");
    return { imagePrompt: plan.imagePrompt, videoPrompt: plan.videoPrompt, imageUrls: plan.imageUrls,
      videoMode: plan.videoMode, videoImageUrls: plan.videoImageUrls, audioUrls: plan.audioUrls,
      duration: plan.episode.secondsPerScene, ratio: series.aspectRatio, provider: series.generationProvider,
      imageModel: series.generationProvider === "kieai" ? series.kieImageModel : "seedream-4-5-251128",
      videoModel: series.generationProvider === "kieai" ? series.kieVideoModel : series.byteplusVideoModel,
      generateAudio: series.speechMode === "native" && plan.dialogueLines.length > 0,
      billing: plan.selectedModel.billing, modelNote: plan.selectedModel.note };
  }
  if (!["image", "video", "status", "cancel", "select_take"].includes(action)) throw new Error("Ação não suportada.");
  const kind: MediaKind = action === "image" ? "image" : action === "video" ? "video" : args.kind === "image" ? "image" : "video";
  const readOnly = action === "status" || action === "cancel" || action === "select_take";
  const media = await mediaKey(kv, series, episodeId, sceneId, kind, !readOnly);
  if (!media) return { job: null, takes: [] };
  const { key, signature, plan } = media;
  const current = await readRecord<SavedMedia>(kv, key);
  const takes = current?.takes ?? [];
  if (action === "select_take") {
    if (!current) throw new Error("Nenhuma versão gerada nesta cena.");
    if (EM_ANDAMENTO.includes(current.job.status)) throw new Error("Aguarde a versão atual terminar antes de trocar.");
    const chosen = takes.find((take) => take.id === String(args.take_id || ""));
    if (!chosen || chosen.status !== "completed") throw new Error("Versão não encontrada.");
    const rest = [...(current.job.status === "completed" ? [current.job] : []), ...takes.filter((take) => take.id !== chosen.id)];
    await kv.put(key, JSON.stringify({ signature, job: chosen, takes: rest }));
    return { job: chosen, takes: rest };
  }
  if (action === "status" || action === "cancel") {
    if (!current) return { job: null, takes: [] };
    if (["completed", "failed", "cancelled"].includes(current.job.status)) return { job: current.job, takes };
    if (!deps) throw new Error("Geração indisponível.");
    const result = await deps.media({ action, jobId: current.job.id, provider: series.generationProvider });
    await kv.put(key, JSON.stringify({ signature, job: result.job, takes }));
    return { ...result, takes };
  }
  const newTake = args.new_take === true;
  if (current && EM_ANDAMENTO.includes(current.job.status)) {
    if (newTake) throw new Error("Aguarde a versão atual terminar antes de gerar outra.");
    return { job: current.job, takes, reused: true };
  }
  // Reopening/repeating an action reuses the same completed job — a nova
  // tomada só é criada (e cobrada) quando pedida explicitamente.
  if (current && current.job.status === "completed" && !newTake) return { job: current.job, takes, reused: true };
  if (!deps) throw new Error("Geração indisponível.");
  let imageUrls = plan.imageUrls;
  let audioUrls: string[] = [];
  const reference = kind === "video" && plan.videoMode === "reference";
  if (kind === "video") {
    if (reference) {
      imageUrls = plan.videoImageUrls;
      audioUrls = plan.audioUrls;
    } else if (plan.selectedModel.inputKind === "text") {
      imageUrls = [];
    } else {
      const frame = media.frame;
      if (!frame?.job.url || frame.job.status !== "completed") throw new Error("Gere e revise a imagem desta cena antes de animar.");
      imageUrls = [frame.job.url];
    }
  }
  const result = await deps.media({ provider: series.generationProvider, kind, prompt: kind === "image" ? plan.imagePrompt : plan.videoPrompt,
    imageUrls, ratio: series.aspectRatio, duration: plan.episode.secondsPerScene,
    model: series.generationProvider === "kieai"
      ? (kind === "image" ? series.kieImageModel : series.kieVideoModel)
      : (kind === "image" ? "seedream-4-5-251128" : series.byteplusVideoModel),
    imageMode: kind === "video" && series.generationProvider === "kieai" ? (reference ? "reference" : "first_last") : undefined,
    ...(reference && series.generationProvider === "byteplus" ? { imageRole: "reference_image" } : {}),
    ...(audioUrls.length ? { audioUrls } : {}),
    generateAudio: kind === "video" && series.speechMode === "native" && plan.dialogueLines.length > 0,
    characterIds: kind === "video" ? series.omniCharacterIds : undefined,
    audioIds: kind === "video" ? series.omniAudioIds : undefined });
  const nextTakes = (current?.job.status === "completed" ? [current.job, ...takes] : takes).slice(0, MAX_TOMADAS_GUARDADAS);
  await kv.put(key, JSON.stringify({ signature, job: result.job, takes: nextTakes }));
  return { ...result, takes: nextTakes };
}

export const VIDEO_SERIES_MCP_TOOLS = [{
  name: "manage_video_series",
  description: "Séries com elenco e referências oficiais por episódio. O documento escolhe generationProvider=byteplus ou kieai; a montagem final continua no HyperFrames. list/get/save organizam; prepare mostra prompts e referências sem gastar crédito; image gera quadro; video anima o quadro revisado (videoMode=first_frame) ou manda as fotos do elenco direto ao Seedance 2.x (videoMode=reference, sem quadro); status/cancel acompanham; compose monta os clipes escolhidos. image/video com new_take=true geram OUTRA versão (cobrada) e guardam a anterior; select_take troca a versão usada (kind + take_id). Chamadas image/video usam créditos do provedor escolhido. save recebe o documento inteiro com revision atual; get antes de editar.",
  inputSchema: { type: "object", properties: {
    action: { type: "string", enum: ["list", "get", "save", "prepare", "image", "video", "status", "cancel", "select_take", "compose"] },
    series_id: { type: "string" }, episode_id: { type: "string" }, scene_id: { type: "string" },
    kind: { type: "string", enum: ["image", "video"] },
    new_take: { type: "boolean", description: "Com image/video: gera outra versão mesmo já existindo uma pronta (consome créditos)." },
    take_id: { type: "string", description: "Com select_take: id de uma versão anterior devolvida em takes." },
    series: { type: "object", description: "Documento: id, title, revision(0 ao criar), note, language, aspectRatio, generationProvider(byteplus|kieai), byteplusVideoModel, kieImageModel, kieVideoModel, speechMode(native|silent), characterVoices, characterVoiceRefs (id do personagem → URL https de áudio com a voz; só no modo referência), omniCharacterIds, omniAudioIds, elements (cada um com referenciaUrl e até 4 referenciaUrls: frente, perfil, corpo inteiro, rosto) e episodes (summary entra no prompt; cenas com videoMode first_frame|reference e continuePrevious). Em diálogo com vários personagens, use uma linha por turno no formato Personagem: fala. Máximo 10 cenas por episódio; segundos por cena conforme o modelo (Seedance 1.x até 12, 2.0 até 15, 2.5 até 30)." },
  }, required: ["action"], additionalProperties: false },
}];
