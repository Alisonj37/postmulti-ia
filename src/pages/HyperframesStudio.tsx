import { useStudioNarration } from "@/hooks/useStudioNarration";
// HyperFrames Studio — vídeo a partir de template, renderizado no servidor.
//
// Entra AO LADO do editor de vídeo, nunca no lugar dele: o editor funciona
// hoje e é o requisito número um do plano não quebrá-lo.
//
// A tela é dividida em duas metades porque o trabalho é: escrever de um lado,
// ver do outro. O preview é um iframe com a composição REAL — a mesma que o
// renderer vai abrir. Não é uma aproximação desenhada em React, que
// inevitavelmente divergiria do resultado e viraria mentira.

import { buildHyperframesPreview } from "../../cf-shared/hyperframesPreview";
import { mergeStudioProjectFiles, MAX_SOURCE_HTML_CHARS, restoreStudioProjectState } from "@/lib/hyperframesProject";
import MotionDesignerPanel from "@/components/MotionDesignerPanel";
import MotionAudioControls from "@/components/MotionAudioControls";
import { normalizeMotionVisual } from "../../cf-shared/motionOptions";
import MotionCompositionPanel, { type MotionPromptDraft } from "@/components/MotionCompositionPanel";
import VideoUseStudioPanel, { type VideoUseExportToHyperframesPayload } from "@/components/video-editor/VideoUseStudioPanel";
import { MOTION_COMPOSITION_FILE, updateMotionAudio, validateMotionComposition, type MotionComposition, type MotionCaptionStyle } from "../../cf-shared/motionComposition";
import type { GeneratedMotion } from "@/services/motionDesignService";
import { rememberMedia } from "@/services/mediaLibraryService";
import { normalizeMotionDesign, type MotionDesign } from "../../cf-shared/motionDesign";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  HYPERFRAMES_QUICK_PRESETS,
  HyperframesTurboBar,
  HyperframesStoryboardTimeline,
  type HyperframesQuickPreset,
} from "@/components/video-editor/HyperframesQuickToolbar";
import {
  Film,
  Loader2,
  Play,
  AlertTriangle,
  PowerOff,
  Download,
  XCircle,
  CheckCircle2,
  Send,
  Images,
  WandSparkles,
  RefreshCw,
  Trash2,
  Undo2,
  Redo2,
  ChevronDown,
  ArrowUp,
  ArrowDown,
  Copy,
  Save,
  Pause,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import { toast } from "sonner";
import { FORMATOS, servidorAtualDeRenderPrecisaAtencao, type AspectRatio, type RenderQuality } from "../../cf-shared/hyperframes";
import {
  SCENE_LAYOUTS,
  TEMPLATES,
  TRANSITIONS,
  assetResolutionWarning,
  buildComposition,
  fitNarrationDuration,
  duracaoDoHtml,
  type MediaFit,
  type MediaType,
  type MotionEffect,
  type SceneLayout,
  type TemplateSceneInput,
  type TransitionKind,
} from "../../cf-shared/hyperframesTemplates";
import { MOVIMENTOS_DE_CAMERA } from "../../cf-shared/movimentoDeCamera";
import { GRUPOS as GRUPOS_DE_CINEMA, sufixoDeCinema, type EscolhaDeCinema } from "../../cf-shared/cinema";
import { ELENCO_VAZIO, sufixoDeContinuidade, referenciasDeContinuidade, type Elenco } from "../../cf-shared/continuidade";
import {
  aprovada as cenaAprovada,
  cenasParaGerar,
  duplicarCena,
  moverCena,
  removerCena,
  resumirStoryboard,
} from "../../cf-shared/storyboard";
import { ehApenasPiso, estimarGasto, passaDoTeto, servicoPorModelo } from "../../cf-shared/custoEmDinheiro";
import { Checkbox } from "@/components/ui/checkbox";
import { formatarUsd } from "@/components/AvisoDeCusto";
import { useTetoGastoUsd } from "@/lib/custoControle";
import PainelDeContinuidade from "@/components/PainelDeContinuidade";
import AvisoServidorDeRender from "@/components/AvisoServidorDeRender";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { ChaveDeTexto } from "@/lib/i18n";
import { estimarCusto, emMinutos, PRAZO_DO_RENDER_S } from "../../cf-shared/hyperframesCusto";
import { avaliarDuracao, maximoDeSegundosPorModelo, promptDeVideoUnico } from "../../cf-shared/videoUnico";
import { planScriptScenes } from "../../cf-shared/hyperframesScenes";
import {
  ModuloDesligado,
  createProject,
  CLIMAS_MUSICA,
  VOZES_NARRACAO,
  PROVEDORES_NARRACAO,
  MODELOS_GEMINI_TTS,
  findFreeMusic,
  generateVideoScript,
  findFreeSceneAssets,
  generateBytePlusMedia,
  getBytePlusMediaStatus,
  cancelBytePlusMedia,
  getRenderStatus,
  listRenderJobs,
  listProjects,
  getProject,
  getRenderServerHealth,
  cancelRender,
  requestRender,
  updateProject,
  type GeminiTtsModel,
  type RenderJob,
  type ProjectSummary,
} from "@/services/hyperframesService";
import { useHistorico } from "@/hooks/useHistorico";

/** De quanto em quanto tempo a tela pergunta como vai o render. */
const POLL_MS = 3000;
/** Teto do intervalo quando a rede falha: 3s → 6s → 12s → 24s → 30s. */
const POLL_MAXIMO_MS = 30_000;
/** A partir daqui a mensagem para de contar falhas e diz que vai insistir. */
const FALHAS_ATE_ESPACAR = 5;
const RECOVERY_KEY = "pmia_hyperframes_recovery";

/** Estados em que ainda faz sentido continuar perguntando. */
const VIVOS = ["queued", "preparing", "rendering", "uploading", "cancelling"];
const BYTEPLUS_IMAGE_MODELS = [
  { id: "gemini-3.1-flash-lite-image", label: "✨ Gemini Flash Image — Google IA (Principal)" },
  { id: "gemini-nano-banana-2.1", label: "✨ Gemini Nano Banana 2.1 — Google IA (Alta Qualidade)" },
  { id: "seedream-4-5-251128", label: "Seedream 4.5 — BytePlus" },
  { id: "seedream-4-0-250828", label: "Seedream 4.0 — BytePlus" },
];
const BYTEPLUS_VIDEO_MODELS = [
  { id: "gemini-omni-1.1-flash", label: "✨ Gemini Omni Flash 1.1 — Google IA (Principal)" },
  { id: "seedance-1-5-pro-251215", label: "Seedance 1.5 Pro — BytePlus" },
  { id: "seedance-1-0-pro-250528", label: "Seedance 1.0 Pro — BytePlus" },
  { id: "seedance-1-0-pro-fast-251015", label: "Seedance 1.0 Pro Fast — BytePlus" },
];

type StudioScene = TemplateSceneInput & {
  continuityIds?: string[];
  query: string;
  credit?: string;
  sourcePage?: string;
  stored?: boolean;
  /** Aprovada para gerar. Ausente conta como sim — ver cf-shared/storyboard.ts. */
  aprovada?: boolean;
  /** Job persistente da geração desta cena; permite sair e continuar depois. */
  generationJobId?: string;
  generationStatus?: "queued" | "processing" | "completed" | "failed" | "cancelled";
  generationError?: string;
};

export default function HyperframesStudio() {
  const { t, preco, idioma } = useIdioma();
  const [motionDesign, setMotionDesign] = useState<MotionDesign | null>(null);
  const [templateId, setTemplateId] = useState(TEMPLATES[0].id);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("9:16");
  const [duracao, setDuracao] = useState(15);
  const [duracaoTexto, setDuracaoTexto] = useState("15");
  useEffect(() => {
    setDuracaoTexto(String(duracao));
  }, [duracao]);
  const [script, setScript] = useState(HYPERFRAMES_QUICK_PRESETS[0].script);
  const [scriptTopic, setScriptTopic] = useState(HYPERFRAMES_QUICK_PRESETS[0].topic);
  const [scriptProvider, setScriptProvider] = useState<"gemini" | "openai" | "openrouter">("gemini");
  const [researchScript, setResearchScript] = useState(true);
  const [generatingScript, setGeneratingScript] = useState(false);
  const [scriptSourceCount, setScriptSourceCount] = useState(0);
  const [title, setTitle] = useState(HYPERFRAMES_QUICK_PRESETS[0].title);
  const [subtitle, setSubtitle] = useState(HYPERFRAMES_QUICK_PRESETS[0].subtitle);
  const [brand, setBrand] = useState("PostMulti IA");
  const [cta, setCta] = useState(HYPERFRAMES_QUICK_PRESETS[0].cta);
  const [imageUrl, setImageUrl] = useState("");
  const [mediaType, setMediaType] = useState<MediaType>("image");
  const [mediaFit, setMediaFit] = useState<MediaFit>("cover");
  const [layout, setLayout] = useState<SceneLayout>("media-fullscreen");
  // "zoomIn" é o mesmo movimento que "zoomSlow" fazia — só passou a ter nome
  // na lista de câmera. Trocar o padrão aqui não muda nenhum vídeo.
  const [motion, setMotion] = useState<MotionEffect>("zoomIn");
  // A direção de cena vale para o vídeo inteiro, e não por cena: quem dirige
  // escolhe uma linguagem visual e a mantém — trocar de lente entre cenas é o
  // que faz um vídeo parecer colagem de fontes diferentes.
  const [cinema, setCinema] = useState<EscolhaDeCinema>({});
  // O elenco do projeto: quem e o que precisa continuar igual entre as cenas.
  const [elenco, setElenco] = useState<Elenco>(ELENCO_VAZIO);
  const [transition, setTransition] = useState<TransitionKind>("crossfade");
  const [logoUrl, setLogoUrl] = useState("");
  const [musicUrl, setMusicUrl] = useState("");
  const [climaMusica, setClimaMusica] = useState("calmo");
  const [voz, setVoz] = useState("francisca");
  const [ttsProvider, setTtsProvider] = useState<"gemini" | "openai">("gemini");
  const [geminiTtsModel, setGeminiTtsModel] = useState<GeminiTtsModel>("gemini-3.8-flash-lite-tts");
  const [motionCaptionStyle, setMotionCaptionStyle] = useState<MotionCaptionStyle>("capcut");
  const [creditoMusica, setCreditoMusica] = useState("");
  const [buscandoMusica, setBuscandoMusica] = useState(false);
  const [captions, setCaptions] = useState("");
  const [assetWarning, setAssetWarning] = useState<string | null>(null);
  // Desfazer/refazer no editor de cenas.
  //
  // A assinatura de `definir` é a do `useState`, então as treze chamadas que
  // já mexiam em `setScenes` continuam iguais — mexer em treze lugares seria a
  // chance de esquecer um, e um caminho de edição fora do histórico é pior que
  // não ter histórico: a pessoa confia no Ctrl+Z e perde trabalho.
  const historicoDeCenas = useHistorico<StudioScene[]>(HYPERFRAMES_QUICK_PRESETS[0].scenes);
  const scenes = historicoDeCenas.valor;
  const setScenes = historicoDeCenas.definir;
  const [montandoCenas, setMontandoCenas] = useState(false);
  const [gerandoBytePlus, setGerandoBytePlus] = useState<"image" | "video" | null>(null);
  const [modeloImagem, setModeloImagem] = useState(BYTEPLUS_IMAGE_MODELS[0].id);
  const [modeloVideo, setModeloVideo] = useState(BYTEPLUS_VIDEO_MODELS[0].id);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [duracaoPorCena, setDuracaoPorCena] = useState(5);
  const [bibliotecaCenaIndex, setBibliotecaCenaIndex] = useState<number | null>(null);
  const [omniRefImages, setOmniRefImages] = useState<string[]>([]);
  const [omniRefUrlInput, setOmniRefUrlInput] = useState("");
  const [omniRefLibraryOpen, setOmniRefLibraryOpen] = useState(false);
  const omniRefFileInputRef = useRef<HTMLInputElement>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>(HYPERFRAMES_QUICK_PRESETS[0].id);
  const [turboRunning, setTurboRunning] = useState(false);
  const [turboStepLabel, setTurboStepLabel] = useState("");
  const [previewStageWidth, setPreviewStageWidth] = useState(340);

  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectFiles, setProjectFiles] = useState<Record<string, string>>({});
  const [sourceEditing, setSourceEditing] = useState(false);
  const [sourceHtml, setSourceHtml] = useState("");
  const [motionDraft, setMotionDraft] = useState<MotionPromptDraft>({ prompt: "", provider: "openai", model: "", assets: [] });
  const [previousMotion, setPreviousMotion] = useState<{ html: string; editing: boolean; files: Record<string, string>; title: string; aspectRatio: AspectRatio; duration: number } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewAudioError, setPreviewAudioError] = useState<string | null>(null);
  const [previewMarkup, setPreviewMarkup] = useState("");
  const [previewTime, setPreviewTime] = useState(0);
  const [previewDuration, setPreviewDuration] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loadingProject, setLoadingProject] = useState(false);
  const [job, setJob] = useState<RenderJob | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [pollAttempt, setPollAttempt] = useState(0);
  const [gerandoVideoUnico, setGerandoVideoUnico] = useState(false);
  const [videoUnicoUrl, setVideoUnicoUrl] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [desligado, setDesligado] = useState<string | null>(null);
  const [painelAtivo, setPainelAtivo] = useState<"motion" | "roteiro" | "videouse">("motion");
  const tetoUsd = useTetoGastoUsd();
  const [autorizadoTeto, setAutorizadoTeto] = useState(false);
  const completedHandledRef = useRef<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const previewStageRef = useRef<HTMLDivElement>(null);
  const bytePlusCancelRef = useRef(false);
  const bytePlusResumeRef = useRef(new Set<string>());
  const projectEpochRef = useRef(0);
  const narration = useStudioNarration(script.trim() || [title, subtitle].filter(Boolean).join(". "), voz, duracao, projectEpochRef);
  const { generate: generateStudioNarration, restore: restoreNarration } = narration;
  const narrationUrl = narration.result?.url || "";
  const narrationSeconds = narration.result?.seconds || 0;
  const legendasCronometradas = useMemo(() => narration.result?.captions || [], [narration.result]);
  const narrando = narration.busy;
  const narrationStatus = !narration.enabled ? "Vídeo sem narração."
    : narrando ? "Gerando voz e legendas…"
    : narration.error || (narration.needsUpdate ? "O texto, a voz ou a duração mudou. Gere a narração novamente."
    : narration.ready ? (
        narration.source === "external"
          ? "Áudio externo pronto. Sem legendas automáticas."
          : narration.result?.provider === "gemini"
            ? "Voz e legendas prontas pelo Google Gemini 3.8 TTS (prioridade principal)."
            : narration.result?.provider === "openai"
              ? "Voz e legendas prontas pela OpenAI (cobrança na chave configurada)."
              : "Voz e legendas prontas."
      )
    : "Gere a voz e as legendas antes de exportar, ou desative a narração.");

  const formato = FORMATOS[aspectRatio];
  // A linha do tempo aceita no máximo dez cenas. Para 60 segundos, o padrão
  // de 10 segundos por cena cria exatamente seis espaços para os clipes.
  const quantidadeCenasProprias = Math.min(10, Math.max(1, Math.ceil(duracao / duracaoPorCena)));
  const segundosPorCenaPropria = Math.round((duracao / quantidadeCenasProprias) * 10) / 10;

  // A DURAÇÃO QUE VAI SER RENDERIZADA. Hoje é a do seletor: a fala se encaixa
  // no tempo escolhido (e não o contrário), então o vídeo nunca cresce sozinho.
  const duracaoFinal = useMemo(
    () => fitNarrationDuration(duracao, narrationSeconds, legendasCronometradas),
    [duracao, narrationSeconds, legendasCronometradas],
  );
  const custoDoRender = useMemo(() => estimarCusto(duracaoFinal, "high"), [duracaoFinal]);

  // O QUE A PRÓXIMA GERAÇÃO VAI COBRAR. "Gerar cenas" esconde quantas chamadas
  // de API saem; com a chave do cliente, esse número é informação de preço.
  const storyboardAGerar = useMemo(
    () =>
      scenes.filter((cena) => cenaAprovada(cena) && !cena.mediaUrl).length,
    [scenes],
  );

  // QUANTO ISSO VAI CUSTAR, na chave do cliente. O número sai antes do clique
  // porque, com BYO API, é ele quem paga — e hoje ele decide sem ver preço.
  const gastoDaGeracao = useMemo(
    () => ({
      imagem: estimarGasto([{ servico: "byteplus-seedream", quantidade: storyboardAGerar }]),
      video: estimarGasto([
        {
          servico: "byteplus-seedance",
          quantidade: storyboardAGerar * Math.max(4, Math.min(12, Math.round(duracao / Math.max(1, storyboardAGerar)))),
        },
      ]),
      videoUnico: estimarGasto([{ servico: servicoPorModelo(modeloVideo), quantidade: duracao }]),
    }),
    [storyboardAGerar, duracao, modeloVideo],
  );

  const algumPassaDoTeto =
    passaDoTeto(gastoDaGeracao.imagem, tetoUsd) ||
    passaDoTeto(gastoDaGeracao.video, tetoUsd) ||
    passaDoTeto(gastoDaGeracao.videoUnico, tetoUsd);

  useEffect(() => {
    setAutorizadoTeto(false);
  }, [storyboardAGerar, duracao, modeloVideo, modeloImagem]);

  const storyboard = useMemo(
    () =>
      resumirStoryboard(
        scenes.map((cena, i) => ({
          indice: i,
          segundos: segundosPorCenaPropria,
          mediaUrl: cena.mediaUrl,
          aprovada: cena.aprovada,
        })),
      ),
    [scenes, segundosPorCenaPropria],
  );

  // A composição é recalculada a cada tecla — é barato, é só string, e é a
  // MESMA função que o servidor usará para renderizar.
  const composicao = useMemo(
    () =>
      buildComposition(templateId, {
        motionDesign: motionDesign || undefined,
        title,
        subtitle,
        brand,
        cta,
        imageUrl,
        mediaUrl: imageUrl,
        mediaType,
        mediaFit,
        layout,
        motion,
        transition,
        logoUrl,
        narrationUrl,
        narrationSeconds,
        musicUrl,
        captions,
        timedCaptions: legendasCronometradas,
        scenes: scenes.length >= 1 ? scenes.filter(cenaAprovada) : undefined,
        // Cenas montadas manualmente ocupam intervalos iguais: o tempo
        // escolhido por cena continua sendo respeitado também no render final.
        equalSceneTiming: scenes.length >= 1,
        width: formato.width,
        height: formato.height,
        durationSeconds: duracao,
      }),
    [
      motionDesign,
      templateId,
      title,
      subtitle,
      brand,
      cta,
      imageUrl,
      mediaType,
      mediaFit,
      layout,
      motion,
      transition,
      logoUrl,
      narrationUrl,
      narrationSeconds,
      musicUrl,
      captions,
      legendasCronometradas,
      scenes,
      formato,
      duracao,
    ],
  );

  const studioSnapshot = useMemo(() => ({
    version: 1, narrationState: narration.saved, motionCaptionStyle, sourceEditing, motionDesign, motionDraft, templateId, aspectRatio, duracao, script, scriptTopic, scriptProvider, researchScript,
    title, subtitle, brand, cta, imageUrl, mediaType, mediaFit, layout, motion, transition, logoUrl,
    narrationUrl, narrationSeconds, musicUrl, climaMusica, voz, legendasCronometradas, captions, scenes,
    duracaoPorCena, modeloImagem, modeloVideo, cinema, elenco,
  }), [
    narration.saved, motionCaptionStyle, sourceEditing, motionDesign, motionDraft, templateId, aspectRatio, duracao, script, scriptTopic, scriptProvider, researchScript, title, subtitle,
    brand, cta, imageUrl, mediaType, mediaFit, layout, motion, transition, logoUrl, narrationUrl,
    narrationSeconds, musicUrl, climaMusica, voz, legendasCronometradas, captions, scenes, duracaoPorCena,
    modeloImagem, modeloVideo, cinema, elenco,
  ]);

  const sourceHtmlOverLimit = sourceEditing && sourceHtml.length > MAX_SOURCE_HTML_CHARS;
  const podeRenderizar = sourceEditing
    ? Boolean(sourceHtml.trim()) && !sourceHtmlOverLimit && !previewError
    : Boolean(scenes.length || imageUrl.trim() || script.trim() || title.trim());
  const htmlForPreview = sourceEditing
    ? projectFiles[MOTION_COMPOSITION_FILE]
      ? updateMotionAudio(sourceHtml, {
          narrationUrl,
          musicUrl,
          durationSeconds: duracao,
          timedCaptions: legendasCronometradas,
          captionStyle: motionCaptionStyle,
        })
      : sourceHtml
    : composicao;
  const currentMotion = useMemo<MotionComposition | null>(() => {
    if (!sourceEditing || !projectFiles[MOTION_COMPOSITION_FILE]) return null;
    try { return validateMotionComposition(JSON.parse(projectFiles[MOTION_COMPOSITION_FILE]), { assets: motionDraft.assets, durationSeconds: duracao }); }
    catch { return null; }
  }, [sourceEditing, projectFiles, motionDraft.assets, duracao]);
  const motionRevision = JSON.stringify([projectEpochRef.current, projectId, aspectRatio, duracao, htmlForPreview, motionDraft.assets, motionDesign, narrationUrl, musicUrl]);
  const applyGeneratedMotion = (result: GeneratedMotion) => {
    setPreviousMotion({ html: htmlForPreview, editing: sourceEditing, files: projectFiles, title, aspectRatio, duration: duracao });
    setSourceHtml(result.html);
    setSourceEditing(true);
    setProjectFiles((files) => ({ ...files, [MOTION_COMPOSITION_FILE]: JSON.stringify(result.composition) }));
    setTitle(result.composition.name);
    setAspectRatio(result.aspectRatio);
    setDuracao(result.durationSeconds);
    setPreviewError(null);
    const headings = Array.from(result.composition.markup.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi))
      .map((m) => m[1].replace(/<[^>]+>/g, "").trim())
      .filter(Boolean);
    const textBlocks = Array.from(result.composition.markup.matchAll(/<(?:h[1-3]|p)[^>]*>([\s\S]*?)<\/(?:h[1-3]|p)>/gi))
      .map((m) => m[1].replace(/<[^>]+>/g, "").trim())
      .filter(Boolean);
    const totalScenes = Math.max(1, headings.length || motionDraft.visual?.sceneCount || 3);
    const syncedScenes: StudioScene[] = Array.from({ length: totalScenes }, (_, idx) => {
      const asset = motionDraft.assets.length > 0 ? motionDraft.assets[idx % motionDraft.assets.length] : undefined;
      const headline = headings[idx] || `${result.composition.name} — Cena ${idx + 1}`;
      return {
        headline,
        body: `Motion Graphics · Cena ${idx + 1}`,
        query: headline,
        mediaUrl: asset?.url || "",
        mediaType: asset?.kind || "image",
        mediaFit: "cover",
        layout: "media-fullscreen",
        motion: "zoomIn",
        aprovada: true,
        stored: true,
      };
    });
    setScenes(syncedScenes);

    const promptFallback = motionDraft.prompt
      .replace(/[-•*]\s*Cena\s*\d+\s*(?:\([^)]*\))?\s*[:—-]?\s*/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    const spokenText = (script.trim() || textBlocks.join(". ") || promptFallback || result.composition.name).trim();
    if (!script.trim() && spokenText) {
      setScript(spokenText);
    }

    const epoch = projectEpochRef.current;
    if (narration.enabled) {
      void generateStudioNarration(spokenText, voz, result.durationSeconds)
        .then((r) => {
          if (projectEpochRef.current !== epoch) return;
          if (r.textUsed) setScript(r.textUsed);
          toast.success("Voz e legendas do Motion prontas.");
        })
        .catch((error) => {
          if (projectEpochRef.current === epoch && error?.name !== "AbortError") {
            toast.error(error instanceof Error ? error.message : "Não foi possível gerar a voz do Motion.");
          }
        });
    }
    if (!musicUrl.trim()) {
      setBuscandoMusica(true);
      void findFreeMusic(climaMusica, result.durationSeconds)
        .then((faixa) => {
          if (projectEpochRef.current !== epoch) return;
          if (faixa?.url) {
            setMusicUrl(faixa.url);
            setCreditoMusica([faixa.title, faixa.creator, faixa.license].filter(Boolean).join(" · "));
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (projectEpochRef.current === epoch) setBuscandoMusica(false);
        });
    }

    setMotionDraft((prev) => ({ ...prev, prompt: "" }));
    toast.success("Composição do Motion pronta. Acompanhe a geração da voz no painel de áudio.");
  };
  const undoGeneratedMotion = () => {
    if (!previousMotion) return;
    setSourceHtml(previousMotion.html); setSourceEditing(previousMotion.editing); setProjectFiles(previousMotion.files);
    setTitle(previousMotion.title); setAspectRatio(previousMotion.aspectRatio); setDuracao(previousMotion.duration);
    setPreviousMotion(null); setPreviewError(null);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setPreviewMarkup(htmlForPreview), sourceEditing ? 250 : 0);
    setPreviewError(null); setPreviewAudioError(null);
    return () => window.clearTimeout(timer);
  }, [htmlForPreview, sourceEditing]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { type?: unknown; duration?: unknown; seconds?: unknown } | null;
      if (data?.type === "hyperframes:ready" && typeof data.duration === "number" && Number.isFinite(data.duration)) {
        setPreviewDuration(Math.max(0, data.duration));
        setPreviewTime(0);
      }
      if (data?.type === "hyperframes:error") setPreviewError(String((data as { message?: unknown }).message || "Não foi possível carregar a animação.").slice(0, 300));
      if (data?.type === "hyperframes:audio-error") setPreviewAudioError(String((data as { message?: unknown }).message || "Não foi possível ouvir o áudio na prévia.").slice(0, 300));
      if (data?.type === "hyperframes:audio-ready") setPreviewAudioError(null);
      if (data?.type === "hyperframes:time" && typeof data.seconds === "number" && Number.isFinite(data.seconds)) {
        setPreviewTime(Math.max(0, data.seconds));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const hasPreviewContent = Boolean(htmlForPreview.trim() || script.trim() || imageUrl.trim() || scenes.length);

  useEffect(() => {
    const el = previewStageRef.current;
    if (!el) return;
    const measure = () => {
      const rectW = el.getBoundingClientRect?.().width || el.clientWidth;
      if (rectW > 40) setPreviewStageWidth(rectW);
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [aspectRatio, painelAtivo, sourceEditing, hasPreviewContent]);

  useEffect(() => {
    setAssetWarning(null);
    const src = imageUrl.trim();
    if (!src || !/^https?:\/\//i.test(src)) return;

    if (mediaType === "video") {
      const media = document.createElement("video");
      media.preload = "metadata";
      media.onloadedmetadata = () =>
        setAssetWarning(assetResolutionWarning(media.videoWidth, media.videoHeight, formato.width, formato.height, mediaFit));
      media.onerror = () => setAssetWarning(t("hf.erroValidarVideo"));
      media.src = src;
      return () => {
        media.removeAttribute("src");
        media.load();
      };
    }

    const media = new Image();
    media.onload = () =>
      setAssetWarning(assetResolutionWarning(media.naturalWidth, media.naturalHeight, formato.width, formato.height, mediaFit));
    media.onerror = () => setAssetWarning(t("hf.erroValidarImagem"));
    media.src = src;
    return () => {
      media.onload = null;
      media.onerror = null;
    };
  }, [imageUrl, mediaType, mediaFit, formato.width, formato.height, t]);

  const rodando = job ? VIVOS.includes(job.status) : false;

  const enviarComandoParaPrevia = useCallback((type: string, seconds?: number) => {
    iframeRef.current?.contentWindow?.postMessage({ type, seconds }, "*");
  }, []);

  const updateScene = useCallback((index: number, patch: Partial<StudioScene>) => {
    setScenes((current) => current.map((scene, sceneIndex) => (sceneIndex === index ? { ...scene, ...patch } : scene)));
  }, [setScenes]);

  const updateSceneByJobId = useCallback((jobId: string, patch: Partial<StudioScene>) => {
    setScenes((current) => current.map((scene) => (scene.generationJobId === jobId ? { ...scene, ...patch } : scene)));
  }, [setScenes]);

  /**
   * Salva a imagem gerada sem depender do render final. O fetch cria um Blob
   * local, portanto o atributo download funciona mesmo quando a URL do R2 não
   * envia Content-Disposition. Para uma URL externa que bloqueie CORS, abrimos
   * a imagem para o usuário ainda conseguir salvá-la no navegador.
   */
  const baixarImagemCena = useCallback(async (scene: StudioScene, index: number) => {
    const src = scene.mediaUrl?.trim();
    if (!src) return;

    const base = (scene.headline || scene.query || `cena-${index + 1}`)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase()
      .slice(0, 60) || `cena-${index + 1}`;
    const extensao = /\.(png|jpe?g|webp)(?:$|[?#])/i.exec(src)?.[1]?.toLowerCase() || "jpg";
    const nome = `postmulti-${base}.${extensao === "jpeg" ? "jpg" : extensao}`;

    try {
      const resposta = await fetch(src);
      if (!resposta.ok) throw new Error(`A imagem respondeu ${resposta.status}`);
      const blob = await resposta.blob();
      if (blob.size === 0) throw new Error("A imagem veio vazia");

      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = nome;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1_000);
      toast.success(t("hf.imagemBaixada", { nome }));
    } catch {
      const link = document.createElement("a");
      link.href = src;
      link.target = "_blank";
      link.rel = "noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.info("A imagem abriu em outra aba. Use o menu do navegador para salvá-la.");
    }
  }, [t]);

  const aplicarSnapshot = useCallback((value: Record<string, unknown>) => {
    setMotionDesign(value.motionDesign ? normalizeMotionDesign(value.motionDesign) : null);
    const draft = value.motionDraft as Partial<MotionPromptDraft> | undefined;
    setMotionDraft({
      prompt: typeof draft?.prompt === "string" ? draft.prompt.slice(0, 6000) : "",
      provider: draft?.provider === "openrouter" ? "openrouter" : "openai",
      model: typeof draft?.model === "string" ? draft.model.slice(0, 100) : "",
      assets: Array.isArray(draft?.assets) ? draft.assets.filter((asset) => asset && typeof asset.url === "string" && typeof asset.name === "string" && (asset.kind === "image" || asset.kind === "video")).slice(0, 12) : [],
      ...(draft?.visual ? { visual: normalizeMotionVisual(draft.visual) } : {}),
      ...(draft?.aspectRatio && Object.prototype.hasOwnProperty.call(FORMATOS, draft.aspectRatio) ? { aspectRatio: draft.aspectRatio } : {}),
      ...(typeof draft?.durationSeconds === "number" ? { durationSeconds: Math.min(60, Math.max(2, draft.durationSeconds)) } : {}),
    });
    if (typeof value.templateId === "string") setTemplateId(value.templateId);
    if (typeof value.aspectRatio === "string" && value.aspectRatio in FORMATOS) setAspectRatio(value.aspectRatio as AspectRatio);
    if (typeof value.duracao === "number") setDuracao(Math.min(60, Math.max(2, value.duracao)));
    if (typeof value.script === "string") setScript(value.script);
    if (typeof value.scriptTopic === "string") setScriptTopic(value.scriptTopic);
    if (value.scriptProvider === "openai" || value.scriptProvider === "openrouter") setScriptProvider(value.scriptProvider);
    if (typeof value.researchScript === "boolean") setResearchScript(value.researchScript);
    if (typeof value.title === "string") setTitle(value.title);
    if (typeof value.subtitle === "string") setSubtitle(value.subtitle);
    if (typeof value.brand === "string") setBrand(value.brand);
    if (typeof value.cta === "string") setCta(value.cta);
    if (typeof value.imageUrl === "string") setImageUrl(value.imageUrl);
    if (value.mediaType === "image" || value.mediaType === "video") setMediaType(value.mediaType);
    if (value.mediaFit === "cover" || value.mediaFit === "contain") setMediaFit(value.mediaFit);
    if (typeof value.layout === "string") setLayout(value.layout as SceneLayout);
    if (typeof value.motion === "string") setMotion(value.motion as MotionEffect);
    if (typeof value.transition === "string") setTransition(value.transition as TransitionKind);
    if (typeof value.logoUrl === "string") setLogoUrl(value.logoUrl);
    restoreNarration(value);
    if (typeof value.musicUrl === "string") setMusicUrl(value.musicUrl);
    if (typeof value.climaMusica === "string") setClimaMusica(value.climaMusica);
    if (typeof value.voz === "string") setVoz(value.voz);
    setMotionCaptionStyle(["capcut", "cinema", "neon", "minimal", "none"].includes(String(value.motionCaptionStyle)) ? value.motionCaptionStyle as MotionCaptionStyle : "capcut");
    if (typeof value.captions === "string") setCaptions(value.captions);
    if (Array.isArray(value.scenes)) setScenes(value.scenes as StudioScene[]);
    if (typeof value.duracaoPorCena === "number") setDuracaoPorCena(value.duracaoPorCena);
    if (typeof value.modeloImagem === "string") setModeloImagem(value.modeloImagem);
    if (typeof value.modeloVideo === "string") setModeloVideo(value.modeloVideo);
    if (value.cinema && typeof value.cinema === "object") setCinema(value.cinema as EscolhaDeCinema);
    if (value.elenco && typeof value.elenco === "object") setElenco(value.elenco as Elenco);
    if (typeof value.sourceEditing === "boolean") setSourceEditing(value.sourceEditing);
  }, [setScenes, restoreNarration]);

  const carregarProjeto = useCallback(async (id: string) => {
    const epoch = ++projectEpochRef.current;
    restoreNarration();
    setTurboRunning(false); setTurboStepLabel("");
    setLoadingProject(true);
    try {
      const { project } = await getProject(id);
      if (epoch !== projectEpochRef.current) return;
      setPreviousMotion(null); setPreviewError(null);
      setMotionDraft({ prompt: "", provider: "openai", model: "", assets: [] });
      setProjectId(project.id);
      setMotionDesign(null);
      setTitle(project.title);
      setTemplateId(project.templateId);
      setAspectRatio(project.aspectRatio);
      setProjectFiles(project.files || {});
      const restored = restoreStudioProjectState(project.html, project.files);
      setSourceHtml(restored.sourceHtml);
      setSourceEditing(restored.sourceEditing);
      if (restored.snapshot) aplicarSnapshot(restored.snapshot);
      if (!restored.snapshot) {
        // Projetos criados pela API/MCP abrem o HTML salvo diretamente para
        // que o autosave nunca substitua uma composição externa pela padrão.
        const segundos = duracaoDoHtml(project.html);
        if (segundos > 0) setDuracao(Math.min(60, Math.max(2, Math.round(segundos))));
      }
      localStorage.setItem(RECOVERY_KEY, JSON.stringify({ projectId: project.id }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("hf.erroAbrirProjeto"));
    } finally {
      if (epoch === projectEpochRef.current) setLoadingProject(false);
    }
  }, [aplicarSnapshot, restoreNarration, t]);

  const salvarProjeto = useCallback(async (silencioso = false) => {
    const epoch = projectEpochRef.current;
    if (sourceEditing && sourceHtml.length > MAX_SOURCE_HTML_CHARS) {
      throw new Error(t("hf.limiteHtml", { limite: MAX_SOURCE_HTML_CHARS.toLocaleString() }));
    }
    const files = mergeStudioProjectFiles(projectFiles, studioSnapshot);
    const dados = {
      title: title || t("hf.novoVideo"),
      templateId,
      aspectRatio,
      fps: 30,
      html: htmlForPreview,
      files,
    };
    const { project } = projectId ? await updateProject(projectId, dados) : await createProject(dados);
    if (epoch !== projectEpochRef.current) return project;
    // Auxiliary files are loaded with the project; saving must not restart autosave.
    setProjectId(project.id);
    setProjects((current) => [{ id: project.id, title: project.title, templateId: project.templateId, aspectRatio: project.aspectRatio, compositionVersion: project.compositionVersion, updatedAt: project.updatedAt }, ...current.filter((item) => item.id !== project.id)]);
    let recovery: { jobId?: string } = {};
    try { recovery = JSON.parse(localStorage.getItem(RECOVERY_KEY) || "{}"); } catch { /* vazio */ }
    localStorage.setItem(RECOVERY_KEY, JSON.stringify({ projectId: project.id, jobId: recovery.jobId }));
    if (!silencioso) toast.success(t("hf.projetoSalvo"));
    return project;
  }, [title, templateId, aspectRatio, htmlForPreview, sourceEditing, sourceHtml, projectFiles, studioSnapshot, projectId, t]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [{ projects: saved }, { jobs }] = await Promise.all([listProjects(), listRenderJobs()]);
        if (!active) return;
        setProjects(saved);
        let recovery: { projectId?: string; jobId?: string } = {};
        try { recovery = JSON.parse(localStorage.getItem(RECOVERY_KEY) || "{}"); } catch { /* vazio */ }
        const candidate = recovery.jobId ? await getRenderStatus(recovery.jobId).catch(() => null) : null;
        const activeJob = candidate?.job && VIVOS.includes(candidate.job.status)
          ? candidate.job
          : jobs.find((j) => VIVOS.includes(j.status)) || null;
        if (activeJob) {
          setJob(activeJob);
          if (recovery.projectId && saved.some((item) => item.id === recovery.projectId)) {
            void carregarProjeto(recovery.projectId);
          }
        }
      } catch (error) {
        if (error instanceof ModuloDesligado) setDesligado(error.comoLigar);
      }
    })();
    return () => { active = false; };
  }, [carregarProjeto]);

  useEffect(() => {
    if (!projectId || loadingProject) return;
    const timer = window.setTimeout(() => { void salvarProjeto(true).catch(() => undefined); }, 1800);
    return () => window.clearTimeout(timer);
  }, [projectId, loadingProject, studioSnapshot, sourceHtml, salvarProjeto]);

  useEffect(() => {
    if (!projectId && !job) return;
    localStorage.setItem(RECOVERY_KEY, JSON.stringify({ projectId: projectId || undefined, jobId: job?.jobId }));
  }, [projectId, job]);

  const buscarFotoCena = useCallback(
    async (index: number, query: string) => {
      const clean = query.trim();
      if (!clean) return;
      const cena = scenes[index];
      const result = await findFreeSceneAssets([clean], formato, {
        sceneTexts: [[cena?.headline, cena?.body].filter(Boolean).join(". ") || clean],
        topic: script || clean,
      });
      const asset = result.assets[0];
      if (!asset) throw new Error(`Não encontrei fotografia CC0/domínio público para “${clean}”.`);
      updateScene(index, {
        mediaUrl: asset.url,
        mediaType: "image",
        mediaFit: "cover",
        query: clean,
        credit: [asset.title, asset.creator, asset.license].filter(Boolean).join(" · "),
        sourcePage: asset.sourcePage,
        stored: asset.stored,
      });
    },
    // scenes e script entram porque a busca agora manda o texto da cena junto:
    // sem eles o callback congelaria o roteiro antigo e traduziria o texto
    // errado depois de qualquer edição.
    [formato, updateScene, scenes, script],
  );

  const gerarNarracao = useCallback(async (targetSeconds = duracao, voice = voz) => {
    const epoch = projectEpochRef.current;
    const texto = (script.trim() || [title, subtitle].filter(Boolean).join(". ")).trim();
    if (!texto) { toast.error(t("hf.erro.roteiroAntesNarracao")); return; }
    try {
      const r = await generateStudioNarration(texto, voice, targetSeconds, {
        provider: ttsProvider,
        model: ttsProvider === "gemini" ? geminiTtsModel : undefined,
      });
      if (epoch !== projectEpochRef.current) return;
      if (r.textUsed) setScript(r.textUsed);
      const providerLabel = r.provider === "gemini" ? "Gemini 3.8 TTS" : r.provider === "openai" ? "OpenAI TTS" : "Edge TTS";
      toast.success(`Narração pronta (${providerLabel}): ${r.seconds.toFixed(1)}s, com ${r.captions.length} legendas sincronizadas.${r.trimmed ? " O roteiro foi encurtado para caber no vídeo." : ""}`);
    } catch (error) {
      if (epoch === projectEpochRef.current && !(error instanceof Error && error.name === "AbortError")) {
        toast.error(error instanceof Error ? error.message : t("hf.erroNarracao"));
      }
    }
  }, [script, title, subtitle, voz, duracao, generateStudioNarration, ttsProvider, geminiTtsModel, t]);

  const escolherVoz = (voice: string) => {
    setVoz(voice);
    void gerarNarracao(duracao, voice);
  };

  const buscarTrilha = useCallback(async () => {
    setBuscandoMusica(true);
    try {
      const faixa = await findFreeMusic(climaMusica, duracao);
      setMusicUrl(faixa.url);
      setCreditoMusica([faixa.title, faixa.creator, faixa.license].filter(Boolean).join(" · "));
      // A duração aparece porque é o que decide se a trilha serve: faixa mais
      // curta que o vídeo entrega silêncio no fim, e silêncio soa como defeito.
      toast.success(
        faixa.seconds
          ? `Trilha encontrada: ${faixa.title} (${faixa.seconds}s para um vídeo de ${duracao}s).`
          : `Trilha encontrada: ${faixa.title}.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("hf.erroTrilha"));
    } finally {
      setBuscandoMusica(false);
    }
  }, [climaMusica, duracao, t]);

  const gerarRoteiroPorTema = useCallback(async () => {
    const topic = scriptTopic.trim();
    if (!topic) {
      toast.error(t("hf.faltaTema"));
      return;
    }
    setGeneratingScript(true);
    setJob(null);
    try {
      const generated = await generateVideoScript({
        topic,
        durationSeconds: duracao,
        provider: scriptProvider,
        research: researchScript,
        language: idioma,
      });
      setScript(generated.script);
      setTitle(generated.title);
      setScenes([]);
      setScriptSourceCount(generated.sources.length);
      if (generated.researchWarning) toast.warning(`Roteiro gerado, mas a pesquisa avisou: ${generated.researchWarning}`);
      toast.success(
        `Roteiro pronto com ${generated.wordCount} palavras para ${generated.durationSeconds}s · ${generated.provider === "openai" ? "OpenAI" : "OpenRouter"} / ${generated.model}.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("hf.erroRoteiro"));
    } finally {
      setGeneratingScript(false);
    }
  }, [scriptTopic, duracao, scriptProvider, researchScript, idioma, setScenes, t]);

  const montarMinhasCenas = useCallback(() => {
    setJob(null);
    // Sem roteiro, usamos rótulos neutros só para abrir os espaços de mídia.
    // O planejador compartilhado continua retornando vazio para entrada vazia,
    // como suas outras telas e testes já esperam.
    const roteiroBase = script.trim() || Array.from({ length: quantidadeCenasProprias }, (_, index) => `Cena ${index + 1}.`).join(" ");
    const planned = planScriptScenes(roteiroBase, duracao, {
      topic: script || "vídeo",
      brand,
      cta,
      logoUrl,
      sceneCount: quantidadeCenasProprias,
    });
    if (planned.length < 1) {
      toast.error(t("hf.erro.cenas"));
      return;
    }
    setScenes(planned);
    if (script.trim() && planned[0]?.headline) setTitle(planned[0].headline);
    toast.success(
      `${planned.length} cenas preparadas para ${duracao}s (cerca de ${segundosPorCenaPropria}s por cena). Escolha os clipes ou imagens na Biblioteca.`,
    );
  }, [script, duracao, brand, cta, logoUrl, quantidadeCenasProprias, segundosPorCenaPropria, setScenes, t]);

  const montarCenasDoRoteiro = useCallback(async () => {
    if (!script.trim()) {
      toast.error(t("hf.erro.roteiroPrimeiro"));
      return;
    }
    setMontandoCenas(true);
    setJob(null);
    try {
      const planned = planScriptScenes(script, duracao, { topic: script, brand, cta, logoUrl });
      if (planned.length < 1) throw new Error("O roteiro não gerou nenhuma cena.");
      setScenes(planned);
      const result = await findFreeSceneAssets(planned.map((scene) => scene.query), formato, {
        sceneTexts: planned.map((scene) => [scene.headline, scene.body].filter(Boolean).join(". ")),
        topic: script,
      });
      const ready: StudioScene[] = planned.map((scene, index) => {
        const asset = result.assets[index];
        if (!asset) return scene;
        return {
          ...scene,
          mediaUrl: asset.url,
          mediaType: "image",
          mediaFit: "cover",
          credit: [asset.title, asset.creator, asset.license].filter(Boolean).join(" · "),
          sourcePage: asset.sourcePage,
          stored: asset.stored,
        };
      });
      setScenes(ready);
      if (ready[0]?.headline) setTitle(ready[0].headline);
      // ZERO FOTO NÃO É SUCESSO. O aviso verde dizendo "0 fotografias
      // encontradas" fez o vídeo ser renderizado sem imagem nenhuma, com a
      // tela dando a entender que estava tudo certo.
      const found = ready.filter((scene) => scene.mediaUrl).length;
      if (found === 0) {
        toast.error(
          `${ready.length} cenas montadas, mas NENHUMA fotografia foi encontrada — o vídeo sairia só com fundo colorido. ` +
            "Tente um tema mais concreto, ou escolha a imagem de cada cena à mão antes de renderizar.",
        );
      } else if (found < ready.length) {
        toast.warning(`${ready.length} cenas montadas, mas só ${found} com fotografia. As demais ficam sem imagem.`);
      } else {
        toast.success(`${ready.length} cenas montadas, todas com fotografia gratuita.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("hf.erroMontar"));
    } finally {
      setMontandoCenas(false);
    }
  }, [script, duracao, brand, cta, logoUrl, formato, setScenes, t]);

  const aplicarPresetRapido = useCallback(
    (preset: HyperframesQuickPreset) => {
      setJob(null);
      setSourceEditing(false);
      setActivePresetId(preset.id);
      setTemplateId(preset.templateId);
      setAspectRatio(preset.aspectRatio);
      setDuracao(preset.durationSeconds);
      setDuracaoPorCena(preset.sceneDurationSeconds);
      setLayout(preset.layout);
      setMotion(preset.motion);
      setTransition(preset.transition);
      setClimaMusica(preset.musicMood);
      setTitle(preset.title);
      setSubtitle(preset.subtitle);
      setCta(preset.cta);
      setScriptTopic(preset.topic);
      setScript(preset.script);
      setScenes(preset.scenes.map((scene) => ({ ...scene })));
      toast.success(`Modelo "${preset.label}" carregado na prévia e na timeline!`);
    },
    [setScenes],
  );

  const gerarVideoCompletoTurbo = useCallback(async () => {
    const topicOrScript = (scriptTopic.trim() || script.trim() || title.trim()).slice(0, 500);
    if (!topicOrScript) {
      toast.error(t("hf.faltaTema"));
      return;
    }
    const epoch = projectEpochRef.current;
    setTurboRunning(true);
    setJob(null);
    setSourceEditing(false);
    try {
      let currentScript = script.trim();
      let currentTitle = title.trim();

      if (scriptTopic.trim() && (!currentScript || activePresetId !== null)) {
        setTurboStepLabel("1/3 Criando roteiro com IA...");
        try {
          const generated = await generateVideoScript({
            topic: scriptTopic.trim(),
            durationSeconds: duracao,
            provider: scriptProvider,
            research: researchScript,
            language: idioma,
          });
          if (epoch !== projectEpochRef.current) return;
          currentScript = generated.script;
          currentTitle = generated.title || currentTitle;
          setScript(currentScript);
          if (currentTitle) setTitle(currentTitle);
          setScriptSourceCount(generated.sources.length);
          setActivePresetId(null);
        } catch {
          if (epoch !== projectEpochRef.current) return;
          if (!currentScript) {
            currentScript = `${scriptTopic.trim()}. Confira os principais destaques e acompanhe nosso perfil para mais conteúdos.`;
            setScript(currentScript);
          }
          if (!currentTitle) {
            currentTitle = scriptTopic.trim();
            setTitle(currentTitle);
          }
        }
      }

      const planned = planScriptScenes(currentScript, duracao, {
        topic: scriptTopic.trim() || currentTitle || currentScript,
        brand,
        cta,
        logoUrl,
      });
      if (planned.length > 0) {
        setScenes(planned);
        if (!currentTitle && planned[0]?.headline) {
          currentTitle = planned[0].headline;
          setTitle(currentTitle);
        }
      }

      setTurboStepLabel("2/3 Gerando voz, trilha e cenas...");
      const [narrationRes, musicRes, assetsRes] = await Promise.allSettled([
        narration.enabled
          ? generateStudioNarration(currentScript, voz, duracao, {
              provider: ttsProvider,
              model: ttsProvider === "gemini" ? geminiTtsModel : undefined,
            })
          : Promise.resolve(null),
        findFreeMusic(climaMusica, duracao),
        planned.length > 0
          ? findFreeSceneAssets(
              planned.map((s) => s.query),
              formato,
              {
                sceneTexts: planned.map((s) => [s.headline, s.body].filter(Boolean).join(". ")),
                topic: scriptTopic.trim() || currentScript,
              },
            )
          : Promise.resolve({ assets: [] }),
      ]);

      if (epoch !== projectEpochRef.current) return;
      if (narrationRes.status === "rejected") throw narrationRes.reason;
      if (narrationRes.value?.textUsed) setScript(narrationRes.value.textUsed);

      if (musicRes.status === "fulfilled") {
        const faixa = musicRes.value;
        setMusicUrl(faixa.url);
        setCreditoMusica([faixa.title, faixa.creator, faixa.license].filter(Boolean).join(" · "));
      }

      if (assetsRes.status === "fulfilled" && planned.length > 0) {
        const ready: StudioScene[] = planned.map((scene, index) => {
          const asset = assetsRes.value.assets[index];
          if (!asset) return scene;
          return {
            ...scene,
            mediaUrl: asset.url,
            mediaType: "image",
            mediaFit: "cover",
            credit: [asset.title, asset.creator, asset.license].filter(Boolean).join(" · "),
            sourcePage: asset.sourcePage,
            stored: asset.stored,
          };
        });
        setScenes(ready);
      }

      setTurboStepLabel("3/3 Composição pronta");
      // Export/save uses the next committed state, including the returned narration.
      toast.success(narration.enabled ? "Composição montada com voz e legendas. Confira a prévia e exporte o vídeo." : "Composição montada sem narração. Confira a prévia.");
      if (musicRes.status === "rejected") toast.warning("A trilha não pôde ser gerada. Você pode tentar novamente no painel de áudio.");
    } catch (error) {
      if (epoch === projectEpochRef.current && !(error instanceof Error && error.name === "AbortError")) {
        toast.error(error instanceof Error ? error.message : "Não foi possível concluir a montagem expressa.");
      }
    } finally {
      if (epoch === projectEpochRef.current) { setTurboRunning(false); setTurboStepLabel(""); }
    }
  }, [
    scriptTopic,
    script,
    title,
    activePresetId,
    duracao,
    scriptProvider,
    researchScript,
    brand,
    cta,
    logoUrl,
    voz,
    climaMusica,
    formato,
    setScenes,
    narration.enabled,
    generateStudioNarration,
    ttsProvider,
    geminiTtsModel,
    idioma,
    t,
  ]);

  /**
   * O roteiro inteiro num vídeo só, sem cenas e sem render final.
   *
   * O caminho por cenas existe porque nenhum modelo gera mais de doze
   * segundos de uma vez. Abaixo desse teto, dividir é trabalho desperdiçado:
   * N chamadas pagas em vez de uma, mais uma renderização que pode falhar,
   * para um resultado que o Seedance entrega pronto — e sem as emendas onde a
   * imagem não casa.
   *
   * A rota já guarda o arquivo no R2 e o registra na Biblioteca sozinha, então
   * aqui não há nada para montar depois.
   */
  const gerarVideoUnico = useCallback(async () => {
    if (!script.trim()) {
      toast.error(t("hf.faltaRoteiroVideo"));
      return;
    }
    const limiteSegundos = maximoDeSegundosPorModelo(modeloVideo);
    const ehOmniFlash = modeloVideo.startsWith("gemini-omni");
    const nomeModelo = ehOmniFlash ? "Gemini Omni Flash 1.1" : "Seedance";
    const { segundos, precisaDeCenas } = avaliarDuracao(duracao, modeloVideo);
    if (precisaDeCenas) {
      // AVISAR, não cortar calado. A rota truncaria em silêncio, e a
      // pessoa receberia um vídeo mais curto do que pediu achando que o
      // aplicativo errou.
      toast.error(
        `Um vídeo único no ${nomeModelo} vai até ${limiteSegundos}s. Para ${duracao}s, reduza a duração para ${limiteSegundos}s ou use "Criar vídeos" para montar por cenas.`,
        { duration: 12000 },
      );
      return;
    }
    if (passaDoTeto(gastoDaGeracao.videoUnico, tetoUsd) && !autorizadoTeto) {
      toast.error(`Custo estimado (${formatarUsd(gastoDaGeracao.videoUnico.totalUsd)}) ultrapassa seu teto de ${formatarUsd(tetoUsd!)}. Confirme na caixa abaixo para continuar.`);
      return;
    }

    bytePlusCancelRef.current = false;
    setGerandoVideoUnico(true);
    try {
      const prompt = promptDeVideoUnico({ roteiro: script, marca: brand, cta }) + sufixoDeContinuidade(elenco);
      const refUrls = [
        ...omniRefImages,
        ...(imageUrl.trim() ? [imageUrl.trim()] : []),
        ...referenciasDeContinuidade(elenco),
      ].slice(0, 3);
      let { job } = await generateBytePlusMedia("video", prompt, {
        ratio: aspectRatio,
        duration: segundos,
        model: modeloVideo,
        imageUrls: refUrls,
      });

      let falhasDeRede = 0;
      for (let i = 0; i < 100 && !bytePlusCancelRef.current && (job.status === "queued" || job.status === "processing"); i += 1) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        try {
          ({ job } = await getBytePlusMediaStatus(job.id));
          falhasDeRede = 0;
        } catch {
          falhasDeRede += 1;
          // Igual ao caminho por cenas: rede ruim não declara falha do modelo
          // nem gera outra cobrança. O job continua no servidor.
          if (falhasDeRede >= 3) {
            toast.info("A consulta falhou, mas o vídeo continua sendo gerado. Ele aparece na Biblioteca quando ficar pronto.", { duration: 12000 });
            return;
          }
        }
      }

      if (bytePlusCancelRef.current) return;
      if (job.status === "completed" && job.url) {
        rememberMedia([{ url: job.url, kind: "video", title: title || "Vídeo Seedance", source: "hyperframes" }]);
        setScript("");
        setScriptTopic("");
        setVideoUnicoUrl(job.url);
        toast.success(t("hf.videoProntoBiblioteca"));
      } else if (job.status === "failed") {
        toast.error(job.error || "O Seedance não conseguiu gerar o vídeo.", { duration: 12000 });
      } else {
        toast.info("O vídeo ainda está sendo gerado. Ele aparece na Biblioteca quando ficar pronto.", { duration: 12000 });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("hf.erroVideo"), { duration: 12000 });
    } finally {
      setGerandoVideoUnico(false);
    }
  }, [script, title, duracao, brand, cta, aspectRatio, modeloVideo, elenco, imageUrl, omniRefImages, gastoDaGeracao.videoUnico, tetoUsd, autorizadoTeto, t]);

  const montarCenasBytePlus = useCallback(
    async (kind: "image" | "video") => {
      if (!script.trim()) {
        toast.error(t("hf.faltaRoteiroCenas"));
        return;
      }
      const gastoAlvo = kind === "image" ? gastoDaGeracao.imagem : gastoDaGeracao.video;
      if (passaDoTeto(gastoAlvo, tetoUsd) && !autorizadoTeto) {
        toast.error(`Custo estimado (${formatarUsd(gastoAlvo.totalUsd)}) ultrapassa seu teto de ${formatarUsd(tetoUsd!)}. Confirme abaixo antes de gerar.`);
        return;
      }
      bytePlusCancelRef.current = false;
      setGerandoBytePlus(kind);
      try {
        const planejadas = planScriptScenes(script, duracao, { brand, cta, logoUrl });
        if (planejadas.length < 1) throw new Error("O roteiro não gerou nenhuma cena.");

        // STORYBOARD: só as cenas aprovadas são geradas. Com a chave de API do
        // cliente, cada cena que escapa daqui é dinheiro dele saindo por algo
        // que ele já disse que não queria.
        //
        // A aprovação vem da lista JÁ NA TELA (`scenes`), casada por posição:
        // é ali que a pessoa recusou. Um roteiro ainda não montado não tem
        // recusa nenhuma, e aí tudo entra — que é o comportamento de sempre.
        const atuais: StudioScene[] = planejadas.map((planejada, i) => ({
          ...planejada,
          ...(scenes[i] || {}),
          aprovada: scenes[i]?.aprovada ?? true,
        }));
        const aprovadas = atuais.filter(cenaAprovada);
        if (aprovadas.length < 1) {
          toast.error(t("storyboard.nenhumaAprovada"));
          return;
        }

        // Usa a mesma regra da estimativa exibida na tela. Assim, o número de
        // chamadas cobradas nunca pode ser maior que o número informado antes
        // do clique, e uma cena já pronta não é substituída silenciosamente.
        const indicesAGerar = new Set(
          cenasParaGerar(
            atuais.map((cena, indice) => ({
              ...cena,
              indice,
              segundos: duracao / aprovadas.length,
            })),
          ).map((cena) => cena.indice),
        );
        if (indicesAGerar.size < 1) {
          toast.info(t("storyboard.nadaAGerar"));
          return;
        }

        const secondsPerVideoScene =
          kind === "video"
            ? Math.max(4, Math.min(maximoDeSegundosPorModelo(modeloVideo), Math.round(duracao / aprovadas.length)))
            : 0;
        // Mostra e salva o storyboard ANTES das chamadas. Cada resultado é
        // aplicado individualmente; uma cena com erro não apaga as que já
        // terminaram nem obriga a pagar por elas de novo.
        setScenes(atuais);
        const results = await Promise.allSettled(
          atuais.map(async (scene, index) => {
            if (!indicesAGerar.has(index)) return "reused" as const;
            // A direção de cena entra AQUI, no fim do prompt e antes de nada
            // mais: são termos que descrevem COMO a imagem é feita, e o
            // modelo os aplica ao que já foi descrito antes. Sem escolha
            // nenhuma, `sufixoDeCinema` devolve string vazia — e é de
            // propósito: uma vírgula solta no fim é lida pelo modelo como
            // instrução cortada.
            // A ORDEM AQUI IMPORTA: conteúdo, depois QUEM/ONDE (continuidade),
            // depois COMO é filmado (cinema). A continuidade descreve o sujeito
            // e precisa ficar perto dele; a direção de cena é tratamento, e
            // tratamento vem depois do que está sendo tratado.
            const prompt =
              [scene.headline, scene.body, scene.query, "cinematic realistic social media visual, no text, no watermark"]
                .filter(Boolean)
                .join(". ") +
              sufixoDeContinuidade(elenco, scene.continuityIds) +
              sufixoDeCinema(cinema);
            let generatedJobId = "";
            try {
              const sceneRefs = [
                ...(kind === "video" && scene.mediaType === "image" && scene.mediaUrl ? [scene.mediaUrl] : []),
                ...omniRefImages,
                ...referenciasDeContinuidade(elenco, scene.continuityIds),
              ].slice(0, 3);
              let { job: generated } = await generateBytePlusMedia(kind, prompt, {
                ratio: aspectRatio,
                duration: kind === "video" ? secondsPerVideoScene : Math.max(2, Math.round(duracao / aprovadas.length)),
                model: kind === "image" ? modeloImagem : modeloVideo,
                imageUrls: sceneRefs,
              });
              generatedJobId = generated.id;
              bytePlusResumeRef.current.add(generated.id);
              updateScene(index, {
                generationJobId: generated.id,
                generationStatus: generated.status,
                generationError: generated.error,
              });
              if (bytePlusCancelRef.current && ["queued", "processing"].includes(generated.status)) {
                ({ job: generated } = await cancelBytePlusMedia(generated.id));
              }
              if (kind === "video") {
                let networkFailures = 0;
                for (let i = 0; i < 100 && !bytePlusCancelRef.current && (generated.status === "queued" || generated.status === "processing"); i += 1) {
                  await new Promise((resolve) => setTimeout(resolve, POLL_MS));
                  try {
                    ({ job: generated } = await getBytePlusMediaStatus(generated.id));
                    networkFailures = 0;
                  } catch (error) {
                    networkFailures += 1;
                    updateSceneByJobId(generated.id, {
                      generationError: `Consulta temporariamente indisponível (${networkFailures}/3). A geração continua no servidor.`,
                    });
                    // Depois de três falhas de transporte, deixa o projeto
                    // retomar o mesmo job em segundo plano. Nunca cria outra
                    // cobrança nem declara falha de modelo sem confirmação.
                    if (networkFailures >= 3) {
                      bytePlusResumeRef.current.delete(generated.id);
                      return "pending" as const;
                    }
                    continue;
                  }
                  updateSceneByJobId(generated.id, {
                    generationStatus: generated.status,
                    generationError: generated.error,
                  });
                }
              }
              if ((generated.status === "queued" || generated.status === "processing") && !bytePlusCancelRef.current) {
                // Não declara falha: o ID persistido permite continuar ao
                // reabrir o projeto mesmo depois do limite de espera da tela.
                bytePlusResumeRef.current.delete(generated.id);
                return "pending" as const;
              }
              if (generated.status !== "completed" || !generated.url) {
                throw new Error(generated.error || (generated.status === "cancelled" ? "Geração cancelada." : "O BytePlus não concluiu esta cena."));
              }
              updateSceneByJobId(generated.id, {
                mediaUrl: generated.url,
                mediaType: kind,
                mediaFit: "cover",
                credit: kind === "image" ? "Seedream · BytePlus" : "Seedance · BytePlus",
                stored: true,
                generationStatus: "completed",
                generationError: undefined,
              });
              bytePlusResumeRef.current.delete(generated.id);
              return "completed" as const;
            } catch (error) {
              const message = error instanceof Error ? error.message : "O BytePlus não concluiu esta cena.";
              const patch = {
                generationStatus: bytePlusCancelRef.current ? "cancelled" : "failed",
                generationError: message,
              } as const;
              if (generatedJobId) updateSceneByJobId(generatedJobId, patch);
              else updateScene(index, patch);
              if (generatedJobId) bytePlusResumeRef.current.delete(generatedJobId);
              throw error;
            }
          }),
        );
        if (atuais[0]?.headline) setTitle(atuais[0].headline);
        const completed = results.filter((result) => result.status === "fulfilled" && result.value === "completed").length;
        const pending = results.filter((result) => result.status === "fulfilled" && result.value === "pending").length;
        const failed = results.filter((result) => result.status === "rejected").length;
        if (bytePlusCancelRef.current) toast.info(`Geração cancelada. ${completed} cena(s) concluída(s) foram preservadas.`);
        else if (failed > 0) toast.warning(`${completed} cena(s) concluída(s), ${failed} falharam. As concluídas foram preservadas; use Refazer mídia apenas nas que falharam.`);
        else if (pending > 0) toast.info(`${completed} cena(s) prontas e ${pending} ainda processando. Você pode sair e voltar: o projeto continuará acompanhando.`);
        else toast.success(kind === "video" ? `${completed} cenas Seedance prontas para o vídeo de ${duracao}s.` : `${completed} cenas realistas geradas com BytePlus.`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("hf.erroByteplus"));
      } finally {
        setGerandoBytePlus(null);
      }
    },
    [
      script,
      duracao,
      brand,
      cta,
      logoUrl,
      aspectRatio,
      modeloImagem,
      modeloVideo,
      scenes,
      elenco,
      omniRefImages,
      cinema,
      gastoDaGeracao.imagem,
      gastoDaGeracao.video,
      tetoUsd,
      autorizadoTeto,
      t,
      setScenes,
      updateScene,
      updateSceneByJobId,
    ],
  );

  const cancelarGeracaoBytePlus = useCallback(async () => {
    bytePlusCancelRef.current = true;
    const pending = scenes.filter((scene) => scene.generationJobId && ["queued", "processing"].includes(scene.generationStatus || ""));
    await Promise.allSettled(pending.map((scene) => cancelBytePlusMedia(scene.generationJobId!)));
    setScenes((current) => current.map((scene) =>
      scene.generationJobId && ["queued", "processing"].includes(scene.generationStatus || "")
        ? { ...scene, generationStatus: "cancelled", generationError: "Geração cancelada pelo usuário." }
        : scene,
    ));
    setGerandoBytePlus(null);
  }, [scenes, setScenes]);

  // Retoma jobs Seedance que estavam em andamento quando a pessoa saiu da
  // página. O ID está no snapshot do projeto, portanto atualizar/reabrir não
  // perde a geração nem cria uma segunda cobrança.
  useEffect(() => {
    scenes.forEach((scene) => {
      const id = scene.generationJobId;
      if (!id || !["queued", "processing"].includes(scene.generationStatus || "") || bytePlusResumeRef.current.has(id)) return;
      bytePlusResumeRef.current.add(id);
      void (async () => {
        try {
          for (let attempt = 0; attempt < 100; attempt += 1) {
            let generated: Awaited<ReturnType<typeof getBytePlusMediaStatus>>["job"];
            try {
              ({ job: generated } = await getBytePlusMediaStatus(id));
            } catch (error) {
              updateSceneByJobId(id, {
                generationError: error instanceof Error
                  ? `Falha temporária ao consultar: ${error.message}`
                  : "Falha temporária ao consultar. A geração continua no servidor.",
              });
              await new Promise((resolve) => setTimeout(resolve, POLL_MS));
              continue;
            }
            updateSceneByJobId(id, { generationStatus: generated.status, generationError: generated.error });
            if (generated.status === "completed" && generated.url) {
              updateSceneByJobId(id, {
                mediaUrl: generated.url,
                mediaType: generated.kind,
                mediaFit: "cover",
                credit: generated.kind === "image" ? "Seedream · BytePlus" : "Seedance · BytePlus",
                stored: true,
                generationStatus: "completed",
                generationError: undefined,
              });
              return;
            }
            if (["failed", "cancelled"].includes(generated.status)) return;
            await new Promise((resolve) => setTimeout(resolve, POLL_MS));
          }
        } catch (error) {
          updateSceneByJobId(id, { generationError: error instanceof Error ? error.message : "Não foi possível consultar a geração." });
        } finally {
          bytePlusResumeRef.current.delete(id);
        }
      })();
    });
  }, [scenes, updateSceneByJobId]);

  // Mantém o ID somente nesta aba. Fechar/reabrir a página não cria outro job
  // nem outra cobrança: a tela retoma o acompanhamento do trabalho existente.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(RECOVERY_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { jobId?: string };
      if (!saved.jobId) return;
      void getRenderStatus(saved.jobId)
        .then(({ job: recovered }) => {
          if (recovered && VIVOS.includes(recovered.status)) setJob(recovered);
          else sessionStorage.removeItem(RECOVERY_KEY);
        })
        .catch(() => sessionStorage.removeItem(RECOVERY_KEY));
    } catch {
      sessionStorage.removeItem(RECOVERY_KEY);
    }
  }, []);

  const aplicarHandoffVideoUse = useCallback((payload: VideoUseExportToHyperframesPayload) => {
    const clampedDur = Math.max(4, Math.min(60, Math.round(payload.durationSeconds || 15)));
    setDuracao(clampedDur);
    setScript(payload.cleanTranscript);
    setMotionDraft((prev) => ({
      ...prev,
      durationSeconds: clampedDur,
      prompt: `${payload.motionStyleCommand || "/kinetic-type"} ${payload.cleanTranscript}`.slice(0, 6000),
      assets: payload.mediaUrl
        ? [
            { url: payload.mediaUrl, kind: "video" as const, name: "Vídeo Editado Video-Use" },
            ...prev.assets.filter((a) => a.url !== payload.mediaUrl),
          ].slice(0, 12)
        : prev.assets,
    }));
    setPainelAtivo("motion");
  }, []);

  useEffect(() => {
    try {
      const rawHandoff = sessionStorage.getItem("pmia_video_use_handoff");
      if (!rawHandoff) return;
      sessionStorage.removeItem("pmia_video_use_handoff");
      const parsed = JSON.parse(rawHandoff) as VideoUseExportToHyperframesPayload;
      if (parsed && parsed.cleanTranscript) {
        aplicarHandoffVideoUse(parsed);
      }
    } catch {
      sessionStorage.removeItem("pmia_video_use_handoff");
    }
  }, [aplicarHandoffVideoUse]);

  useEffect(() => {
    if (!job) return;
    if (VIVOS.includes(job.status)) sessionStorage.setItem(RECOVERY_KEY, JSON.stringify({ jobId: job.jobId }));
    else sessionStorage.removeItem(RECOVERY_KEY);
  }, [job]);

  useEffect(() => {
    if (!job || job.status !== "completed" || !job.outputUrl) return;
    if (completedHandledRef.current === job.jobId) return;
    completedHandledRef.current = job.jobId;
    rememberMedia([{ url: job.outputUrl, kind: "video", title: title || "Vídeo HyperFrames", source: "hyperframes" }]);
    setMotionDraft((prev) => ({ ...prev, prompt: "" }));
    setScript("");
    setScriptTopic("");
  }, [job, title]);

  // Uma consulta por vez, com erro visível e pausa após falhas consecutivas.
  // setInterval assíncrono poderia empilhar consultas lentas e aplicar uma
  // resposta velha por cima de uma nova.
  const jobId = job?.jobId;
  useEffect(() => {
    if (!rodando || !jobId) return;
    const id = jobId;
    let active = true;
    let failures = 0;
    let timer: number | undefined;

    const poll = async () => {
      try {
        const { job: atual } = await getRenderStatus(id);
        if (!active) return;
        failures = 0;
        setPollError(null);
        setJob(atual);
      } catch {
        if (!active) return;
        failures += 1;
        setPollError(
          failures >= FALHAS_ATE_ESPACAR
            ? "A conexão está instável. Continuo tentando de vez em quando — o render segue no servidor."
            : `Não foi possível atualizar o andamento (${failures}/${FALHAS_ATE_ESPACAR}). O render continua no servidor.`,
        );
      }
      // ESPAÇAR, NUNCA DESISTIR.
      //
      // Antes a consulta PARAVA depois de cinco falhas seguidas. A intenção
      // era boa — não martelar um servidor com problema —, mas o efeito era
      // perder o vídeo: quem termina o render é o servidor, e quem põe o
      // arquivo na Biblioteca é justamente esta leitura. Desistir de perguntar
      // era desistir do resultado.
      //
      // Agora o intervalo cresce e para de crescer num teto: numa queda de
      // rede de dois minutos a tela volta sozinha, sem ninguém clicar, e sem
      // uma consulta a cada três segundos enquanto a rede está ruim.
      if (active) {
        const espera = failures === 0 ? POLL_MS : Math.min(POLL_MS * 2 ** failures, POLL_MAXIMO_MS);
        timer = window.setTimeout(poll, espera);
      }
    };

    void poll();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [rodando, jobId, pollAttempt]);

  const cancelarRenderizacao = useCallback(async () => {
    if (!job || !VIVOS.includes(job.status)) return;
    setEnviando(true);
    try {
      const { job: cancelado } = await cancelRender(job.jobId);
      setJob(cancelado);
      toast.info(t("hf.cancelada"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("hf.erroCancelarRender"));
    } finally {
      setEnviando(false);
    }
  }, [job, t]);

  const renderizar = useCallback(
    async (quality: RenderQuality) => {
      if (narrando || turboRunning || loadingProject || enviando) {
        toast.error("Aguarde a geração e o carregamento do projeto antes de exportar.");
        return;
      }
      if ((!sourceEditing || projectFiles[MOTION_COMPOSITION_FILE]) && narration.enabled && !narration.ready) {
        toast.error(narrationStatus);
        setAudioOpen(true);
        return;
      }
      const epoch = projectEpochRef.current;
      setEnviando(true);
      try {
        if (quality === "high") {
          const health = await getRenderServerHealth().catch(() => null);
          if (servidorAtualDeRenderPrecisaAtencao(health)) {
            toast.error(health?.available
              ? t("estudio.servidorDesatualizado")
              : t("estudio.servidorIndisponivel"));
            return;
          }
        }
        if (epoch !== projectEpochRef.current) return;
        setJob(null);
        // Salva composição e estado editável antes de renderizar.
        const project = await salvarProjeto(true);

        if (epoch !== projectEpochRef.current) return;
        const r = await requestRender(project.id, quality);
        if (epoch !== projectEpochRef.current) return;
        if (r.reaproveitado) {
          toast.info(t("hf.jaEmAndamento"));
        }
        setPollError(null);
        setJob({ jobId: r.jobId, status: r.status, progress: 0 });
      } catch (e) {
        if (e instanceof ModuloDesligado) setDesligado(e.comoLigar);
        else toast.error(e instanceof Error ? e.message : "Erro desconhecido");
      } finally {
        setEnviando(false);
      }
    },
    [salvarProjeto, t, narrando, turboRunning, loadingProject, enviando, sourceEditing, projectFiles, narration.enabled, narration.ready, narrationStatus],
  );

  if (desligado) {
    return (
      <div className="max-w-xl mx-auto p-6">
        <div className="glass rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-foreground">
            <PowerOff className="w-5 h-5" />
            <h1 className="font-semibold">{t("hf.desligado")}</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            O módulo nasce desligado de propósito: assim, um problema nele nunca vira um problema do resto do
            aplicativo.
          </p>
          <p className="text-sm text-foreground">{desligado}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row h-full bg-[#07090E] text-slate-100 rounded-xl overflow-hidden border border-slate-800/80 shadow-2xl">
      {/* Coluna de edição */}
      <div className="lg:w-[460px] xl:w-[490px] shrink-0 overflow-y-auto border-b lg:border-b-0 lg:border-r border-slate-800/90 bg-[#0A0E17]">
        <div className="p-4 sm:p-5 space-y-5">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
                <Film className="w-4 h-4" />
              </div>
              <div>
                <h1 className="font-bold text-slate-100 text-sm sm:text-base leading-tight">HyperFrames Studio Pro</h1>
                <p className="text-[11px] text-slate-400">Composição multi-cena, locução IA e render em nuvem</p>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums text-cyan-400">
              {aspectRatio} · {duracao}s
            </span>
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Select
              value={projectId || "new"}
              onValueChange={(value) => {
                if (value === "new") {
                  projectEpochRef.current++;
                  restoreNarration();
                  setTurboRunning(false); setTurboStepLabel("");
                  setProjectId(null);
                  setJob(null);
                  setMotionDesign(null);
                  setProjectFiles({});
                  setSourceEditing(false);
                  setSourceHtml("");
                  setMotionDraft({ prompt: "", provider: "openai", model: "", assets: [] });
                  setPreviousMotion(null); setPreviewError(null);
                  return;
                }
                void carregarProjeto(value);
              }}
            >
              <SelectTrigger disabled={loadingProject}><SelectValue placeholder={t("hf.meusProjetos")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="new">{t("hf.novoProjeto")}</SelectItem>
                {projects.map((project) => <SelectItem key={project.id} value={project.id}>{project.title}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button type="button" variant="outline" size="icon" title={t("hf.salvarProjeto")} disabled={loadingProject || enviando || sourceHtmlOverLimit} onClick={() => void salvarProjeto(false)}>
              {loadingProject ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            </Button>
          </div>

          {/* Seletor organizado de modo de criação */}
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-800 bg-[#070A12] p-1">
            <button
              type="button"
              onClick={() => setPainelAtivo("motion")}
              className={`rounded-lg px-2.5 py-2 text-xs font-semibold transition-all ${
                painelAtivo === "motion"
                  ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 shadow-sm"
                  : "text-slate-300 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              Motion Designer
            </button>
            <button
              type="button"
              onClick={() => setPainelAtivo("videouse")}
              className={`rounded-lg px-2.5 py-2 text-xs font-semibold transition-all ${
                painelAtivo === "videouse"
                  ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 shadow-sm"
                  : "text-cyan-300 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              ✂️ Video-Use IA
            </button>
            <button
              type="button"
              onClick={() => setPainelAtivo("roteiro")}
              className={`rounded-lg px-2.5 py-2 text-xs font-semibold transition-all ${
                painelAtivo === "roteiro"
                  ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 shadow-sm"
                  : "text-slate-300 hover:text-white hover:bg-slate-800/60"
              }`}
            >
              Roteiro & Cenas
            </button>
          </div>

          <div className={painelAtivo === "videouse" ? "space-y-4" : "hidden"}>
            <VideoUseStudioPanel onExportToHyperframes={aplicarHandoffVideoUse} />
          </div>

          <div className={painelAtivo === "motion" ? "space-y-4" : "hidden"}>
            <MotionCompositionPanel
              input={{ aspectRatio, durationSeconds: duracao, style: motionDesign, narrationUrl: narrationUrl || undefined, musicUrl: musicUrl || undefined }}
              current={currentMotion} draft={motionDraft} onDraftChange={setMotionDraft}
              onApply={applyGeneratedMotion} onUndo={undoGeneratedMotion} canUndo={previousMotion !== null}
              disabled={loadingProject || enviando || rodando || narrando} revision={motionRevision}
              onRenderVideo={() => void renderizar("high")}
              renderingVideo={enviando || rodando}
              audioControls={(!sourceEditing || Boolean(projectFiles[MOTION_COMPOSITION_FILE])) && <MotionAudioControls
                text={script} voice={voz} url={narrationUrl} musicUrl={musicUrl} seconds={narrationSeconds}
                duration={duracao} busy={narrando} disabled={loadingProject || enviando || rodando}
                enabled={narration.enabled} onEnabledChange={narration.setEnabled} status={narrationStatus}
                onTextChange={setScript} onVoiceChange={escolherVoz}
                onUrlChange={narration.setExternalUrl} onMusicChange={setMusicUrl}
                onGenerate={() => void gerarNarracao()}
                timedCaptionsCount={legendasCronometradas.length}
                captionStyle={motionCaptionStyle}
                onCaptionStyleChange={setMotionCaptionStyle}
                musicMood={climaMusica}
                onMusicMoodChange={setClimaMusica}
                onFindMusic={() => void buscarTrilha()}
                findingMusic={buscandoMusica}
                musicCredit={creditoMusica}
                ttsProvider={ttsProvider}
                onTtsProviderChange={setTtsProvider}
                geminiTtsModel={geminiTtsModel}
                onGeminiTtsModelChange={setGeminiTtsModel}
              />}
            />

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full text-xs"
              onClick={() => {
                if (sourceEditing) {
                  setSourceEditing(false); setPreviousMotion(null);
                  setProjectFiles((files) => { const next = { ...files }; delete next[MOTION_COMPOSITION_FILE]; return next; });
                  toast.info(t("hf.descartarHtml"));
                } else {
                  setSourceHtml(composicao);
                  setSourceEditing(true);
                }
              }}
            >
              {sourceEditing ? t("hf.editorVisual") : t("hf.editarHtml")}
            </Button>
          </div>

          <div className={painelAtivo === "roteiro" ? "space-y-4" : "hidden"}>
            {/* Barra Expressa: 5 Presets de 1 Toque + Criação Completa em 1 Clique */}
            <HyperframesTurboBar
              topic={scriptTopic}
              onTopicChange={setScriptTopic}
              turboRunning={turboRunning}
              turboStepLabel={turboStepLabel}
              onRunTurbo={() => void gerarVideoCompletoTurbo()}
              onApplyPreset={aplicarPresetRapido}
              activePresetId={activePresetId}
              disabled={loadingProject || enviando || rodando}
            />
          </div>

          {sourceEditing ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="hf-project-name">{t("hf.nomeProjeto")}</Label>
                <Input id="hf-project-name" value={title} onChange={(event) => setTitle(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>{t("series.formato")}</Label>
                <Select value={aspectRatio} onValueChange={(value) => setAspectRatio(value as AspectRatio)} disabled={currentMotion !== null}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(FORMATOS) as AspectRatio[]).map((key) => (
                      <SelectItem key={key} value={key}>{key} — {FORMATOS[key].width}×{FORMATOS[key].height}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{formato.rotulo}</p>
              </div>
              <details className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer text-sm">Editar código (avançado)</summary>
              <div className="space-y-1">
                <Label htmlFor="hf-html">{t("hf.codigoHtml")}</Label>
                <p className="text-xs text-muted-foreground">{t("hf.editorHtmlAjuda")}</p>
              </div>
              <Textarea
                id="hf-html"
                value={htmlForPreview}
                onChange={(event) => {
                  setSourceHtml(event.target.value);
                  setProjectFiles((files) => { const next = { ...files }; delete next[MOTION_COMPOSITION_FILE]; return next; });
                }}
                rows={24}
                spellCheck={false}
                aria-invalid={sourceHtmlOverLimit}
                className="min-h-[55vh] font-mono text-xs leading-relaxed"
              />
              <div className="flex justify-end text-xs text-muted-foreground">
                {t("hf.caracteresHtml", {
                  atual: sourceHtml.length.toLocaleString(),
                  limite: MAX_SOURCE_HTML_CHARS.toLocaleString(),
                })}
              </div>
              {sourceHtmlOverLimit && (
                <p role="alert" className="text-xs text-destructive">
                  {t("hf.limiteHtml", { limite: MAX_SOURCE_HTML_CHARS.toLocaleString() })}
                </p>
              )}
              </details>
            </div>
          ) : (
            <div className={painelAtivo === "roteiro" ? "space-y-4" : "hidden"}>
          <div className="grid grid-cols-[1fr_108px] gap-3">
            <div className="space-y-2">
              <Label>{t("series.formato")}</Label>
              <Select value={aspectRatio} onValueChange={(v) => setAspectRatio(v as AspectRatio)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(FORMATOS) as AspectRatio[]).map((k) => (
                    <SelectItem key={k} value={k}>{k} — {FORMATOS[k].width}×{FORMATOS[k].height}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{formato.rotulo}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="hf-dur">{t("hf.duracao")}</Label>
              <Input
                id="hf-dur"
                type="number"
                inputMode="numeric"
                min={2}
                max={60}
                value={duracaoTexto}
                onChange={(e) => {
                  const raw = e.target.value;
                  setDuracaoTexto(raw);
                  if (raw.trim() === "") return;
                  const parsed = Math.round(Number(raw));
                  if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 60) {
                    setDuracao(parsed);
                  }
                }}
                onBlur={() => {
                  const parsed = Math.round(Number(duracaoTexto));
                  const clamped =
                    duracaoTexto.trim() !== "" && Number.isFinite(parsed)
                      ? Math.min(60, Math.max(2, parsed))
                      : duracao;
                  setDuracao(clamped);
                  setDuracaoTexto(String(clamped));
                }}
              />
              <p className="text-xs text-muted-foreground">{t("hf.segundos")}</p>
            </div>
          </div>

          <MotionDesignerPanel value={motionDesign} onChange={setMotionDesign} />

          <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
            <div className="space-y-1">
              <Label htmlFor="hf-script">{t("hf.passo1")}</Label>
              <p className="text-xs text-muted-foreground">{t("hf.passo1Dica")}</p>
            </div>
            <div className="space-y-3 rounded-lg border border-border bg-background/60 p-3">
              <div className="space-y-1">
                <Label htmlFor="hf-script-topic" className="text-xs">{t("hf.temaPesquisa")}</Label>
                <Input
                  id="hf-script-topic"
                  value={scriptTopic}
                  onChange={(event) => setScriptTopic(event.target.value)}
                  placeholder={t("hf.temaExemplo")}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">{t("hf.provedorRoteiro")}</Label>
                  <Select value={scriptProvider} onValueChange={(value) => setScriptProvider(value as "gemini" | "openai" | "openrouter")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gemini">✨ Google Gemini (Principal)</SelectItem>
                      <SelectItem value="openai">🧠 OpenAI</SelectItem>
                      <SelectItem value="openrouter">🌐 OpenRouter</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col justify-end gap-1">
                  <Label htmlFor="hf-research" className="text-xs">{t("hf.pesquisaAtualizada")}</Label>
                  <label htmlFor="hf-research" className="flex h-10 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-xs text-foreground">
                    <input id="hf-research" type="checkbox" checked={researchScript} onChange={(event) => setResearchScript(event.target.checked)} />
                    {t("hf.pesquisarWeb")}
                  </label>
                </div>
              </div>
              <Button type="button" variant="outline" className="w-full gap-2" onClick={() => void gerarRoteiroPorTema()} disabled={generatingScript}>
                {generatingScript ? <Loader2 className="w-4 h-4 animate-spin" /> : <WandSparkles className="w-4 h-4" />}
                {generatingScript ? t("hf.pesquisandoEscrevendo") : t("hf.gerarRoteiroPara", { n: duracao })}
              </Button>
              <p className="text-[11px] text-muted-foreground">
                {t("hf.roteiroDimensionado")}
                {scriptSourceCount > 0 ? ` ${t("hf.pesquisaConcluida", { n: scriptSourceCount })}` : ""}
              </p>
            </div>
            <Textarea id="hf-script" value={script} onChange={(event) => setScript(event.target.value)} rows={7} placeholder={t("hf.roteiroPlaceholder")} />
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">{t("hf.tempoPorCena")}</Label>
                <Select value={String(duracaoPorCena)} onValueChange={(value) => setDuracaoPorCena(Number(value))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{[4, 5, 6, 10, 12, 15, 20].map((seconds) => <SelectItem key={seconds} value={String(seconds)}>{t("hf.nSegundos", { n: seconds })}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="rounded-md border border-border bg-background/60 px-3 py-2">
                <p className="text-xs font-medium text-foreground">{quantidadeCenasProprias === 1 ? t("hf.umaCena") : t("hf.nCenas", { n: quantidadeCenasProprias })}</p>
                <p className="text-[11px] text-muted-foreground">{t("hf.porCenaFinal", { s: segundosPorCenaPropria, d: duracao })}</p>
              </div>
            </div>
            <Button className="w-full gap-2" onClick={montarMinhasCenas} disabled={!!gerandoBytePlus || montandoCenas}>
              <Images className="w-4 h-4" />
              {quantidadeCenasProprias === 1 ? t("hf.criarUmaCena") : t("hf.criarNCenas", { n: quantidadeCenasProprias })}
            </Button>
            <p className="text-xs text-muted-foreground">{t("hf.exemploCenas")}</p>

            <div className="border-t border-primary/15 pt-3 space-y-2">
              <p className="text-xs font-medium text-muted-foreground">{t("hf.gerarNoApp")}</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label className="text-xs">{t("series.modeloImagem")}</Label><Select value={modeloImagem} onValueChange={setModeloImagem}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{BYTEPLUS_IMAGE_MODELS.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}</SelectContent></Select></div>
                <div className="space-y-1"><Label className="text-xs">{t("hf.modeloVideo")}</Label><Select value={modeloVideo} onValueChange={setModeloVideo}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{BYTEPLUS_VIDEO_MODELS.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}</SelectContent></Select></div>
              </div>

              {/* Imagens de Referência para o Vídeo (Gemini Omni Flash 1.1 / Image-to-Video) */}
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                      🖼️ Imagens de Referência para o Vídeo (Opcional · até 3 fotos)
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Envie fotos de produto, personagem ou cenário para o <strong className="text-foreground">Gemini Omni Flash 1.1</strong> animar ou usar como referência visual.
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-emerald-400 shrink-0">
                    {omniRefImages.length}/3
                  </span>
                </div>

                <input
                  ref={omniRefFileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    const files = Array.from(event.target.files || []);
                    if (!files.length) return;
                    const remaining = 3 - omniRefImages.length;
                    if (remaining <= 0) {
                      toast.info("Limite de 3 imagens de referência atingido.");
                      event.target.value = "";
                      return;
                    }
                    files.slice(0, remaining).forEach((file) => {
                      if (file.size > 8 * 1024 * 1024) {
                        toast.error(`A imagem "${file.name}" excede 8 MB.`);
                        return;
                      }
                      const reader = new FileReader();
                      reader.onload = () => {
                        const result = typeof reader.result === "string" ? reader.result : "";
                        if (result.startsWith("data:image/")) {
                          setOmniRefImages((prev) =>
                            prev.length < 3 && !prev.includes(result) ? [...prev, result] : prev,
                          );
                        }
                      };
                      reader.readAsDataURL(file);
                    });
                    event.target.value = "";
                  }}
                />

                {omniRefImages.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {omniRefImages.map((imgSrc, idx) => (
                      <div
                        key={idx}
                        className="relative w-16 h-16 rounded-lg overflow-hidden border border-emerald-500/40 bg-black/40 group"
                      >
                        <img src={imgSrc} alt={`Referência ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setOmniRefImages((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-0.5 right-0.5 rounded-full bg-black/80 text-white p-0.5 hover:bg-destructive transition"
                          title="Remover imagem de referência"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                        </button>
                        <span className="absolute bottom-0.5 left-1 rounded bg-black/75 px-1 text-[9px] font-bold text-emerald-300">
                          Ref {idx + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={omniRefImages.length >= 3}
                    onClick={() => omniRefFileInputRef.current?.click()}
                    className="h-8 text-xs gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Enviar Foto
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={omniRefImages.length >= 3}
                    onClick={() => setOmniRefLibraryOpen(true)}
                    className="h-8 text-xs gap-1.5"
                  >
                    <Images className="w-3.5 h-3.5" />
                    Da Biblioteca
                  </Button>
                  {omniRefImages.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setOmniRefImages([])}
                      className="h-8 text-xs text-muted-foreground hover:text-destructive"
                    >
                      Limpar ({omniRefImages.length})
                    </Button>
                  )}
                </div>

                <div className="flex gap-1.5">
                  <Input
                    value={omniRefUrlInput}
                    onChange={(e) => setOmniRefUrlInput(e.target.value)}
                    placeholder="Ou cole a URL da imagem (https://...)"
                    className="h-8 text-xs"
                    disabled={omniRefImages.length >= 3}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={omniRefImages.length >= 3 || !omniRefUrlInput.trim()}
                    onClick={() => {
                      const u = omniRefUrlInput.trim();
                      if (!u.startsWith("https://") && !u.startsWith("http://") && !u.startsWith("/media/")) {
                        toast.error("Informe uma URL válida começando com https://");
                        return;
                      }
                      setOmniRefImages((prev) => (prev.length < 3 && !prev.includes(u) ? [...prev, u] : prev));
                      setOmniRefUrlInput("");
                    }}
                    className="h-8 text-xs shrink-0"
                  >
                    Adicionar URL
                  </Button>
                </div>

                <MediaLibraryPicker
                  open={omniRefLibraryOpen}
                  onOpenChange={setOmniRefLibraryOpen}
                  accept={["image"]}
                  title="Escolher imagem de referência para o vídeo"
                  onPick={(url) => {
                    setOmniRefImages((prev) => (prev.length < 3 && !prev.includes(url) ? [...prev, url] : prev));
                    setOmniRefLibraryOpen(false);
                  }}
                />
              </div>
              {/* O número sai ANTES do clique: com BYO API, quantas cenas serão
                  geradas é preço, e não detalhe de interface. */}
              {scenes.length > 0 && (
                <div className="text-xs text-[var(--text-muted)] space-y-0.5">
                  <p>
                    {storyboard.aGerar > 0
                      ? t("storyboard.resumo", { aGerar: storyboard.aGerar, total: storyboard.total })
                      : t("storyboard.nadaAGerar")}
                  </p>
                  {storyboard.aGerar > 0 && (
                    <>
                      {/* Imagem e vídeo custam ordens de grandeza diferentes —
                          mostrar um número só, sem dizer de qual botão ele é,
                          seria informação inútil na hora de escolher. */}
                      <p>
                        {t("cenas.imagem")}:{" "}
                        {t(ehApenasPiso(gastoDaGeracao.imagem) ? "gasto.piso" : "gasto.previsao", {
                          valor: preco(gastoDaGeracao.imagem.totalUsd, "USD"),
                        })}
                      </p>
                      <p>
                        {t("cenas.video")}:{" "}
                        {t(ehApenasPiso(gastoDaGeracao.video) ? "gasto.piso" : "gasto.previsao", {
                          valor: preco(gastoDaGeracao.video.totalUsd, "USD"),
                        })}
                      </p>
                      {gastoDaGeracao.imagem.conferidoEm && (
                        <p className="italic">
                          {t("gasto.conferido", { quando: gastoDaGeracao.imagem.conferidoEm })}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
              {algumPassaDoTeto && tetoUsd && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2 text-xs text-amber-200">
                  <p className="flex items-start gap-1.5 font-medium text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Uma ou mais opções abaixo ultrapassam o seu teto configurado ({formatarUsd(tetoUsd)}).
                    </span>
                  </p>
                  <label className="flex items-center gap-2 cursor-pointer text-foreground">
                    <Checkbox
                      checked={autorizadoTeto}
                      onCheckedChange={(v) => setAutorizadoTeto(Boolean(v))}
                    />
                    <span>Confirmo gerar mesmo acima do teto configurado</span>
                  </label>
                </div>
              )}
              <div className="grid gap-2">
                <Button
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => void montarCenasBytePlus("image")}
                  disabled={!!gerandoBytePlus || montandoCenas || (passaDoTeto(gastoDaGeracao.imagem, tetoUsd) && !autorizadoTeto)}
                >
                  {gerandoBytePlus === "image" ? <Loader2 className="w-4 h-4 animate-spin" /> : <WandSparkles className="w-4 h-4" />}
                  {gerandoBytePlus === "image" ? t("hf.gerandoImagens") : t("hf.criarImagens")}
                </Button>
                <Button
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => void montarCenasBytePlus("video")}
                  disabled={!!gerandoBytePlus || montandoCenas || (passaDoTeto(gastoDaGeracao.video, tetoUsd) && !autorizadoTeto)}
                >
                  {gerandoBytePlus === "video" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                  {gerandoBytePlus === "video" ? t("hf.gerandoVideos") : t("hf.criarVideos")}
                </Button>
                {/* O caminho curto: até 12s o Seedance entrega o vídeo INTEIRO
                    numa geração só. Sem cenas para aprovar, sem render final
                    para esperar, e sem as emendas entre clipes. Acima disso o
                    botão avisa e manda para a montagem por cenas, em vez de
                    cortar a duração calado. */}
                <Button
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => void gerarVideoUnico()}
                  disabled={gerandoVideoUnico || !!gerandoBytePlus || montandoCenas || (passaDoTeto(gastoDaGeracao.videoUnico, tetoUsd) && !autorizadoTeto)}
                  title={t("hf.videoUnicoDica", { n: maximoDeSegundosPorModelo(modeloVideo) })}
                >
                  {gerandoVideoUnico ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
                  {gerandoVideoUnico
                    ? t("hf.gerandoVideoUnico")
                    : t("hf.videoUnico", { n: maximoDeSegundosPorModelo(modeloVideo) })}
                </Button>
                {videoUnicoUrl && (
                  <div className="rounded-lg border border-border p-2 space-y-2">
                    <video src={videoUnicoUrl} controls playsInline className="w-full rounded-md" />
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-muted-foreground">
                        {t("hf.guardadoBiblioteca")}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-1.5 text-xs"
                        onClick={() => {
                          const a = document.createElement("a");
                          a.href = videoUnicoUrl;
                          a.download = `video-seedance-${Date.now()}.mp4`;
                          a.target = "_blank";
                          a.rel = "noopener noreferrer";
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          setVideoUnicoUrl(null);
                        }}
                      >
                        <Download className="w-3.5 h-3.5" />
                        {t("hf.baixar")}
                      </Button>
                    </div>
                  </div>
                )}
                {gerandoBytePlus && (
                  <Button type="button" variant="destructive" className="w-full gap-2" onClick={() => void cancelarGeracaoBytePlus()}>
                    <XCircle className="w-4 h-4" /> {t("hf.cancelarByteplus")}
                  </Button>
                )}
                <Button variant="ghost" className="w-full gap-2 text-muted-foreground" onClick={() => void montarCenasDoRoteiro()} disabled={montandoCenas || !!gerandoBytePlus}>
                  {montandoCenas ? <Loader2 className="w-4 h-4 animate-spin" /> : <Images className="w-4 h-4" />}
                  {t("hf.fotosGratuitas")}
                </Button>
              </div>
            </div>
          </div>
          {scenes.length >= 1 && (
            <div className="space-y-3 rounded-xl border border-border p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label>{t("hf.cenasDoRoteiro", { n: scenes.length })}</Label>
                  <p className="text-xs text-muted-foreground">{t("hf.editeAntes")}</p>
                </div>
                <div className="flex flex-wrap justify-end gap-1">
                  {scenes.some((scene) => !cenaAprovada(scene)) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setScenes((current) => current.map((scene) => ({ ...scene, aprovada: true })))
                      }
                    >
                      {t("storyboard.aprovarTodas")}
                    </Button>
                  )}
                  {/* Desfazer e refazer.
                      Ficam ao lado de "Limpar" de propósito: é o botão que
                      mais assusta desta barra, e ter a saída à vista muda o
                      quanto a pessoa se arrisca a experimentar. */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="gap-1"
                    disabled={!historicoDeCenas.podeDesfazer}
                    onClick={historicoDeCenas.desfazer}
                    title={t("hf.desfazerAtalho")}
                  >
                    <Undo2 className="w-3.5 h-3.5" /> {t("hf.desfazer")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="gap-1"
                    disabled={!historicoDeCenas.podeRefazer}
                    onClick={historicoDeCenas.refazer}
                    title={t("hf.refazerAtalho")}
                  >
                    <Redo2 className="w-3.5 h-3.5" /> {t("hf.refazer")}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setScenes([])} className="gap-1">
                    <Trash2 className="w-3.5 h-3.5" /> Limpar
                  </Button>
                </div>
              </div>

              {scenes.map((scene, index) => (
                <div key={index} className="space-y-3 rounded-lg bg-muted/35 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold text-foreground">Cena {index + 1} · ~{segundosPorCenaPropria}s</span>
                      <p className="text-xs text-muted-foreground">
                        {index === 0 ? "Gancho" : index === scenes.length - 1 ? "Fechamento" : "Conteúdo"}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={index === 0}
                        aria-label="Mover cena para cima"
                        onClick={() => setScenes((current) => moverCena(current, index, -1))}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={index === scenes.length - 1}
                        aria-label="Mover cena para baixo"
                        onClick={() => setScenes((current) => moverCena(current, index, 1))}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        disabled={scenes.length >= 10}
                        aria-label="Duplicar cena"
                        onClick={() => setScenes((current) => duplicarCena(current, index, 10))}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-destructive"
                        aria-label="Excluir cena"
                        onClick={() => setScenes((current) => removerCena(current, index))}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  <Input
                    value={scene.headline || ""}
                    onChange={(event) => updateScene(index, { headline: event.target.value })}
                    placeholder="Manchete da cena"
                  />
                  {elenco.elementos.length > 0 && <div className="flex flex-wrap gap-2">
                    {elenco.elementos.map((element) => <label key={element.id} className="text-xs flex items-center gap-1">
                      <input type="checkbox" checked={!scene.continuityIds || scene.continuityIds.includes(element.id)}
                        onChange={(event) => {
                          const selected = scene.continuityIds || elenco.elementos.map((e) => e.id);
                          updateScene(index, { continuityIds: event.target.checked ? [...selected, element.id] : selected.filter((id) => id !== element.id) });
                        }} />{element.nome || element.tipo}
                    </label>)}
                  </div>}
                  <Textarea
                    value={scene.body || ""}
                    onChange={(event) => updateScene(index, { body: event.target.value })}
                    rows={3}
                    placeholder="Texto complementar"
                  />
                  {/* APROVAR OU RECUSAR ESTA CENA. Recusada, ela continua na
                      tela (a pessoa pode mudar de ideia) e some da geração —
                      que é onde o dinheiro sai. */}
                  <button
                    type="button"
                    aria-pressed={cenaAprovada(scene)}
                    onClick={() => updateScene(index, { aprovada: !cenaAprovada(scene) })}
                    className="flex items-center gap-1.5 text-xs font-medium transition"
                    style={{ color: cenaAprovada(scene) ? "var(--accent-success)" : "var(--text-muted)" }}
                  >
                    {cenaAprovada(scene) ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                    {t(
                      !cenaAprovada(scene)
                        ? "storyboard.recusada"
                        : scene.mediaUrl
                          ? "storyboard.reaproveitada"
                          : "storyboard.aprovada",
                    )}
                  </button>

                  {scene.generationStatus && scene.generationStatus !== "completed" && (
                    <div
                      className={`rounded-md border px-3 py-2 text-xs ${
                        scene.generationStatus === "failed" || scene.generationStatus === "cancelled"
                          ? "border-destructive/40 bg-destructive/10 text-destructive"
                          : "border-primary/30 bg-primary/5 text-foreground"
                      }`}
                    >
                      <div className="flex items-center gap-2 font-medium">
                        {["queued", "processing"].includes(scene.generationStatus) && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {scene.generationStatus === "queued"
                          ? t("hf.naFila")
                          : scene.generationStatus === "processing"
                            ? t("hf.processandoCena")
                            : scene.generationStatus === "cancelled"
                              ? t("estudio.cancelada")
                              : t("hf.cenaFalhou")}
                      </div>
                      {scene.generationError && <p className="mt-1 break-words opacity-90">{scene.generationError}</p>}
                    </div>
                  )}

                  {scene.mediaUrl && (
                    <>
                      <div className="overflow-hidden rounded-md bg-black/20 aspect-video">
                        {scene.mediaType === "video" ? (
                          <video src={scene.mediaUrl} className="h-full w-full object-cover" muted autoPlay loop playsInline />
                        ) : (
                          <img src={scene.mediaUrl} alt="" className="h-full w-full object-cover" />
                        )}
                      </div>
                      {scene.mediaType === "image" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full gap-1.5"
                          onClick={() => void baixarImagemCena(scene, index)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          {t("hf.baixarImagem")}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full gap-1.5"
                        onClick={() =>
                          updateScene(index, {
                            mediaUrl: "",
                            credit: undefined,
                            sourcePage: undefined,
                            stored: undefined,
                            generationJobId: undefined,
                            generationStatus: undefined,
                            generationError: undefined,
                          })
                        }
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {t("storyboard.refazerMidia")}
                      </Button>
                    </>
                  )}
                  <div className="flex gap-2">
                    <Input
                      value={scene.query}
                      onChange={(event) => updateScene(index, { query: event.target.value })}
                      placeholder={t("hf.buscaFoto")}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      title={t("hf.outraFoto")}
                      onClick={() =>
                        void buscarFotoCena(index, scene.query).catch((error) =>
                          toast.error(error instanceof Error ? error.message : t("hf.erroBuscaFoto")),
                        )
                      }
                    >
                      <RefreshCw className="w-4 h-4" />
                    </Button>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      value={scene.mediaUrl || ""}
                      onChange={(event) => updateScene(index, { mediaUrl: event.target.value })}
                      placeholder={t("hf.urlDaCena")}
                    />
                    <Button type="button" variant="outline" onClick={() => setBibliotecaCenaIndex(index)} className="shrink-0 gap-1.5">
                      <Images className="w-4 h-4" /> Biblioteca
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Select
                      value={scene.layout || "media-fullscreen"}
                      onValueChange={(value) => updateScene(index, { layout: value as SceneLayout })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {SCENE_LAYOUTS.map((item) => <SelectItem key={item.id} value={item.id}>{item.nome}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Select
                      value={scene.motion || "zoomIn"}
                      onValueChange={(value) => updateScene(index, { motion: value as MotionEffect })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MOVIMENTOS_DE_CAMERA.map((item) => <SelectItem key={item.id} value={item.id}>{t(item.nome as ChaveDeTexto)}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  {scene.credit && (
                    <p className="text-[11px] text-muted-foreground">
                      {scene.sourcePage ? <a href={scene.sourcePage} target="_blank" rel="noreferrer" className="underline">{scene.credit}</a> : scene.credit}
                      {scene.stored ? " · cópia no R2" : ""}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          <MediaLibraryPicker
            open={bibliotecaCenaIndex !== null}
            onOpenChange={(open) => { if (!open) setBibliotecaCenaIndex(null); }}
            accept={["image", "video"]}
            title={bibliotecaCenaIndex === null ? t("hf.escolherBiblioteca") : t("hf.midiaDaCena", { n: bibliotecaCenaIndex + 1 })}
            onPick={(url, kind) => {
              if (bibliotecaCenaIndex === null) return;
              updateScene(bibliotecaCenaIndex, { mediaUrl: url, mediaType: kind as MediaType, mediaFit: "cover", stored: true });
            }}
          />

          <div className="rounded-xl border border-border bg-background">
            <button type="button" onClick={() => setAdvancedOpen((open) => !open)} className="flex w-full items-center justify-between gap-3 p-4 text-left" aria-expanded={advancedOpen}>
              <div>
                <p className="text-sm font-semibold text-foreground">{t("hf.avancados")}</p>
                <p className="text-xs text-muted-foreground">{t("hf.avancadosDescricao")}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[t("movimento.titulo"), t("continuidade.titulo"), t("cinema.titulo")].map((item) => (
                    <span
                      key={item}
                      className="rounded-full border border-primary/20 bg-primary/5 px-2 py-0.5 text-[10px] font-medium text-primary"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
              <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${advancedOpen ? "rotate-180" : ""}`} />
            </button>
            {advancedOpen && (
              <div className="space-y-4 border-t border-border p-4">
                <div className="space-y-2">
                  <Label>Template</Label>
                  <Select value={templateId} onValueChange={setTemplateId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {TEMPLATES.map((t) => <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">{TEMPLATES.find((t) => t.id === templateId)?.descricao}</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>{t("hf.layoutPrincipal")}</Label>
                    <Select value={layout} onValueChange={(v) => setLayout(v as SceneLayout)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{SCENE_LAYOUTS.map((item) => <SelectItem key={item.id} value={item.id}>{item.nome}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>{t("hf.transicao")}</Label>
                    <Select value={transition} onValueChange={(v) => setTransition(v as TransitionKind)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{TRANSITIONS.map((item) => <SelectItem key={item.id} value={item.id}>{item.nome}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>
          <div className="space-y-2">
            <Label>{t("movimento.titulo")}</Label>
            <Select value={motion} onValueChange={(v) => setMotion(v as MotionEffect)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {MOVIMENTOS_DE_CAMERA.map((item) => <SelectItem key={item.id} value={item.id}>{t(item.nome as ChaveDeTexto)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {/* CONTINUIDADE. Fica antes da direção de cena porque responde uma
              pergunta anterior: quem está na cena. A direção responde como ela
              é filmada. */}
          <PainelDeContinuidade elenco={elenco} aoMudar={setElenco} />

          {/* DIREÇÃO DE CENA. Só afeta imagem e vídeo gerados por modelo — a
              foto de banco de imagens vem pronta, e nenhuma palavra de prompt
              muda uma foto que já existe. Fica aqui, junto do movimento, porque
              as duas perguntas são "como esta cena é filmada". */}
          <div className="space-y-2">
            <Label>{t("cinema.titulo")}</Label>
            <p className="text-xs text-[var(--text-muted)]">{t("cinema.ajuda")}</p>
            <div className="grid grid-cols-2 gap-2">
              {GRUPOS_DE_CINEMA.map((grupo) => (
                <Select
                  key={grupo.grupo}
                  value={cinema[grupo.grupo] || "__nenhum__"}
                  onValueChange={(v) =>
                    setCinema((atual) => {
                      const proximo = { ...atual };
                      if (v === "__nenhum__") delete proximo[grupo.grupo];
                      else proximo[grupo.grupo] = v;
                      return proximo;
                    })
                  }
                >
                  <SelectTrigger aria-label={t(grupo.titulo as ChaveDeTexto)}>
                    <SelectValue placeholder={t(grupo.titulo as ChaveDeTexto)} />
                  </SelectTrigger>
                  <SelectContent>
                    {/* Sair da escolha tem de ser possível: quem experimentou
                        uma lente e não gostou precisa voltar ao padrão do
                        modelo, e não ficar preso na primeira tentativa. */}
                    <SelectItem value="__nenhum__">{t("cinema.nenhum")}</SelectItem>
                    {grupo.opcoes.map((opcao) => (
                      <SelectItem key={opcao.id} value={opcao.id}>
                        {t(opcao.nome as ChaveDeTexto)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-titulo">{t("hf.titulo")}</Label>
            <Textarea id="hf-titulo" value={title} onChange={(e) => setTitle(e.target.value)} rows={3} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-sub">{t("hf.subtitulo")}</Label>
            <Textarea id="hf-sub" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} rows={2} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-marca">{t("hf.marca")}</Label>
            <Input id="hf-marca" value={brand} onChange={(e) => setBrand(e.target.value)} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-cta">{t("hf.cta")}</Label>
            <Input id="hf-cta" value={cta} onChange={(e) => setCta(e.target.value)} placeholder={t("hf.linkNaBio")} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>{t("hf.tipoMidia")}</Label>
              <Select value={mediaType} onValueChange={(v) => setMediaType(v as MediaType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="image">{t("hf.imagem")}</SelectItem>
                  <SelectItem value="video">{t("hf.video")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("hf.ajuste")}</Label>
              <Select value={mediaFit} onValueChange={(v) => setMediaFit(v as MediaFit)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cover">{t("hf.cover")}</SelectItem>
                  <SelectItem value="contain">{t("hf.contain")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-img">{t("hf.midiaPrincipal")}</Label>
            <Input
              id="hf-img"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://..."
            />
            <p className="text-xs text-muted-foreground">
              {t("hf.soPublicos")}
            </p>
            {assetWarning && (
              <p className="text-xs text-amber-500 flex items-start gap-1">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                {assetWarning}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-logo">{t("hf.logo")}</Label>
            <Input id="hf-logo" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} placeholder="https://.../logo.png" />
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-captions">{t("hf.legenda")}</Label>
            <Textarea id="hf-captions" value={captions} onChange={(e) => setCaptions(e.target.value)} rows={2} placeholder={t("hf.legendaExemplo")} />
          </div>

              </div>
            )}
          </div>
          <div className="rounded-xl border border-border bg-background">
            <button type="button" onClick={() => setAudioOpen((open) => !open)} className="flex w-full items-center justify-between gap-3 p-4 text-left" aria-expanded={audioOpen}>
              <div>
                <p className="text-sm font-semibold text-foreground">{t("hf.passo3")} <span className="font-normal text-muted-foreground">(opcional)</span></p>
                <p className="text-xs text-muted-foreground">{t("hf.audioDescricao")}</p>
              </div>
              <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${audioOpen ? "rotate-180" : ""}`} />
            </button>
            {audioOpen && (
              <div className="border-t border-border px-4 pb-4">
          <div className="space-y-3 pt-3">
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={narration.enabled} disabled={enviando || rodando} onChange={(e) => narration.setEnabled(e.target.checked)} />
                Incluir narração e legendas
              </label>
              <p role="status" className="text-xs">{narrationStatus}</p>
              <p className="text-xs text-muted-foreground">Prioridade principal: Google Gemini 3.8 TTS (vozes Kore, Charon, Zephyr, Puck, Fenrir), com OpenAI TTS disponível como opção.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <div className="space-y-1">
                  <Label className="text-xs">Motor de Voz (TTS)</Label>
                  <Select value={ttsProvider} onValueChange={(v) => setTtsProvider(v as "gemini" | "openai")}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PROVEDORES_NARRACAO.map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {ttsProvider === "gemini" && (
                  <div className="space-y-1">
                    <Label className="text-xs">Modelo Gemini 3.8 TTS</Label>
                    <Select value={geminiTtsModel} onValueChange={(v) => setGeminiTtsModel(v as GeminiTtsModel)}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MODELOS_GEMINI_TTS.map((m) => (
                          <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <Label htmlFor="hf-narration">{t("hf.narracao")}</Label>
              <Input id="hf-narration" value={narrationUrl} onChange={(e) => narration.setExternalUrl(e.target.value)} placeholder="https://.../narracao.wav" />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {VOZES_NARRACAO.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => escolherVoz(v.id)}
                    disabled={narrando || enviando || rodando || !narration.enabled}
                    className={`px-2.5 py-1 rounded-md text-xs border transition-colors ${
                      voz === v.id
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => void gerarNarracao()} disabled={narrando || enviando || rodando || !narration.enabled}>
                {narrando ? t("hf.gerandoNarracao") : t("hf.gerarNarracao")}
              </Button>
              {legendasCronometradas.length > 0 && (
                <p className="text-xs text-green-500">
                  {t("hf.legendasSincronizadas", { n: legendasCronometradas.length })}
                </p>
              )}
              {/* A fala foi encaixada na duração da época; se a pessoa trocou o
                  tempo depois, a sobra seria cortada ou ficaria muda. */}
              {narrationSeconds > 0 && (narrationSeconds > duracao + 0.05 || narrationSeconds < duracao * 0.6) && (
                <p className="text-xs text-amber-500">
                  {t("hf.narracaoForaDoTempo", { n: narrationSeconds.toFixed(1), d: duracao })}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="hf-music">{t("hf.musica")}</Label>
              <Input id="hf-music" value={musicUrl} onChange={(e) => setMusicUrl(e.target.value)} placeholder="https://.../trilha.mp3" />
              {/* Clima em vez de gênero: ninguém escrevendo uma legenda pensa
                  "lo-fi instrumental", pensa "algo calmo". */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {CLIMAS_MUSICA.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setClimaMusica(c.id)}
                    className={`px-2.5 py-1 rounded-md text-xs border transition-colors ${
                      climaMusica === c.id
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={buscarTrilha} disabled={buscandoMusica}>
                {buscandoMusica ? t("hf.procurandoTrilha") : t("hf.buscarTrilha")}
              </Button>
              {creditoMusica && <p className="text-xs text-muted-foreground">{creditoMusica}</p>}
            </div>
            <p className={`text-xs ${narrationUrl || musicUrl ? "text-green-500" : "text-amber-500"}`}>
              {narrationUrl || musicUrl
                ? t("hf.audioMixado")
                : t("hf.semAudio")}
            </p>
          </div>              </div>
            )}
          </div>

          </div>
          )}

          {/* Rascunho e final são trabalhos diferentes de propósito: durante a
              edição, pagar por qualidade de entrega é desperdício. */}
          <div className="sticky bottom-0 -mx-1 space-y-2 border-t border-border bg-background/95 px-1 pt-4 pb-1 backdrop-blur">
            {/* O AVISO USA A DURAÇÃO FINAL, não a do seletor: é ela que o
                template vai renderizar depois de crescer para caber a fala.
                Avisar sobre o número do seletor seria avisar sobre um vídeo
                que não existe. */}
            {!sourceEditing && custoDoRender.vaiAvisar && (
              <div
                className={`rounded-md border p-2 text-xs ${
                  custoDoRender.passaDoPrazo
                    ? "border-red-500/40 bg-red-500/10 text-red-500"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-500"
                }`}
              >
                {custoDoRender.passaDoPrazo ? (
                  <>
                    {t("hf.passaDoPrazo", { duracao: emMinutos(custoDoRender.duracaoS), estimativa: emMinutos(custoDoRender.estimativaS), limite: emMinutos(PRAZO_DO_RENDER_S), cabe: emMinutos(custoDoRender.duracaoQueCabeS) })}
                  </>
                ) : (
                  <>
                    {t("hf.tempoDoRender", { duracao: emMinutos(custoDoRender.duracaoS), estimativa: emMinutos(custoDoRender.estimativaS) })}
                  </>
                )}
              </div>
            )}
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-foreground">{t("hf.passo4")}</p>
              {!sourceEditing && !scenes.length && !imageUrl.trim() && <span className="text-xs text-muted-foreground">{t("hf.crieCenas")}</span>}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="outline" disabled={enviando || rodando || narrando || turboRunning || loadingProject || !podeRenderizar} onClick={() => void renderizar("draft")}>
                {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 mr-1" />}
                {t("hf.rascunho")}
              </Button>
              <Button disabled={enviando || rodando || narrando || turboRunning || loadingProject || !podeRenderizar} onClick={() => void renderizar("high")}>
                {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4 mr-1" />}
                {t("hf.renderFinal")}
              </Button>
            </div>
            {rodando && (
              <Button type="button" variant="outline" className="w-full gap-2 border-destructive/40 text-destructive hover:bg-destructive/10" onClick={() => void cancelarRenderizacao()} disabled={enviando}>
                <XCircle className="w-4 h-4" />
                {t("series.cancelarRender")}
              </Button>
            )}
          </div>

          {pollError && job && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-foreground space-y-2">
              <p>{pollError}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => { setPollError(null); setPollAttempt((current) => current + 1); }}>{t("hf.tentarDeNovo")}</Button>
            </div>
          )}
          <AvisoServidorDeRender />
          {job && <EstadoDoRender job={job} titulo={title} onDismiss={() => setJob(null)} />}
        </div>
      </div>

      {/* Coluna do preview & Storyboard Timeline */}
      <div className="flex-1 min-w-0 bg-[#07090E] p-4 sm:p-6 overflow-auto space-y-5">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3.5">
          <div>
            <p className="text-sm font-semibold text-slate-100">{t("hf.previaAoVivo")}</p>
            <p className="text-xs text-slate-400">{t("hf.previaDescricao")}</p>
          </div>
          <div className="flex items-center gap-2">
            {(["9:16", "16:9", "1:1", "4:5"] as AspectRatio[]).map((ratioKey) => (
              <button
                key={ratioKey}
                type="button"
                onClick={() => setAspectRatio(ratioKey)}
                disabled={sourceEditing && currentMotion !== null}
                className={`px-2.5 py-1 rounded-md text-xs font-mono tabular-nums font-medium transition-colors whitespace-nowrap shrink-0 ${
                  aspectRatio === ratioKey
                    ? "bg-cyan-500 text-slate-950 font-semibold"
                    : "bg-[#0F1523] text-slate-400 hover:text-slate-200 border border-slate-800"
                }`}
              >
                {ratioKey}
              </button>
            ))}
            <span className="text-xs font-mono tabular-nums text-slate-400 pl-1">
              {sourceEditing ? (previewDuration || duracaoDoHtml(sourceHtml) || duracao) : duracao}s
            </span>
          </div>
        </div>
        {htmlForPreview.trim() || script.trim() || imageUrl.trim() || scenes.length ? (
          <>
          <div className="mx-auto flex max-w-2xl items-center gap-2.5 rounded-xl border border-slate-800/90 bg-[#0B101B] px-3 py-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={previewPlaying ? t("hf.pausarPrevia") : t("hf.reproduzirPrevia")}
              title={previewPlaying ? t("hf.pausarPrevia") : t("hf.reproduzirPrevia")}
              disabled={!previewDuration}
              onClick={() => {
                const nextPlaying = !previewPlaying;
                setPreviewPlaying(nextPlaying);
                enviarComandoParaPrevia(nextPlaying ? "hyperframes:play" : "hyperframes:pause");
              }}
              className="h-8 w-8 shrink-0 border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20"
            >
              {previewPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </Button>
            <button
              type="button"
              disabled={!previewDuration}
              onClick={() => {
                setPreviewTime(0);
                setPreviewPlaying(false);
                enviarComandoParaPrevia("hyperframes:seek", 0);
              }}
              className="px-2 py-1 rounded border border-slate-800 bg-[#0F1523] text-[11px] font-mono tabular-nums text-slate-300 hover:text-white disabled:opacity-40 shrink-0"
              title="Voltar ao início (0.0s)"
            >
              0.0s
            </button>
            <input
              type="range"
              min={0}
              max={previewDuration || 1}
              step={0.05}
              value={Math.min(previewTime, previewDuration || 0)}
              aria-label={t("hf.previa")}
              disabled={!previewDuration}
              className="min-w-0 flex-1 accent-cyan-400"
              onChange={(event) => {
                const seconds = Number(event.target.value);
                setPreviewTime(seconds);
                setPreviewPlaying(false);
                enviarComandoParaPrevia("hyperframes:seek", seconds);
              }}
            />
            <span className="w-24 shrink-0 text-right text-xs font-mono tabular-nums text-cyan-400">
              {formatPreviewTime(previewTime)} / {formatPreviewTime(previewDuration)}
            </span>
          </div>
          {previewAudioError && <p role="status" className="text-xs text-amber-400">{previewAudioError}</p>}
          <div
            ref={previewStageRef}
            className="relative mx-auto bg-black rounded-xl overflow-hidden shadow-2xl border border-slate-800/90"
            style={{
              width: aspectRatio === "16:9" ? "min(100%, 560px)" : "min(100%, 360px)",
              aspectRatio: `${formato.width} / ${formato.height}`,
            }}
          >
            <iframe
              ref={iframeRef}
              title={t("hf.previa")}
              srcDoc={buildHyperframesPreview(previewMarkup)}
              sandbox="allow-scripts"
              allow="autoplay"
              onLoad={() => {
                const el = previewStageRef.current;
                const measured = el?.getBoundingClientRect?.().width || el?.clientWidth;
                if (measured && measured > 40) setPreviewStageWidth(measured);
                setPreviewDuration(0);
                setPreviewTime(0);
                setPreviewPlaying(true);
                iframeRef.current?.contentWindow?.postMessage({ type: "hyperframes:connect" }, "*");
              }}
              className="absolute top-0 left-0 border-0 origin-top-left"
              style={{
                width: formato.width,
                height: formato.height,
                transform: `scale(${previewStageWidth / formato.width})`,
              }}
            />
          </div>
          {!previewDuration && (
            <p className="mx-auto max-w-2xl text-center text-xs text-slate-400">{t("hf.timelineIndisponivel")}</p>
          )}
          {previewError && <p role="alert" className="mx-auto max-w-2xl text-center text-xs text-destructive">{previewError}</p>}

          {/* Storyboard & Audio Multi-Track Timeline */}
          <HyperframesStoryboardTimeline
            scenes={scenes}
            totalDurationSeconds={sourceEditing ? (previewDuration || duracaoDoHtml(sourceHtml) || duracao) : duracao}
            currentTimeSeconds={previewTime}
            narrationUrl={narrationUrl}
            narrationSeconds={narrationSeconds}
            timedCaptionsCount={legendasCronometradas.length}
            musicUrl={musicUrl}
            musicCredit={creditoMusica}
            onSeekToSecond={(sec) => {
              setPreviewTime(sec);
              setPreviewPlaying(false);
              enviarComandoParaPrevia("hyperframes:seek", sec);
            }}
            onToggleApproveScene={(idx) => {
              updateScene(idx, { aprovada: !cenaAprovada(scenes[idx]) });
            }}
            onOpenAudioSection={() => setAudioOpen(true)}
          />
          </>
        ) : (
          <div className="mx-auto flex min-h-[440px] max-w-md flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-[#0B101B] p-8 text-center shadow-sm">
            <div className="mb-4 rounded-2xl bg-cyan-500/10 p-4 text-cyan-400"><Film className="h-7 w-7" /></div>
            <h2 className="text-lg font-semibold text-slate-100">{t("hf.comecaAqui")}</h2>
            <p className="mt-2 max-w-xs text-sm text-slate-400">{t("hf.comecaAquiDescricao")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function EstadoDoRender({ job, titulo, onDismiss }: { job: RenderJob; titulo: string; onDismiss?: () => void }) {
  const { t } = useIdioma();
  const navigate = useNavigate();

  if (job.status === "completed") {
    const handleDownloadAndClear = async () => {
      const targetUrl = job.downloadUrl || job.outputUrl;
      if (!targetUrl) return;
      const filename = job.downloadName || `${titulo || "video-hyperframes"}.mp4`;
      try {
        const res = await fetch(targetUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = objectUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      } catch {
        const a = document.createElement("a");
        a.href = targetUrl;
        a.download = filename;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      toast.success("Vídeo baixado e guardado na Biblioteca!");
      onDismiss?.();
    };

    return (
      <div className="glass rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-green-400 text-sm font-medium">
            <CheckCircle2 className="w-4 h-4" />
            {t("hf.videoPronto")}
          </div>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="text-xs text-muted-foreground hover:text-foreground underline"
            >
              Limpar da tela
            </button>
          )}
        </div>

        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <Images className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{t("hf.salvoNaBiblioteca")} <strong>HyperFrames</strong>.</span>
        </div>

        {job.outputProbe && (
          <div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground space-y-1">
            <p className="font-medium text-foreground">{t("hf.verificacao")}</p>
            <p>
              {job.outputProbe.width}×{job.outputProbe.height} · {job.outputProbe.fps} fps · {job.outputProbe.duration?.toFixed(2)}s
            </p>
            <p>
              {job.outputProbe.videoCodec}/{job.outputProbe.pixelFormat}
              {job.crf ? ` · CRF ${job.crf}` : ""}
              {job.preset ? ` · preset ${job.preset}` : ""}
            </p>
            <p>
              {job.outputProbe.hasAudio
                ? `Áudio ${job.outputProbe.audioCodec} · ${job.outputProbe.audioSampleRate} Hz · ${Math.round((job.outputProbe.audioBitrate || 0) / 1000)} kbps`
                : t("hf.semFaixa")}
            </p>
            <p>{t("hf.tamanho", { n: formatBytes(job.outputProbe.fileSize) })}</p>
          </div>
        )}

        {job.outputUrl && (
          <>
            <video src={job.outputUrl} poster={job.coverUrl} controls className="w-full rounded" />

            <Button
              className="w-full gap-2"
              onClick={() => {
                const url = job.outputUrl;
                onDismiss?.();
                navigate("/publicar-direto", {
                  state: {
                    incomingMedia: [{ url, type: "video" }],
                    suggestedTitle: titulo,
                    scrapedContent: titulo,
                  },
                });
              }}
            >
              <Send className="w-4 h-4" />
              {t("hf.publicar")}
            </Button>

            <Button type="button" variant="outline" size="sm" className="w-full gap-2" onClick={() => void handleDownloadAndClear()}>
              <Download className="w-4 h-4" />
              {t("hf.baixar")}
            </Button>
          </>
        )}
      </div>
    );
  }

  if (job.status === "cancelled") {
    return (
      <div className="rounded-lg p-4 bg-muted text-muted-foreground text-sm space-y-1">
        <div className="flex items-center gap-2 font-medium">
          <XCircle className="w-4 h-4" />
          {t("hf.renderCancelado")}
        </div>
        <p className="text-xs">{t("hf.nadaSalvo")}</p>
      </div>
    );
  }

  if (job.status === "failed") {
    return (
      <div className="rounded-lg p-4 bg-destructive/10 text-destructive text-sm space-y-1">
        <div className="flex items-center gap-2 font-medium">
          <AlertTriangle className="w-4 h-4" />
          {t("hf.renderFalhou")}
        </div>
        {/* Em QUAL etapa falhou é o dado que o plano exige guardar: preparar,
            renderizar e salvar quebram por motivos diferentes. */}
        {job.failedStage && <p className="text-xs opacity-80">{t("hf.etapa", { n: job.failedStage })}</p>}
        {job.errorMessage && <p className="text-xs">{job.errorMessage}</p>}
      </div>
    );
  }

  return (
    <div className="glass rounded-lg p-4 space-y-2">
      <div className="flex items-center gap-2 text-sm text-foreground">
        <Loader2 className="w-4 h-4 animate-spin" />
        {job.stage || job.status}
      </div>
      <div className="h-2 rounded bg-muted overflow-hidden">
        <div className="h-full bg-primary transition-all" style={{ width: `${job.progress || 0}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">
        {t("hf.podeSair")}
      </p>
    </div>
  );
}

function formatPreviewTime(seconds: number): string {
  const value = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  return `${value.toFixed(1)}s`;
}

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes < 0) return "não informado";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
