import { useState, useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Sparkles, Send, Clock, CalendarIcon, Loader2, AlertTriangle, FileText, Link2, Wand2, X, ChevronDown, ShieldAlert, Languages, Layers } from "lucide-react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import ModelSelector, { getStoredModel } from "@/components/ModelSelector";
import {
  generateContent,
  generateArticlePost,
  generateRaw,
  translatePostContent,
  AI_MODELS,
  POST_LANGUAGES,
  getStoredPostLanguage,
  setStoredPostLanguage,
  getPostLanguageOption,
  type PostLanguageCode,
} from "@/services/aiService";
import { buildAdaptPrompt, cleanVariantText, groupAccountsByChannel, splitPublishBatches } from "../../cf-shared/postVariants";
import { CHANNEL_CTA, CHANNEL_LABEL, checkChannelRules, trimToChannel, type SocialChannel } from "../../cf-shared/socialPost";
import { stripMarkdown, hasMarkdown } from "../../cf-shared/plainText";
import { useAiHistory } from "@/hooks/useAiHistory";
import AiHistoryPanel from "@/components/AiHistoryPanel";
import { fetchAccounts, createPost, uploadMedia, cleanExternalMediaUrl, getPreUploadedMediaUrl, isLateConfigured, isCarouselPost, type ZernioAccount, type CarouselProgress } from "@/services/lateService";
import { getApiKey } from "@/services/apiKeyService";
import { Progress } from "@/components/ui/progress";
import { invokeEdgeFunction, type GenerateHashtagsResponse } from "@/services/edgeFunctionDebug";
import AccountSelector from "@/components/AccountSelector";
import PostTypeSelector, { hasVideoRequirement, hasStoryType, getCharLimit, postTypeKey, platformLabel, hasPostTypes } from "@/components/PostTypeSelector";
import { applyInference, detectMediaKind, inferPostTypes, looksLikeVideoUrl } from "../../cf-shared/postTypeInference";
import { precisaHospedar } from "@/lib/hospedagemDaMidia";
import { isVideoFile } from "@/lib/tipoDeMidia";
import { firstBlocker, hasBlockers, runComposePreflight } from "../../cf-shared/composePreflight";
import ImageGeneratorPanel from "@/components/ImageGeneratorPanel";
import CarouselBuilder, { type CarouselSlide } from "@/components/CarouselBuilder";
import KieAiComposeSection from "@/components/KieAiComposeSection";
import PlatformPicker from "@/components/PlatformPicker";
import DirectAccountSelector from "@/components/DirectAccountSelector";
import {
  fetchDirectAccounts,
  publishToDirectTargets,
  type DirectAccounts,
  type DirectKey,
  type DirectResultRow,
  type MetaTarget,
} from "@/services/directPublish";

const PLATFORM_MAP: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  twitter: "X",
  pinterest: "Pinterest",
};

export default function Compose() {
  const location = useLocation();
  const { t, idioma, definirIdioma } = useIdioma();
  const [content, setContent] = useState("");
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [basePostTypes, setPostTypes] = useState<Record<string, string>>({});
  const [manualTypePlatforms, setManualTypePlatforms] = useState<string[]>([]);
  const [carouselMode, setCarouselMode] = useState(false);
  const [carouselOpened, setCarouselOpened] = useState(false);
  const carouselRef = useRef<HTMLDivElement>(null);
  const [showTypePicker, setShowTypePicker] = useState(true);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [manualPlatforms, setManualPlatforms] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [carouselProgress, setCarouselProgress] = useState<CarouselProgress | null>(null);
  const [publishStatus, setPublishStatus] = useState("");
  const [modelId, setModelId] = useState(getStoredModel);
  const [postLanguage, setPostLanguage] = useState<PostLanguageCode>(() => idioma || getStoredPostLanguage());
  const [translating, setTranslating] = useState(false);
  // Uma versão do texto por rede. Vazio = comportamento de sempre (um texto
  // só para todo mundo), então nada muda para quem não usar o recurso.
  const [variants, setVariants] = useState<Partial<Record<SocialChannel, string>>>({});
  const [adapting, setAdapting] = useState(false);
  const [activeVariant, setActiveVariant] = useState<SocialChannel | null>(null);
  const [lastModel, setLastModel] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [generatingArticle, setGeneratingArticle] = useState(false);
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [carouselSlides, setCarouselSlides] = useState<CarouselSlide[]>([]);
  const [carouselImageUrls, setCarouselImageUrls] = useState<string[]>([]);
  const defaultScheduleTime = () => {
    const dt = new Date(Date.now() + 60 * 60 * 1000);
    const mins = Math.ceil(dt.getMinutes() / 15) * 15;
    if (mins === 60) {
      dt.setHours(dt.getHours() + 1, 0, 0, 0);
    } else {
      dt.setMinutes(mins, 0, 0);
    }
    return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
  };

  const [scheduleDate, setScheduleDate] = useState<Date>();
  const [scheduleTime, setScheduleTime] = useState(defaultScheduleTime);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const handleSelectScheduleDate = (date: Date | undefined) => {
    setScheduleDate(date);
    setCalendarOpen(false);
    if (date) {
      const [h, m] = scheduleTime.split(":").map(Number);
      const candidate = new Date(date);
      candidate.setHours(Number.isFinite(h) ? h : 12, Number.isFinite(m) ? m : 0, 0, 0);
      if (candidate.getTime() <= Date.now()) {
        setScheduleTime(defaultScheduleTime());
      }
    }
  };

  const applyQuickSchedule = (preset: "1h" | "tomorrow9" | "tomorrow18") => {
    const dt = new Date();
    if (preset === "1h") {
      dt.setTime(dt.getTime() + 60 * 60 * 1000);
      const mins = Math.ceil(dt.getMinutes() / 5) * 5;
      if (mins === 60) dt.setHours(dt.getHours() + 1, 0, 0, 0);
      else dt.setMinutes(mins, 0, 0);
    } else {
      dt.setDate(dt.getDate() + 1);
      dt.setHours(preset === "tomorrow9" ? 9 : 18, 0, 0, 0);
    }
    setScheduleDate(new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()));
    setScheduleTime(`${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`);
    setCalendarOpen(false);
  };

  const [accounts, setAccounts] = useState<ZernioAccount[]>([]);
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [loadingHashtags, setLoadingHashtags] = useState(false);
  const [autoHashtags, setAutoHashtags] = useState(() => localStorage.getItem("pmia_auto_hashtags") !== "false");

  // Contas conectadas DIRETO (Meta, YouTube, LinkedIn), lado a lado com as do
  // Zernio. Antes elas só existiam na tela Publicar Direto, e quem tinha os
  // dois tipos precisava escrever o mesmo post duas vezes.
  const [directAccounts, setDirectAccounts] = useState<DirectAccounts>({ meta: [], youtube: [], linkedin: [] });
  const [loadingDirect, setLoadingDirect] = useState(true);
  const [directSelected, setDirectSelected] = useState<DirectKey[]>([]);
  const [directMetaTargets, setDirectMetaTargets] = useState<Record<string, MetaTarget[]>>({});
  const [directResults, setDirectResults] = useState<DirectResultRow[] | null>(null);
  const hashtagTimeout = useRef<ReturnType<typeof setTimeout>>();
  const { history, addEntry, removeEntry, clearHistory } = useAiHistory();


  // Prefill with content (and optionally ready-to-publish images — including
  // any carousel slides rendered there) brought over from the Central de
  // Scraping page.
  useEffect(() => {
    const state = location.state as { scrapedContent?: string; scrapedImages?: string[] } | null;
    const scraped = state?.scrapedContent;
    const scrapedImages = state?.scrapedImages;
    if (scraped || (scrapedImages && scrapedImages.length > 0)) {
      if (scraped?.trim()) setContent(scraped);
      if (scrapedImages?.length) setImages(scrapedImages);
      window.history.replaceState({}, "");
      toast.info(t("compose.toast.importado"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch accounts on mount
  useEffect(() => {
    if (isLateConfigured()) {
      fetchAccounts()
        .then(setAccounts)
        .catch((err) => console.warn("Zernio accounts fetch failed:", err));
    }
  }, []);

  // Auto-generate hashtags when content changes (debounced) — only if the user hasn't turned it off
  useEffect(() => {
    if (hashtagTimeout.current) clearTimeout(hashtagTimeout.current);
    if (content.trim().length < 20 || !autoHashtags) {
      setHashtags([]);
      return;
    }
    hashtagTimeout.current = setTimeout(async () => {
      setLoadingHashtags(true);
      try {
        const { data, error } = await invokeEdgeFunction<GenerateHashtagsResponse>("generate-hashtags", {
          content,
          language: postLanguage,
        });
        if (!error && data?.hashtags?.length) {
          setHashtags(data.hashtags);
        }
      } catch {
        // silent fail
      } finally {
        setLoadingHashtags(false);
      }
    }, 1500);
    return () => { if (hashtagTimeout.current) clearTimeout(hashtagTimeout.current); };
  }, [content, autoHashtags, postLanguage]);

  // Derive raw platform keys for PostTypeSelector (Zernio accounts ∪ Direct accounts ∪ manual)
  const accountPlatformKeys = Array.from(
    new Set(
      selectedAccountIds
        .map((id) => accounts.find((a) => a._id === id)?.platform)
        .filter(Boolean) as string[]
    )
  );
  const directPlatformKeys = Array.from(
    new Set(
      directSelected.flatMap((key) => {
        if (key.startsWith("meta:")) {
          const id = key.slice("meta:".length);
          const targets = directMetaTargets[id];
          return targets && targets.length > 0 ? targets : ["facebook"];
        }
        if (key.startsWith("youtube:")) return ["youtube"];
        if (key.startsWith("linkedin:")) return ["linkedin"];
        return [];
      })
    )
  );
  const connectedPlatformKeys = Array.from(new Set([...accountPlatformKeys, ...directPlatformKeys]));
  // A escolha manual só vale como substituta quando nenhuma conta (Zernio ou
  // direta) está selecionada e não há contas Zernio carregadas.
  const activePlatformKeys =
    connectedPlatformKeys.length > 0
      ? connectedPlatformKeys
      : accounts.length === 0
        ? Array.from(new Set(manualPlatforms))
        : [];

  // Derive selected platform names from active platforms (Zernio + Direct)
  const selectedPlatformNames = Array.from(
    new Set(
      connectedPlatformKeys
        .filter(Boolean)
        .map((p) => PLATFORM_MAP[p!] || p!)
    )
  );

  // The studio is available before connecting an account. Only supported
  // feed formats are overridden; video-only destinations retain their checks.
  const postTypes = carouselMode ? {
    ...basePostTypes,
    ...Object.fromEntries(activePlatformKeys.filter((p) => p === "instagram" || p === "facebook")
      .map((p) => [p, p === "instagram" ? "ig-carousel" : "fb-carousel"])),
  } : basePostTypes;
  const isCarousel = carouselMode || isCarouselPost(postTypes);

  const selectCreationMode = (carousel: boolean) => {
    setCarouselMode(carousel);
    if (carousel) {
      setCarouselOpened(true);
      requestAnimationFrame(() => carouselRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } else {
      setPostTypes((previous) => Object.fromEntries(Object.entries(previous).map(([platform, type]) =>
        [platform, type === "ig-carousel" ? "ig-feed" : type === "fb-carousel" ? "fb-feed" : type],
      )));
    }
  };

  const isVideoRequired = hasVideoRequirement(activePlatformKeys, postTypes);
  const isStory = hasStoryType(activePlatformKeys, postTypes);
  const isReel = activePlatformKeys.some(
    (p) => postTypes[p] === "fb-reels" || postTypes[p] === "ig-reels",
  );
  const charLimit = getCharLimit(activePlatformKeys, postTypes);

  // O que está anexado, seja arquivo do dispositivo ou mídia já hospedada
  // (upload anterior, geração por IA, scraping) — o formato sai daqui.
  const mediaKind = detectMediaKind({ fileType: imageFile?.type, fileName: imageFile?.name, urls: images });
  const mediaIsVideo = mediaKind === "video";

  // Duração só para separar Shorts de vídeo longo no YouTube.
  useEffect(() => {
    if (mediaKind !== "video") {
      setVideoDuration(null);
      return;
    }
    const src = imageFile ? URL.createObjectURL(imageFile) : images.find(looksLikeVideoUrl);
    if (!src) return;

    let cancelled = false;
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => {
      if (!cancelled) setVideoDuration(Number.isFinite(probe.duration) ? probe.duration : null);
      if (imageFile) URL.revokeObjectURL(src);
    };
    // Vídeo remoto que não deixa ler os metadados continua publicável: sem
    // duração, a dedução simplesmente pergunta em vez de chutar.
    probe.onerror = () => {
      if (!cancelled) setVideoDuration(null);
      if (imageFile) URL.revokeObjectURL(src);
    };
    probe.src = src;

    return () => {
      cancelled = true;
      if (imageFile) URL.revokeObjectURL(src);
    };
  }, [mediaKind, imageFile, images]);

  // Pré-envia vídeo local em segundo plano assim que o arquivo é anexado (exceto
  // quando o único destino é YouTube direto, que sobe em pedaços direto ao Google).
  // Assim, quando a pessoa clica em "Publicar Agora", o link já está pronto!
  useEffect(() => {
    if (!imageFile) return;
    const soYouTubeDireto =
      selectedAccountIds.length === 0 &&
      directSelected.length > 0 &&
      directSelected.every((k) => k.startsWith("youtube:"));
    if (soYouTubeDireto && isVideoFile(imageFile)) return;

    uploadMedia(imageFile).catch(() => {
      // Falha silenciosa no pré-envio; handlePublish tentará novamente e mostrará o erro se necessário.
    });
  }, [imageFile, selectedAccountIds.length, directSelected]);

  // O formato de cada rede sai da mídia. Escolha feita à mão fica de pé: a
  // dedução só preenche as plataformas em que ninguém mexeu.
  const inference = inferPostTypes(activePlatformKeys.filter(hasPostTypes), {
    kind: mediaKind,
    videoDurationSec: videoDuration,
  });

  useEffect(() => {
    setPostTypes((prev) => {
      const next = applyInference(prev, inference.types, manualTypePlatforms);
      const changed = Object.keys(next).some((k) => next[k] !== prev[k]);
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(inference.types), JSON.stringify(manualTypePlatforms)]);

  const chooseType = (platform: string, typeId: string) => {
    if (platform === "instagram" || platform === "facebook") setCarouselMode(typeId.endsWith("-carousel"));
    if (typeId.endsWith("-carousel")) setCarouselOpened(true);
    setPostTypes((prev) => ({ ...prev, [platform]: typeId }));
    setManualTypePlatforms((prev) => (prev.includes(platform) ? prev : [...prev, platform]));
  };

  const typeSummary = activePlatformKeys
    .filter(hasPostTypes)
    .map((p) => {
      const chave = postTypeKey(p, postTypes[p]);
      return t("compose.formato.tipoNaRede", { tipo: chave ? t(chave) : p, rede: platformLabel(p) });
    })
    .join(" · ");

  const currentModelLabel =
    AI_MODELS.find((m) => m.id === modelId)?.label ?? t("compose.ia");
  const currentLangOption = getPostLanguageOption(postLanguage);

  useEffect(() => {
    if (idioma) {
      setPostLanguage((prev) => (prev === idioma ? prev : idioma));
    }
  }, [idioma]);

  const handlePostLanguageChange = (code: PostLanguageCode) => {
    setPostLanguage(code);
    setStoredPostLanguage(code);
    definirIdioma(code);
  };

  const handleTranslateContent = async () => {
    if (!content.trim()) {
      toast.error("Escreva ou gere um texto primeiro para traduzir.");
      return;
    }
    setTranslating(true);
    setLastModel(null);
    const mainPlatform = selectedPlatformNames[0] || "Instagram";
    try {
      const result = await translatePostContent(content, postLanguage, mainPlatform, modelId);
      setContent(result.content);
      setLastModel(result.model_used);
      setVariants({});
      setActiveVariant(null);
      addEntry(result.content, result.model_used, `${mainPlatform} (${currentLangOption.shortLabel})`);
      toast.success(`Post traduzido para ${currentLangOption.flag} ${currentLangOption.label}!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("comum.erroDesconhecido");
      toast.error(msg);
    } finally {
      setTranslating(false);
    }
  };

  const handleAiGenerate = async () => {
    if (selectedAccountIds.length === 0 && directSelected.length === 0 && manualPlatforms.length === 0) {
      toast.error(t("compose.erro.semPerfil"));
      return;
    }

    setGenerating(true);
    setLastModel(null);

    const mainPlatform = selectedPlatformNames[0] || PLATFORM_MAP[activePlatformKeys[0] || ""] || "Instagram";
    const promptText =
      content.trim() ||
      t("compose.promptPadrao", { redes: selectedPlatformNames.join(", ") || mainPlatform });

    try {
      const result = await generateContent(promptText, mainPlatform, modelId, postLanguage);
      setContent(result.content);
      setLastModel(result.model_used);
      addEntry(result.content, result.model_used, `${mainPlatform} (${currentLangOption.shortLabel})`);
      toast.success(
        `${t("compose.toast.geradoCom", { modelo: result.model_used })} · ${currentLangOption.flag} ${currentLangOption.shortLabel}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("comum.erroDesconhecido");
      toast.error(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateArticle = async () => {
    if (!keyword.trim()) {
      toast.error(t("compose.erro.semPalavraChave"));
      return;
    }
    if (selectedAccountIds.length === 0 && selectedPlatformNames.length === 0 && directSelected.length === 0 && manualPlatforms.length === 0) {
      toast.error(t("compose.erro.semPlataforma"));
      return;
    }

    setGeneratingArticle(true);
    setLastModel(null);

    const mainPlatform = selectedPlatformNames[0] || PLATFORM_MAP[activePlatformKeys[0] || ""] || "Instagram";

    try {
      const result = await generateArticlePost(keyword.trim(), mainPlatform, modelId, postLanguage);
      setContent(result.content);
      setLastModel(result.model_used);
      addEntry(result.content, result.model_used, `${mainPlatform} (${currentLangOption.shortLabel})`);
      toast.success(
        `${t("compose.toast.artigoGerado", { modelo: result.model_used })} · ${currentLangOption.flag} ${currentLangOption.shortLabel}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("comum.erroDesconhecido");
      toast.error(msg);
    } finally {
      setGeneratingArticle(false);
    }
  };

  const imagePreview = images[0] || null;

  const ctaLine = ctaUrl.trim() ? `${ctaLabel.trim() || t("compose.cta.padrao")}: ${ctaUrl.trim()}` : "";

  /** O que de fato vai publicado quando não há variação: base + CTA + hashtags. */
  const composedText = [content, ctaLine, hashtags.length > 0 ? hashtags.join(" ") : ""]
    .filter(Boolean)
    .join("\n\n");

  const channelGroups = groupAccountsByChannel(accounts, selectedAccountIds);

  /**
   * Gera uma versão por rede a partir do texto já escrito.
   *
   * Adapta em vez de reescrever: o texto base é a decisão editorial de quem
   * escreveu, e gerar do zero a cada clique jogaria essa decisão fora. Cada
   * canal recebe só a sua regra — o Instagram não leva URL, o X é cortado no
   * limite, o YouTube é descrição de vídeo.
   */
  const handleAdaptVariants = async () => {
    if (!composedText.trim()) {
      toast.error(t("compose.erro.escrevaAntes"));
      return;
    }
    if (channelGroups.length === 0) {
      toast.error(t("compose.erro.redeConhecida"));
      return;
    }

    setAdapting(true);
    const next: Partial<Record<SocialChannel, string>> = {};
    const falhas: string[] = [];

    for (const group of channelGroups) {
      try {
        const { content: raw } = await generateRaw(
          buildAdaptPrompt({
            baseText: composedText,
            channel: group.channel,
            linkUrl: ctaLine || undefined,
            languagePromptName: currentLangOption.promptName,
          }),
          modelId,
        );
        next[group.channel] = trimToChannel(cleanVariantText(raw), group.channel);
      } catch (err) {
        falhas.push(`${group.channel}: ${err instanceof Error ? err.message : t("comum.falhou")}`);
      }
    }

    setVariants(next);
    setActiveVariant(Object.keys(next)[0] as SocialChannel | undefined ?? null);
    setAdapting(false);

    const feitas = Object.keys(next).length;
    if (feitas > 0) toast.success(t("compose.toast.versoesGeradas", { n: feitas }));
    // Uma rede que falhou não pode sumir em silêncio — ela publicaria o texto
    // genérico sem ninguém perceber.
    if (falhas.length > 0) toast.error(falhas.join(" · "), { duration: 12000 });
  };

  const clearVariants = () => {
    setVariants({});
    setActiveVariant(null);
  };

  const hasVariants = Object.keys(variants).length > 0;

  /** Data e hora escolhidas juntas — o campo de hora sozinho não agenda nada. */
  const scheduledDateTime = (() => {
    if (!scheduleDate) return null;
    const [hours, minutes] = scheduleTime.split(":").map(Number);
    const dt = new Date(scheduleDate);
    dt.setHours(hours, minutes, 0, 0);
    return dt;
  })();

  // Cada canal é conferido com o texto que ELE vai receber: com variação, a
  // dele; sem variação, o texto base.
  const preflightChannelTexts = groupAccountsByChannel(accounts, selectedAccountIds).map((g) => ({
    channel: g.channel,
    text: (variants[g.channel] || "").trim() || composedText,
  }));

  const preflightBase = {
    content,
    // Contas diretas contam como destino: sem isso, escolher só o Instagram
    // direto era barrado com "nenhum perfil selecionado".
    accountCount: selectedAccountIds.length + directSelected.length,
    channelTexts: preflightChannelTexts,
    mediaKind: isCarousel ? (carouselImageUrls.length > 0 ? "images" as const : "none" as const) : mediaKind,
    platformNames: selectedPlatformNames,
    requiresVideo: isVideoRequired || (isCarousel && directSelected.some((key) => key.startsWith("youtube:"))),
    isCarousel,
    isStory,
    carouselSlideCount: carouselImageUrls.length,
    hashtagCount: hashtags.length,
    scheduledAt: scheduledDateTime,
  };

  const preflightNow = runComposePreflight({ ...preflightBase, intent: "now" });
  const preflightSchedule = runComposePreflight({ ...preflightBase, intent: "schedule" });
  // O painel mostra o caminho que a pessoa está tomando: escolheu data, é
  // agendamento.
  const preflight = scheduleDate ? preflightSchedule : preflightNow;

  useEffect(() => {
    fetchDirectAccounts()
      .then(setDirectAccounts)
      .catch(() => setDirectAccounts({ meta: [], youtube: [], linkedin: [] }))
      .finally(() => setLoadingDirect(false));
  }, []);

  const handlePublish = async (schedule: boolean) => {
    // O preflight é a única porta: antes eram cinco toasts soltos, um de cada
    // vez, e quem tinha três problemas descobria um por clique.
    const issues = schedule ? preflightSchedule : preflightNow;
    const blocker = firstBlocker(issues);
    if (blocker) {
      toast.error(blocker);
      return;
    }

    let scheduledAt: string | undefined;
    if (schedule) {
      scheduledAt = scheduledDateTime!.toISOString();
    }

    setPublishing(true);
    setCarouselProgress(null);
    setDirectResults(null);

    try {
      // Determine post type for Zernio
      let zernioPostType: string | undefined;
      if (isCarousel) zernioPostType = "carousel";
      if (isStory) zernioPostType = "story";

      // Carousel: use pre-generated image URLs
      let publishCarouselUrls: string[] | undefined;
      if (isCarousel) {
        publishCarouselUrls = carouselImageUrls;
        setPublishStatus(t("compose.status.enviandoCarrossel", { n: publishCarouselUrls.length }));
      }

      // Non-carousel, multiple hosted images (gallery post) — uploaded by the
      // user without AI generation. Ignore local blob: preview URLs.
      const remoteImages = images.filter((u) => !u.startsWith("blob:"));
      const isMultiImage = !isCarousel && !imageFile && remoteImages.length > 1;

      setPublishStatus(isCarousel ? t("compose.status.publicandoCarrossel") : isStory ? t("compose.status.publicandoStory") : t("compose.status.publicando"));

      // Só busca perfis do Zernio se algum ID selecionado ainda não estiver em `accounts`:
      // evita uma chamada de rede inteira antes de publicar quando as contas já estão carregadas!
      const hasAllSelectedAccounts =
        selectedAccountIds.length === 0 ||
        selectedAccountIds.every((id) => accounts.some((a) => a._id === id));
      const freshAccounts =
        selectedAccountIds.length === 0
          ? accounts
          : hasAllSelectedAccounts
            ? accounts
            : await fetchAccounts().catch(() => accounts);
      if (selectedAccountIds.length > 0 && freshAccounts !== accounts) {
        setAccounts(freshAccounts);
      }

      const finalContent = [content, ctaLine, hashtags.length > 0 ? hashtags.join(" ") : ""]
        .filter(Boolean)
        .join("\n\n");

      // Cada lote é uma publicação: com variação, uma por rede; sem variação,
      // uma só, exatamente como sempre foi.
      const batches = splitPublishBatches(freshAccounts, selectedAccountIds, variants);

      // A mídia sobe uma vez só. Se o vídeo local já terminou de subir em
      // segundo plano (getPreUploadedMediaUrl), usamos o link na hora (0ms de espera!).
      let sharedFile = isCarousel || isMultiImage ? null : imageFile;
      const preUploadedUrl = getPreUploadedMediaUrl(sharedFile);
      let sharedUrl =
        !isCarousel && !isMultiImage && !imageFile && remoteImages.length > 0
          ? remoteImages[0]
          : preUploadedUrl;

      let sharedType: "image" | "video" | undefined =
        mediaIsVideo ||
        (sharedFile && isVideoFile(sharedFile)) ||
        looksLikeVideoUrl(sharedUrl)
          ? "video"
          : sharedUrl || sharedFile
            ? "image"
            : undefined;

      // O arquivo local vira URL quando há lote Zernio ou destino direto
      // (exceto quando o único destino é YouTube direto com vídeo local).
      const videoLocal = sharedFile && isVideoFile(sharedFile) ? sharedFile : null;
      const temYouTubeDireto = directSelected.some((k) => k.startsWith("youtube:"));
      const precisaDeLink =
        !sharedUrl &&
        (batches.length > 0 ||
          precisaHospedar({
            temArquivo: !!sharedFile,
            arquivoEhVideo: !!videoLocal,
            lotesZernio: batches.length,
            diretos: directSelected,
          }));

      if (sharedUrl && sharedFile) {
        sharedFile = null;
      }

      let falhaAoHospedar: string | null = null;
      if (sharedFile && precisaDeLink) {
        setPublishStatus(t("compose.status.enviandoMidia"));
        try {
          sharedUrl = await uploadMedia(sharedFile, (fracao) =>
            setPublishStatus(`${t("compose.status.enviandoMidia")} ${Math.round(fracao * 100)}%`),
          );
          sharedType = isVideoFile(sharedFile) || looksLikeVideoUrl(sharedUrl) ? "video" : "image";
          sharedFile = null;
        } catch (e) {
          // Sem link, as outras redes não recebem o vídeo — mas o YouTube, que
          // leva o arquivo direto, ainda pode. Parar tudo por causa delas
          // jogaria fora o único destino que funcionaria.
          if (!(videoLocal && temYouTubeDireto)) throw e;
          falhaAoHospedar = e instanceof Error ? e.message : t("comum.falhou");
        }
      }

      setPublishStatus(isCarousel ? t("compose.status.publicandoCarrossel") : isStory ? t("compose.status.publicandoStory") : t("compose.status.publicando"));

      const publishBatch = (batch: (typeof batches)[number]) =>
        createPost({
          content: batch.channel ? (variants[batch.channel] || "").trim() : finalContent,
          platforms: selectedPlatformNames,
          accounts: freshAccounts,
          selectedAccountIds: batch.accountIds,
          mediaFile: sharedFile,
          mediaUrl: sharedUrl ? cleanExternalMediaUrl(sharedUrl) : undefined,
          mediaType: sharedType,
          mediaUrls: isMultiImage ? remoteImages.map(cleanExternalMediaUrl) : undefined,
          scheduledAt,
          publishNow: !schedule,
          carouselImageUrls: publishCarouselUrls,
          postType: zernioPostType,
        });

      // Os perfis do Zernio também precisavam do link. Se o envio da mídia falhou
      // e não há YouTube direto, encerra aqui com mensagem clara.
      if (falhaAoHospedar && batches.length > 0 && !temYouTubeDireto) {
        toast.error(t("compose.erro.zernioSemVideo", { motivo: falhaAoHospedar }), { duration: 12000 });
        return;
      }

      // ── Executa destinos Diretos e lotes Zernio em PARALELO para não somar tempos de espera!
      let falhouDireto = 0;
      const directTask = (async () => {
        if (directSelected.length === 0) return;
        const midiaDireta = isCarousel
          ? carouselImageUrls.map((url) => ({ url: cleanExternalMediaUrl(url), type: "image" as const }))
          : sharedUrl
          ? [{ url: cleanExternalMediaUrl(sharedUrl), type: (sharedType || (looksLikeVideoUrl(sharedUrl) ? "video" : "image")) as "image" | "video" }]
          : remoteImages.map((u) => ({ url: cleanExternalMediaUrl(u), type: (mediaIsVideo || looksLikeVideoUrl(u) ? "video" : "image") as "image" | "video" }));

        const alvosDiretos = falhaAoHospedar ? directSelected.filter((k) => k.startsWith("youtube:")) : directSelected;
        const linhas = await publishToDirectTargets({
          selected: alvosDiretos,
          accounts: directAccounts,
          metaTargets: directMetaTargets,
          message: finalContent,
          media: midiaDireta,
          videoFile: videoLocal,
          tags: hashtags.map((h) => h.replace(/^#/, "")),
          postFormat: isStory ? "story" : isReel ? "reel" : "feed",
          scheduledAt,
          onProgress: setPublishStatus,
        });
        const puladas = directSelected
          .filter((k) => !alvosDiretos.includes(k))
          .map((k) => {
            const [rede, id] = k.split(":");
            const lista: { id: string; label: string }[] = rede === "meta" ? directAccounts.meta : directAccounts.linkedin;
            const label = lista.find((a) => a.id === id)?.label || rede;
            return { label, ok: false, detail: t("compose.erro.hospedarRede", { motivo: String(falhaAoHospedar) }) };
          });
        setDirectResults([...linhas, ...puladas]);
        falhouDireto = linhas.filter((l) => !l.ok).length + puladas.length;
      })();

      let partial = false;
      const zernioTask = (async () => {
        if (falhaAoHospedar && batches.length > 0) {
          toast.error(t("compose.erro.zernioSemVideo", { motivo: falhaAoHospedar }), { duration: 12000 });
          partial = true;
          return;
        }
        if (batches.length === 0) return;
        if (batches.length === 1) {
          await publishBatch(batches[0]);
          return;
        }

        // Vários lotes Zernio rodam em paralelo com Promise.allSettled para não somar latências
        const results = await Promise.allSettled(
          batches.map((batch) => publishBatch(batch))
        );
        const falhas: string[] = [];
        let enviados = 0;
        results.forEach((res, idx) => {
          if (res.status === "fulfilled") {
            enviados++;
          } else {
            const batch = batches[idx];
            const onde = batch.channel || t("compose.demaisPerfis");
            const reason = res.reason;
            falhas.push(`${onde}: ${reason instanceof Error ? reason.message : t("comum.falhou")}`);
          }
        });

        if (falhas.length > 0) {
          toast.error(falhas.join(" · "), { duration: 12000 });
          if (enviados === 0) throw new Error(t("compose.erro.nenhumaRede"));
          partial = true;
          toast.warning(t("compose.toast.parcial", { enviados, total: batches.length }));
        }
      })();

      await Promise.all([directTask, zernioTask]);

      if (batches.length === 0) {
        if (falhouDireto > 0) {
          toast.warning(t("compose.toast.comFalhas"));
          return;
        }
        toast.success(schedule ? t("compose.toast.agendado") : t("compose.toast.publicado"));
      }

      if (partial) return;
      if (falhouDireto > 0) {
        // Uma conta direta que caiu não pode sumir atrás do sucesso do Zernio.
        toast.warning(t("compose.toast.diretasFalharam"));
        return;
      }

      if (batches.length === 0) {
        if (isCarousel) { setCarouselSlides([]); setCarouselImageUrls([]); setCarouselOpened(false); selectCreationMode(false); }
        setContent("");
        setImages([]);
        setImageFile(null);
        setHashtags([]);
        setDirectSelected([]);
        if (schedule) setScheduleDate(undefined);
        return;
      }

      if (isCarousel) {
        toast.success(schedule ? t("compose.toast.postAgendado") : t("compose.toast.carrosselOk"));
        setCarouselSlides([]);
        setCarouselImageUrls([]);
        setCarouselOpened(false);
        selectCreationMode(false);
      } else if (isStory) {
        toast.success(schedule ? t("compose.toast.postAgendado") : t("compose.toast.storyOk"));
      } else {
        toast.success(schedule ? t("compose.toast.postAgendado") : t("compose.toast.postPublicado"));
      }
      setContent("");
      setImages([]);
      setImageFile(null);
      setHashtags([]);
      if (schedule) setScheduleDate(undefined);
      clearVariants();
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("comum.erroDesconhecido");
      toast.error(msg);
    } finally {
      setPublishing(false);
      setPublishStatus("");
      setCarouselProgress(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{t("compose.titulo")}</h1>
        <p className="text-muted-foreground text-sm">{t("compose.subtitulo")}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Editor */}
        <div className="lg:col-span-2 min-w-0 space-y-4">
          <section className="glass rounded-xl p-5 space-y-3" aria-label={t("compose.creation.title")}>
            <h2 className="font-semibold">{t("compose.creation.title")}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[false, true].map((carousel) => <button key={String(carousel)} type="button" disabled={publishing} aria-pressed={isCarousel === carousel} aria-controls={carousel ? "professional-carousel" : undefined} onClick={() => selectCreationMode(carousel)} className={cn("rounded-xl border-2 p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", isCarousel === carousel ? "border-primary bg-primary/10" : "border-border hover:border-primary/50")}>
                {carousel ? <Layers className="h-5 w-5 mb-2 text-primary" /> : <FileText className="h-5 w-5 mb-2 text-primary" />}
                <span className="block font-semibold">{t(carousel ? "compose.creation.carousel" : "compose.creation.post")}</span>
                <span className="block text-xs text-muted-foreground mt-1">{t(carousel ? "compose.creation.carouselHelp" : "compose.creation.postHelp")}</span>
              </button>)}
            </div>
          </section>
          {/* Perfis / Contas */}
          <div className="glass rounded-xl p-5">
            <h2 className="font-semibold text-foreground mb-3">{t("compose.perfis")}</h2>
            <AccountSelector
              selectedIds={selectedAccountIds}
              onChange={setSelectedAccountIds}
            />

            {/* Contas conectadas direto, sem Zernio. Dá para marcar as duas
                coisas no mesmo post: cada uma segue pelo seu caminho. */}
            {(loadingDirect ||
              directAccounts.meta.length > 0 ||
              directAccounts.youtube.length > 0 ||
              directAccounts.linkedin.length > 0) && (
              <div className="mt-5 pt-5 border-t border-border">
                <h3 className="text-sm font-semibold text-foreground mb-1">{t("compose.diretas.titulo")}</h3>
                <p className="text-xs text-muted-foreground mb-3">
                  {t("compose.diretas.texto")}
                </p>
                <DirectAccountSelector
                  accounts={directAccounts}
                  loading={loadingDirect}
                  selected={directSelected}
                  onSelectedChange={setDirectSelected}
                  metaTargets={directMetaTargets}
                  onMetaTargetsChange={setDirectMetaTargets}
                />
              </div>
            )}
          </div>

          {/* Plataformas: só aparece quando NÃO há conta conectada.
              Com contas, escolher o perfil já diz a rede — os dois seletores
              lado a lado eram a mesma pergunta feita duas vezes, e nada
              impedia responder uma coisa em cima e outra embaixo. */}
          {accounts.length === 0 && (
            <div className="glass rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold text-foreground">{t("compose.plataformas")}</h2>
                <span className="text-xs text-muted-foreground">{t("compose.plataformas.semContas")}</span>
              </div>
              <PlatformPicker selected={manualPlatforms} onChange={setManualPlatforms} />
              <p className="text-xs text-muted-foreground mt-2">
                {t("compose.plataformas.ajuda")}
              </p>
            </div>
          )}

          {/* Tipo de publicação — deduzido da mídia, aberto só quando a pessoa
              quer trocar ou quando a mídia sozinha não decide. */}
          {activePlatformKeys.filter(hasPostTypes).length > 0 && (
            <div className="glass rounded-xl p-5">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <h2 className="font-semibold text-foreground">{t("compose.formato")}</h2>
                  <p className="text-sm text-muted-foreground mt-0.5">{typeSummary}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {mediaKind === "video"
                      ? videoDuration != null
                        ? t("compose.formato.videoSeg", { s: Math.round(videoDuration) })
                        : t("compose.formato.video")
                      : mediaKind === "images"
                        ? t("compose.formato.imagens")
                        : mediaKind === "image"
                          ? t("compose.formato.imagem")
                          : t("compose.formato.semMidia")}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowTypePicker((v) => !v)}
                  className="text-primary shrink-0 gap-1"
                >
                  {showTypePicker ? t("compose.fechar") : t("compose.trocar")}
                  <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", showTypePicker && "rotate-180")} />
                </Button>
              </div>

              {/* A única pergunta que a mídia não responde: acima do limite do
                  Shorts o YouTube recusa, e sem ler a duração não dá para saber. */}
              {inference.ambiguous.includes("youtube") && !manualTypePlatforms.includes("youtube") && (
                <div className="mt-3 flex items-center gap-2 text-sm text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 rounded-lg px-3 py-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{t("compose.formato.semDuracao")}</span>
                </div>
              )}

              {(showTypePicker || inference.ambiguous.length > 0) && (
                <div className="mt-4 pt-4 border-t border-border">
                  <PostTypeSelector
                    activePlatforms={activePlatformKeys}
                    selectedTypes={postTypes}
                    onChange={chooseType}
                  />
                </div>
              )}
              {/* Os avisos de "exige vídeo" que ficavam aqui agora vivem no
                  painel de preflight, junto com o resto — um lugar só. */}
            </div>
          )}

          <div className="glass rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
              <h2 className="font-semibold text-foreground">{t("compose.conteudo")}</h2>
              <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Languages className="w-3.5 h-3.5 text-primary" />
                Idioma de geração:{" "}
                <strong className="text-foreground">
                  {currentLangOption.flag} {currentLangOption.label}
                </strong>
              </span>
            </div>

            {/* Seletor de idioma do post + tradução em 1 clique */}
            <div className="mb-3 rounded-lg border border-border/70 bg-accent/20 p-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                <span className="text-xs font-medium text-muted-foreground">
                  🌍 Escolha o idioma do post (Português, Francês, Espanhol, Crioulo Haitiano, Inglês...):
                </span>
                {content.trim().length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleTranslateContent}
                    disabled={translating || generating || generatingArticle}
                    className="h-7 text-xs border-primary/40 text-primary hover:bg-primary/10 gap-1.5"
                  >
                    {translating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Languages className="w-3.5 h-3.5" />
                    )}
                    {translating
                      ? `Traduzindo para ${currentLangOption.shortLabel}...`
                      : `Traduzir post atual para ${currentLangOption.flag} ${currentLangOption.shortLabel}`}
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {POST_LANGUAGES.map((lang) => {
                  const active = postLanguage === lang.code;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => handlePostLanguageChange(lang.code)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors border",
                        active
                          ? "bg-primary text-primary-foreground border-primary shadow-sm"
                          : "bg-background/60 text-muted-foreground border-border hover:text-foreground hover:bg-accent/50",
                      )}
                      title={lang.label}
                    >
                      <span>{lang.flag}</span>
                      <span>{lang.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Model selector + quick generate button */}
            <div className="flex flex-col sm:flex-row gap-2 mb-3">
              <div className="flex-1 min-w-0">
                <ModelSelector value={modelId} onChange={setModelId} />
              </div>
              <Button
                onClick={handleAiGenerate}
                disabled={generating || generatingArticle || translating}
                className="bg-primary text-primary-foreground hover:bg-primary/90 shrink-0 min-h-[42px]"
              >
                <Sparkles className="w-4 h-4 mr-1" />
                {generating
                  ? t("compose.gerando", { modelo: currentModelLabel })
                  : `${t("compose.gerarIa")} (${currentLangOption.shortLabel})`}
              </Button>
            </div>

            {/* Full article/post generation from a keyword or title (SEO/GEO) */}
            <div className="flex flex-col sm:flex-row gap-2 mb-3">
              <Input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleGenerateArticle()}
                placeholder={t("compose.palavraChave.placeholder")}
                className="flex-1 bg-accent/30 border-border text-sm min-h-[42px]"
              />
              <Button
                onClick={handleGenerateArticle}
                disabled={generating || generatingArticle || !keyword.trim()}
                variant="outline"
                className="border-primary/40 text-primary hover:bg-primary/10 shrink-0 gap-1.5 min-h-[42px]"
              >
                {generatingArticle ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                {generatingArticle ? t("compose.gerandoArtigo") : t("compose.gerarArtigo")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mb-3 -mt-2">
              {t("compose.artigo.ajuda")}
            </p>

            {lastModel && (
              <p className="text-xs text-muted-foreground mb-2">
                ✨ {t("compose.geradoComRotulo")} <span className="text-primary font-medium">{lastModel}</span>
              </p>
            )}

            <Textarea
              value={content}
              onChange={(e) => {
                const val = e.target.value;
                if (charLimit && val.length > charLimit) return;
                setContent(val);
              }}
              placeholder={t("compose.texto.placeholder")}
              className="min-h-[180px] bg-accent/30 border-border resize-none"
              maxLength={charLimit ?? undefined}
            />
            <div className="flex items-center justify-between mt-3">
              <span className={cn("text-xs", charLimit && content.length > charLimit * 0.9 ? "text-destructive" : "text-muted-foreground")}>
                {content.length}{charLimit ? ` / ${charLimit}` : ""} {t("compose.caracteres")}
              </span>
              {loadingHashtags ? (
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" /> {t("compose.gerandoHashtags")}
                </span>
              ) : (
                // New generations already come clean; this is for text pasted
                // from elsewhere, or written before the cleanup existed.
                hasMarkdown(content) && (
                  <button
                    type="button"
                    onClick={() => {
                      setContent(stripMarkdown(content));
                      toast.success(t("compose.toast.formatacaoRemovida"));
                    }}
                    className="text-xs text-primary hover:underline"
                    title={t("compose.limpar.dica")}
                  >
                    {t("compose.limpar")}
                  </button>
                )
              )}
            </div>

            {/* Uma versão por rede — o mesmo texto em todas é estar errado em
                pelo menos uma delas. */}
            <div className="mt-4 pt-4 border-t border-border">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <p className="text-sm font-medium text-foreground">{t("compose.versao.titulo")}</p>
                  <p className="text-xs text-muted-foreground">
                    {t("compose.versao.texto")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {hasVariants && (
                    <Button variant="ghost" size="sm" onClick={clearVariants} className="text-muted-foreground gap-1">
                      <X className="w-3.5 h-3.5" /> {t("compose.descartar")}
                    </Button>
                  )}
                  <Button
                    onClick={handleAdaptVariants}
                    disabled={adapting || !composedText.trim() || channelGroups.length === 0}
                    variant="outline"
                    className="border-primary/40 text-primary hover:bg-primary/10 gap-1.5 shrink-0"
                  >
                    {adapting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                    {adapting ? t("compose.adaptando") : t("compose.adaptar")}
                  </Button>
                </div>
              </div>

              {channelGroups.length === 0 && (
                <p className="text-xs text-muted-foreground mt-2">
                  {t("compose.versao.semPerfis")}
                </p>
              )}

              {hasVariants && (
                <>
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {channelGroups
                      .filter((g) => variants[g.channel] !== undefined)
                      .map((g) => {
                        const text = variants[g.channel] || "";
                        const problems = checkChannelRules(text, g.channel);
                        return (
                          <button
                            key={g.channel}
                            type="button"
                            onClick={() => setActiveVariant(g.channel)}
                            className={cn(
                              "px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors",
                              activeVariant === g.channel
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-accent/30 text-muted-foreground border-border hover:text-foreground",
                            )}
                          >
                            {CHANNEL_LABEL[g.channel]}
                            {problems.length > 0 && <span className="ml-1 text-yellow-500">⚠</span>}
                          </button>
                        );
                      })}
                  </div>

                  {activeVariant && variants[activeVariant] !== undefined && (
                    <div className="mt-3">
                      <Textarea
                        value={variants[activeVariant] || ""}
                        onChange={(e) =>
                          setVariants((prev) => ({ ...prev, [activeVariant]: e.target.value }))
                        }
                        className="min-h-[140px] bg-accent/30 border-border resize-none"
                      />
                      <div className="flex items-center justify-between mt-2 gap-2 flex-wrap">
                        <span
                          className={cn(
                            "text-xs",
                            (variants[activeVariant] || "").length > CHANNEL_CTA[activeVariant].maxChars
                              ? "text-destructive"
                              : "text-muted-foreground",
                          )}
                        >
                          {(variants[activeVariant] || "").length} / {CHANNEL_CTA[activeVariant].maxChars} {t("compose.caracteres")}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {CHANNEL_CTA[activeVariant].instruction}
                        </span>
                      </div>
                      {/* O aviso do canal (link não clicável, limite estourado)
                          aparece antes de publicar, não depois. */}
                      {checkChannelRules(variants[activeVariant] || "", activeVariant).map((problem) => (
                        <div
                          key={problem}
                          className="mt-2 flex items-center gap-2 text-xs text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 rounded-lg px-3 py-2"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{problem}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <p className="text-xs text-muted-foreground mt-3">
                    {t("compose.versao.rodape")}
                  </p>
                </>
              )}
            </div>

            <div className="flex items-center justify-between mt-2">
              <Label htmlFor="auto-hashtags" className="text-xs text-muted-foreground cursor-pointer">
                {t("compose.hashtagsAuto")}
              </Label>
              <Switch
                id="auto-hashtags"
                checked={autoHashtags}
                onCheckedChange={(v) => {
                  setAutoHashtags(v);
                  localStorage.setItem("pmia_auto_hashtags", String(v));
                }}
              />
            </div>

            {/* Story vertical preview */}
            {isStory && imagePreview && (
              <div className="mt-4">
                <p className="text-xs font-medium text-muted-foreground mb-2">{t("compose.previewStory")}</p>
                <div className="mx-auto w-[180px] aspect-[9/16] rounded-xl overflow-hidden border border-border bg-background relative">
                  <img
                    src={imagePreview}
                    alt={t("compose.previewStory")}
                    className="w-full h-full object-cover"
                  />
                  {content.trim() && (
                    <div className="absolute bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-black/70 to-transparent">
                      <p className="text-[10px] text-white leading-tight line-clamp-3">{content.slice(0, 200)}</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Hashtag suggestions */}
            {hashtags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {hashtags.map((tag, i) => (
                  <button
                    key={i}
                    onClick={() => setContent((prev) => `${prev} ${tag}`)}
                    className="px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium hover:bg-primary/20 transition-colors border border-primary/20"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            )}

            {/* CTA opcional */}
            <div className="mt-4 pt-4 border-t" style={{ borderColor: "var(--border-subtle)" }}>
              <p className="text-xs font-medium text-foreground mb-2 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-muted-foreground" /> {t("compose.cta.titulo")}
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  value={ctaLabel}
                  onChange={(e) => setCtaLabel(e.target.value)}
                  placeholder={t("compose.cta.textoPlaceholder")}
                  className="sm:w-[220px] bg-accent/30 border-border text-sm"
                />
                <Input
                  value={ctaUrl}
                  onChange={(e) => setCtaUrl(e.target.value)}
                  placeholder={t("compose.cta.linkPlaceholder")}
                  className="flex-1 bg-accent/30 border-border text-sm"
                />
              </div>
              {ctaLine && <p className="text-xs text-muted-foreground mt-1.5">{t("compose.cta.previa", { cta: ctaLine })}</p>}
            </div>
          </div>

          {/* KIE.AI generation section */}
          {activePlatformKeys.length > 0 && (
            <KieAiComposeSection
              activePlatformKeys={activePlatformKeys}
              postTypes={postTypes}
              onMediaReady={(url) => {
                setImageFile(null);
                setImages([url]);
              }}
            />
          )}

          {/* Mídia / Gerador de Imagens */}
          <ImageGeneratorPanel
            content={content}
            modelId={modelId}
            postTypes={postTypes}
            activePlatformKeys={activePlatformKeys}
            images={images}
            onImagesChange={setImages}
            imageFile={imageFile}
            onImageFileChange={setImageFile}
          />

          {/* Carousel Builder */}
          {(carouselOpened || isCarousel) && (
            <div id="professional-carousel" ref={carouselRef} hidden={!isCarousel} className="glass rounded-xl p-5 space-y-3 scroll-mt-6">
              <h2 className="font-semibold text-foreground">{t("compose.creation.carousel")}</h2>
              <CarouselBuilder
                content={content}
                modelId={modelId}
                onSlidesReady={setCarouselSlides}
                onImageUrlsChange={setCarouselImageUrls}
                uploadedImages={images.filter((url) => !looksLikeVideoUrl(url))}
              />
            </div>
          )}

          <div className="glass rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="font-semibold text-foreground">{t("compose.agendamento")}</h2>
              {scheduleDate && (
                <button
                  type="button"
                  onClick={() => setScheduleDate(undefined)}
                  className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  {idioma === "en" ? "Clear schedule" : "Limpar agendamento"}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      "min-h-[44px] w-full sm:w-[210px] justify-start text-left font-normal",
                      !scheduleDate && "text-muted-foreground"
                    )}
                  >
                    <CalendarIcon className="w-4 h-4 mr-2 shrink-0" />
                    {scheduleDate ? format(scheduleDate, idioma === "en" ? "MM/dd/yyyy" : "dd/MM/yyyy") : t("compose.selecionarData")}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={scheduleDate}
                    onSelect={handleSelectScheduleDate}
                    initialFocus
                    className="p-3 pointer-events-auto"
                  />
                </PopoverContent>
              </Popover>
              <Input
                type="time"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                className="min-h-[44px] w-full sm:w-[150px] bg-accent/30 border-border"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => applyQuickSchedule("1h")}
                className="px-3 py-1.5 min-h-[36px] rounded-lg border border-border bg-accent/20 text-xs text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors"
              >
                {idioma === "en" ? "In 1 hour" : "Daqui a 1 hora"}
              </button>
              <button
                type="button"
                onClick={() => applyQuickSchedule("tomorrow9")}
                className="px-3 py-1.5 min-h-[36px] rounded-lg border border-border bg-accent/20 text-xs text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors"
              >
                {idioma === "en" ? "Tomorrow 09:00" : "Amanhã 09:00"}
              </button>
              <button
                type="button"
                onClick={() => applyQuickSchedule("tomorrow18")}
                className="px-3 py-1.5 min-h-[36px] rounded-lg border border-border bg-accent/20 text-xs text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors"
              >
                {idioma === "en" ? "Tomorrow 18:00" : "Amanhã 18:00"}
              </button>
            </div>
            {scheduleDate && (
              <p className="text-xs text-primary flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                {idioma === "en"
                  ? `Scheduled mode active for ${format(scheduleDate, "MM/dd/yyyy")} at ${scheduleTime}. All selected channels will be scheduled (nothing publishes immediately).`
                  : `Modo agendamento ativo para ${format(scheduleDate, "dd/MM/yyyy")} às ${scheduleTime}. Todos os canais marcados serão agendados (nada publica na hora).`}
              </p>
            )}
          </div>

          {/* Carousel progress */}
          {publishing && carouselProgress && (
            <div className="glass rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-foreground font-medium">{carouselProgress.label}</span>
                <span className="text-muted-foreground">
                  {carouselProgress.step}/{carouselProgress.totalSteps}
                </span>
              </div>
              <Progress
                value={(carouselProgress.step / carouselProgress.totalSteps) * 100}
                className="h-2"
              />
              {carouselProgress.detail && (
                <p className="text-xs text-muted-foreground">{carouselProgress.detail}</p>
              )}
            </div>
          )}

          {/* Resultado conta a conta dos destinos diretos.
              Um toast some em segundos e não cabe quatro redes; aqui fica na
              tela, e a falha aparece com o motivo ao lado do nome da conta. */}
          {directResults && directResults.length > 0 && (
            <div className="glass rounded-xl p-4 sm:p-5 space-y-2">
              <h3 className="text-sm font-semibold text-foreground">{t("compose.resultadoPorConta")}</h3>
              {directResults.map((r, i) => (
                <div key={i} className="flex flex-wrap items-start gap-2 text-xs">
                  <span className={cn("shrink-0 mt-0.5", r.ok ? "text-green-400" : "text-red-400")}>
                    {r.ok ? "✓" : "✕"}
                  </span>
                  <span className="text-foreground font-medium">{r.label}</span>
                  <span className={cn("ml-auto text-right break-words", r.ok ? "text-muted-foreground" : "text-red-300")}>
                    {r.detail}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Preflight: tudo o que falta, de uma vez, enquanto ainda dá para
              consertar — em vez de um toast por clique. */}
          {preflight.length > 0 && (
            <div className="space-y-1.5">
              {preflight.map((issue, i) => (
                <div
                  key={i}
                  className={cn(
                    "rounded-lg border p-2.5 flex gap-2",
                    issue.level === "block" ? "border-red-500/40 bg-red-500/5" : "border-amber-500/30 bg-amber-500/5",
                  )}
                >
                  <ShieldAlert
                    className={cn("w-4 h-4 shrink-0 mt-0.5", issue.level === "block" ? "text-red-400" : "text-amber-400")}
                  />
                  <p className={cn("text-xs", issue.level === "block" ? "text-red-300" : "text-amber-300")}>
                    {issue.level === "block" ? t("compose.bloqueio") : t("compose.aviso")}
                    {issue.message}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Ações — quando uma data de agendamento está selecionada, o botão
              principal vira AGENDAR para evitar publicar na hora por engano. */}
          <div className="flex flex-col sm:flex-row gap-3">
            {scheduleDate ? (
              <>
                <Button
                  onClick={() => handlePublish(true)}
                  disabled={publishing || hasBlockers(preflightSchedule)}
                  title={firstBlocker(preflightSchedule) ?? undefined}
                  className="bg-primary text-primary-foreground hover:bg-primary/90 flex-1 min-h-[46px]"
                >
                  {publishing ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Clock className="w-4 h-4 mr-2" />
                  )}
                  {publishing && publishStatus
                    ? publishStatus
                    : `${t("compose.agendar")} (${format(scheduleDate, idioma === "en" ? "MM/dd" : "dd/MM")} · ${scheduleTime})`}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => handlePublish(false)}
                  disabled={publishing || hasBlockers(preflightNow)}
                  title={firstBlocker(preflightNow) ?? undefined}
                  className="min-h-[46px] sm:w-auto"
                >
                  {publishing ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4 mr-2" />
                  )}
                  {t("compose.publicarAgora")}
                </Button>
              </>
            ) : (
              <>
                <Button
                  onClick={() => handlePublish(false)}
                  disabled={publishing || hasBlockers(preflightNow)}
                  title={firstBlocker(preflightNow) ?? undefined}
                  className="bg-primary text-primary-foreground hover:bg-primary/90 flex-1 min-h-[46px]"
                >
                  {publishing ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4 mr-2" />
                  )}
                  {publishing && publishStatus ? publishStatus : t("compose.publicarAgora")}
                </Button>
                <Button
                  onClick={() => handlePublish(true)}
                  // Sem data escolhida o botão continua clicável: um botão morto
                  // sem explicação ao lado de um campo vazio não ensina nada. O
                  // clique diz o que falta, e o campo está logo acima.
                  disabled={publishing || hasBlockers(preflightNow)}
                  title={firstBlocker(preflightSchedule) ?? undefined}
                  className="bg-secondary text-secondary-foreground hover:bg-secondary/90 flex-1 min-h-[46px]"
                >
                  {publishing ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Clock className="w-4 h-4 mr-2" />
                  )}
                  {publishing && publishStatus ? publishStatus : t("compose.agendar")}
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="space-y-4">
          {/* O painel "Sugestões IA" ficava aqui: três frases fixas que
              apagavam o que estivesse escrito, competindo com o "Gerar com IA"
              logo acima, que faz a mesma coisa melhor e a partir do seu tema. */}

          {/* Histórico */}
          <AiHistoryPanel
            history={history}
            onSelect={setContent}
            onRemove={removeEntry}
            onClear={clearHistory}
          />
        </div>
      </div>
    </div>
  );
}
