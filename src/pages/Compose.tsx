import { useState, useEffect, useRef } from "react";
import { Sparkles, Send, Clock, CalendarIcon, Loader2, AlertTriangle } from "lucide-react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import ModelSelector, { getStoredModel } from "@/components/ModelSelector";
import { generateContent, AI_MODELS } from "@/services/aiService";
import { useAiHistory } from "@/hooks/useAiHistory";
import AiHistoryPanel from "@/components/AiHistoryPanel";
import { fetchAccounts, createPost, isLateConfigured, isCarouselPost, type ZernioAccount, type CarouselProgress } from "@/services/lateService";
import { getApiKey } from "@/services/apiKeyService";
import { Progress } from "@/components/ui/progress";
import { generateCoverFromTemplate, isMarkupGoConfigured } from "@/services/markupgoService";
import { supabase } from "@/integrations/supabase/client";
import { invokeEdgeFunction } from "@/services/edgeFunctionDebug";
import AccountSelector from "@/components/AccountSelector";
import PostTypeSelector, { hasVideoRequirement, hasStoryType, getCharLimit } from "@/components/PostTypeSelector";
import ImageGeneratorPanel from "@/components/ImageGeneratorPanel";
import CarouselBuilder, { type CarouselSlide } from "@/components/CarouselBuilder";
import KieAiComposeSection from "@/components/KieAiComposeSection";
import PlatformPicker from "@/components/PlatformPicker";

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
  const [content, setContent] = useState("");
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [postTypes, setPostTypes] = useState<Record<string, string>>({});
  const [manualPlatforms, setManualPlatforms] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [carouselProgress, setCarouselProgress] = useState<CarouselProgress | null>(null);
  const [publishStatus, setPublishStatus] = useState("");
  const [modelId, setModelId] = useState(getStoredModel);
  const [lastModel, setLastModel] = useState<string | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [carouselSlides, setCarouselSlides] = useState<CarouselSlide[]>([]);
  const [carouselImageUrls, setCarouselImageUrls] = useState<string[]>([]);
  const [scheduleDate, setScheduleDate] = useState<Date>();
  const [scheduleTime, setScheduleTime] = useState("12:00");
  const [accounts, setAccounts] = useState<ZernioAccount[]>([]);
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [loadingHashtags, setLoadingHashtags] = useState(false);
  const hashtagTimeout = useRef<ReturnType<typeof setTimeout>>();
  const { history, addEntry, removeEntry, clearHistory } = useAiHistory();

  // Fetch accounts on mount
  useEffect(() => {
    if (isLateConfigured()) {
      fetchAccounts()
        .then(setAccounts)
        .catch((err) => console.warn("Zernio accounts fetch failed:", err));
    }
  }, []);

  // Auto-generate hashtags when content changes (debounced) — only if automation is active
  useEffect(() => {
    if (hashtagTimeout.current) clearTimeout(hashtagTimeout.current);
    if (content.trim().length < 20) {
      setHashtags([]);
      return;
    }
    hashtagTimeout.current = setTimeout(async () => {
      // Check if hashtag automation is active
      try {
        const { data: automation } = await supabase
          .from("automations")
          .select("is_active")
          .eq("type", "hashtags")
          .maybeSingle();

        if (automation && !automation.is_active) {
          setHashtags([]);
          return;
        }
      } catch {
        // If check fails, proceed anyway
      }

      setLoadingHashtags(true);
      try {
        const { data, error } = await invokeEdgeFunction("generate-hashtags", { content });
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
  }, [content]);

  // Derive selected platform names from selected account IDs
  const selectedPlatformNames = Array.from(
    new Set(
      selectedAccountIds
        .map((id) => accounts.find((a) => a._id === id)?.platform)
        .filter(Boolean)
        .map((p) => PLATFORM_MAP[p!] || p!)
    )
  );

  // Derive raw platform keys for PostTypeSelector (account-derived ∪ manual)
  const accountPlatformKeys = Array.from(
    new Set(
      selectedAccountIds
        .map((id) => accounts.find((a) => a._id === id)?.platform)
        .filter(Boolean) as string[]
    )
  );
  const activePlatformKeys = Array.from(new Set([...accountPlatformKeys, ...manualPlatforms]));

  const isVideoRequired = hasVideoRequirement(activePlatformKeys, postTypes);
  const isStory = hasStoryType(activePlatformKeys, postTypes);
  const charLimit = getCharLimit(activePlatformKeys, postTypes);
  const mediaIsVideo = imageFile?.type?.startsWith("video/") ?? false;

  const currentModelLabel =
    AI_MODELS.find((m) => m.id === modelId)?.label ?? "IA";

  const handleAiGenerate = async () => {
    if (selectedAccountIds.length === 0) {
      toast.error("Selecione pelo menos um perfil");
      return;
    }

    setGenerating(true);
    setLastModel(null);

    const mainPlatform = selectedPlatformNames[0] || "Instagram";
    const promptText =
      content.trim() ||
      `Crie um post criativo e engajador sobre tecnologia e redes sociais para ${selectedPlatformNames.join(", ")}`;

    try {
      const result = await generateContent(promptText, mainPlatform, modelId);
      setContent(result.content);
      setLastModel(result.model_used);
      addEntry(result.content, result.model_used, mainPlatform);
      toast.success(`Gerado com ${result.model_used}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro desconhecido";
      toast.error(msg);
    } finally {
      setGenerating(false);
    }
  };

  const imagePreview = images[0] || null;

  const handlePublish = async (schedule: boolean) => {
    if (!content.trim()) {
      toast.error("Escreva o conteúdo do post antes de publicar");
      return;
    }
    if (selectedAccountIds.length === 0) {
      toast.error("Selecione pelo menos um perfil");
      return;
    }

    const isCarousel = isCarouselPost(postTypes);

    // Carousel validation
    if (isCarousel) {
      if (carouselImageUrls.length < 2) {
        toast.error("Gere o carrossel primeiro (mínimo 2 slides).");
        return;
      }
    }

    if (selectedPlatformNames.includes("Instagram") && images.length === 0 && !imageFile) {
      toast.warning("⚠️ O Instagram exige uma imagem ou vídeo. Gere uma imagem com IA ou faça upload antes de publicar.");
      return;
    }
    if (isVideoRequired && (!imageFile || !imageFile.type.startsWith("video/"))) {
      toast.warning("⚠️ O tipo de publicação selecionado exige um vídeo. Faça upload de um vídeo antes de publicar.");
      return;
    }
    if (!isLateConfigured()) {
      toast.error("Configure sua Zernio API key em Configurações");
      return;
    }

    let scheduledAt: string | undefined;
    if (schedule) {
      if (!scheduleDate) {
        toast.error("Selecione uma data para agendamento");
        return;
      }
      const [hours, minutes] = scheduleTime.split(":").map(Number);
      const dt = new Date(scheduleDate);
      dt.setHours(hours, minutes, 0, 0);
      scheduledAt = dt.toISOString();
    }

    setPublishing(true);
    setCarouselProgress(null);

    try {
      // Determine post type for Zernio
      let zernioPostType: string | undefined;
      if (isCarousel) zernioPostType = "carousel";
      if (isStory) zernioPostType = "story";

      // Carousel: use pre-generated image URLs
      let publishCarouselUrls: string[] | undefined;
      if (isCarousel) {
        publishCarouselUrls = carouselImageUrls;
        setPublishStatus(`Enviando carrossel (${publishCarouselUrls.length} slides)...`);
      }

      // Standard flow (also handles carousel and story now via Zernio)
      let coverUrl: string | undefined;
      if (!isCarousel && imagePreview && await isMarkupGoConfigured()) {
        setPublishStatus("Gerando capa...");
        const title = content.split("\n")[0]?.slice(0, 80) || "Post";
        const subtitle = content.split("\n").slice(1).join(" ").slice(0, 120) || "";
        try {
          coverUrl = await generateCoverFromTemplate(title, subtitle);
        } catch (err) {
          console.warn("MarkupGo cover generation failed, using original image:", err);
        }
      }

      setPublishStatus(isCarousel ? "Publicando carrossel..." : isStory ? "Publicando story..." : "Publicando...");
      const freshAccounts = await fetchAccounts();
      setAccounts(freshAccounts);

      await createPost({
        content: hashtags.length > 0 ? `${content}\n\n${hashtags.join(" ")}` : content,
        platforms: selectedPlatformNames,
        accounts: freshAccounts,
        selectedAccountIds,
        mediaFile: coverUrl || isCarousel ? null : imageFile,
        mediaUrl: !coverUrl && !isCarousel && !imageFile && images.length > 0 ? images[0] : undefined,
        coverUrl: isCarousel ? undefined : coverUrl,
        scheduledAt,
        publishNow: !schedule,
        carouselImageUrls: publishCarouselUrls,
        postType: zernioPostType,
      });

      if (isCarousel) {
        toast.success("Carrossel publicado com sucesso! 🎠🚀");
        setCarouselSlides([]);
        setCarouselImageUrls([]);
      } else if (isStory) {
        toast.success("Story publicado com sucesso! 📱🚀");
      } else {
        toast.success(schedule ? "Post agendado com sucesso! 🗓️" : "Post publicado com sucesso! 🚀");
      }
      setContent("");
      setImages([]);
      setImageFile(null);
      setHashtags([]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro desconhecido";
      toast.error(msg);
    } finally {
      setPublishing(false);
      setPublishStatus("");
      setCarouselProgress(null);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Criar Post</h1>
        <p className="text-muted-foreground text-sm">Componha e agende para múltiplas plataformas</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Editor */}
        <div className="lg:col-span-2 space-y-4">
          {/* Perfis / Contas */}
          <div className="glass rounded-xl p-5">
            <h2 className="font-semibold text-foreground mb-3">Perfis</h2>
            <AccountSelector
              selectedIds={selectedAccountIds}
              onChange={setSelectedAccountIds}
            />
          </div>

          {/* Plataformas (escolha manual — funciona mesmo sem contas conectadas) */}
          <div className="glass rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-foreground">Plataformas</h2>
              <span className="text-xs text-muted-foreground">Escolha onde publicar</span>
            </div>
            <PlatformPicker selected={manualPlatforms} onChange={setManualPlatforms} />
            <p className="text-xs text-muted-foreground mt-2">
              Para publicar automaticamente, conecte as contas em Configurações. Sem contas conectadas você ainda pode criar o conteúdo e baixar/copiar.
            </p>
          </div>

          {/* Tipo de publicação */}
          {activePlatformKeys.length > 0 && (
            <div className="glass rounded-xl p-5">
              <h2 className="font-semibold text-foreground mb-3">Tipo de Publicação</h2>
              <PostTypeSelector
                activePlatforms={activePlatformKeys}
                selectedTypes={postTypes}
                onChange={(platform, typeId) =>
                  setPostTypes((prev) => ({ ...prev, [platform]: typeId }))
                }
              />
              {/* Video requirement warning */}
              {isVideoRequired && !mediaIsVideo && (imageFile || imagePreview) && (
                <div className="mt-3 flex items-center gap-2 text-sm text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 rounded-lg px-3 py-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>O tipo selecionado exige vídeo, mas o arquivo anexado é uma imagem.</span>
                </div>
              )}
              {isVideoRequired && !imageFile && !imagePreview && (
                <div className="mt-3 flex items-center gap-2 text-sm text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 rounded-lg px-3 py-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>O tipo selecionado exige vídeo. Faça upload de um vídeo antes de publicar.</span>
                </div>
              )}
            </div>
          )}

          <div className="glass rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-foreground">Conteúdo</h2>
            </div>

            {/* Model selector + generate button */}
            <div className="flex gap-2 mb-3">
              <div className="flex-1">
                <ModelSelector value={modelId} onChange={setModelId} />
              </div>
              <Button
                onClick={handleAiGenerate}
                disabled={generating}
                className="bg-primary text-primary-foreground hover:bg-primary/90 shrink-0"
              >
                <Sparkles className="w-4 h-4 mr-1" />
                {generating ? `Gerando (${currentModelLabel})...` : "Gerar com IA"}
              </Button>
            </div>

            {lastModel && (
              <p className="text-xs text-muted-foreground mb-2">
                ✨ Gerado com <span className="text-primary font-medium">{lastModel}</span>
              </p>
            )}

            <Textarea
              value={content}
              onChange={(e) => {
                const val = e.target.value;
                if (charLimit && val.length > charLimit) return;
                setContent(val);
              }}
              placeholder="Escreva seu post ou use a IA para gerar..."
              className="min-h-[180px] bg-accent/30 border-border resize-none"
              maxLength={charLimit ?? undefined}
            />
            <div className="flex items-center justify-between mt-3">
              <span className={cn("text-xs", charLimit && content.length > charLimit * 0.9 ? "text-destructive" : "text-muted-foreground")}>
                {content.length}{charLimit ? ` / ${charLimit}` : ""} caracteres
              </span>
              {loadingHashtags && (
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" /> Gerando hashtags...
                </span>
              )}
            </div>

            {/* Story vertical preview */}
            {isStory && imagePreview && (
              <div className="mt-4">
                <p className="text-xs font-medium text-muted-foreground mb-2">Preview Story (9:16)</p>
                <div className="mx-auto w-[180px] aspect-[9/16] rounded-xl overflow-hidden border border-border bg-background relative">
                  <img
                    src={imagePreview}
                    alt="Story preview"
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
          </div>

          {/* KIE.AI generation section */}
          {activePlatformKeys.length > 0 && (
            <KieAiComposeSection
              activePlatformKeys={activePlatformKeys}
              postTypes={postTypes}
              onMediaReady={(url) => {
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
          {isCarouselPost(postTypes) && (
            <div className="glass rounded-xl p-5 space-y-3">
              <h2 className="font-semibold text-foreground">🎠 Carrossel — Design Consistente</h2>
              <CarouselBuilder
                content={content}
                modelId={modelId}
                onSlidesReady={setCarouselSlides}
                onImageUrlsChange={setCarouselImageUrls}
              />
            </div>
          )}

          <div className="glass rounded-xl p-5">
            <h2 className="font-semibold text-foreground mb-3">Agendamento</h2>
            <div className="flex flex-wrap gap-3">
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-[200px] justify-start text-left font-normal",
                      !scheduleDate && "text-muted-foreground"
                    )}
                  >
                    <CalendarIcon className="w-4 h-4 mr-2" />
                    {scheduleDate ? format(scheduleDate, "dd/MM/yyyy") : "Selecionar data"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={scheduleDate}
                    onSelect={setScheduleDate}
                    initialFocus
                    className="p-3 pointer-events-auto"
                  />
                </PopoverContent>
              </Popover>
              <Input
                type="time"
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                className="w-[140px] bg-accent/30 border-border"
              />
            </div>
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

          {/* Carousel slot warnings */}
          {isCarouselPost(postTypes) && carouselImageUrls.length < 2 && (
            <div className="flex items-center gap-2 text-sm text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 rounded-lg px-3 py-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Gere o carrossel antes de publicar.</span>
            </div>
          )}

          {/* Ações */}
          <div className="flex gap-3">
            <Button
              onClick={() => handlePublish(false)}
              disabled={publishing}
              className="bg-primary text-primary-foreground hover:bg-primary/90 flex-1"
            >
              {publishing ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Send className="w-4 h-4 mr-2" />
              )}
              {publishing && publishStatus ? publishStatus : "Publicar Agora"}
            </Button>
            <Button
              onClick={() => handlePublish(true)}
              disabled={publishing}
              className="bg-secondary text-secondary-foreground hover:bg-secondary/90 flex-1"
            >
              {publishing ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Clock className="w-4 h-4 mr-2" />
              )}
              {publishing && publishStatus ? publishStatus : "Agendar"}
            </Button>
          </div>
        </div>

        <div className="space-y-4">
          {/* Sugestões IA */}
          <div className="glass rounded-xl p-5 h-fit">
            <div className="flex items-center gap-2 mb-4">
              <Sparkles className="w-5 h-5 text-secondary" />
              <h2 className="font-semibold text-foreground">Sugestões IA</h2>
            </div>
            <div className="space-y-2">
              {[
                "🔥 5 dicas para aumentar engajamento no Instagram em 2025",
                "💡 Como usar IA para criar conteúdo viral no TikTok",
                "📈 Estratégias de crescimento orgânico que funcionam",
              ].map((s, i) => (
                <button
                  key={i}
                  onClick={() => setContent(s)}
                  className="w-full text-left p-3 rounded-lg bg-accent/30 hover:bg-accent/50 text-sm text-foreground transition-colors border border-transparent hover:border-primary/20"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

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
