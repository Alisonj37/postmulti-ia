import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import { useState, useRef, useEffect } from "react";
import { ImagePlus, Loader2, ChevronLeft, ChevronRight, RefreshCw, X, Upload, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  edgeErrorMessage,
  fetchApiKeysForEdge,
  invokeEdgeFunction,
  type GenerateImageResponse,
} from "@/services/edgeFunctionDebug";
import { uploadMedia } from "@/services/lateService";
import CoverGeneratorDialog from "@/components/CoverGeneratorDialog";
import SocialCardDialog from "@/components/SocialCardDialog";
import { rememberMedia } from "@/services/mediaLibraryService";
import { looksLikeVideoUrl } from "../../cf-shared/postTypeInference";
import { getActiveGeminiSlot } from "@/services/aiService";
import { resolveFileMime } from "@/lib/tipoDeMidia";

const QUANTITY_OPTIONS = [1, 2, 3, 4, 5, 6, 8, 10];

/**
 * Renderer + model in one control, because picking "free" and then picking a
 * model is two decisions for what the user experiences as one. A "@cf/" value
 * is a Cloudflare model on the free daily allocation; "kieai" is the paid path.
 */
const ENGINES = [
  { value: "gemini-3.1-flash-lite-image", label: "✨ Google Gemini — Flash Image (Rápido / Crédito Google)" },
  { value: "gemini-nano-banana-2.1", label: "✨ Google Gemini — Nano Banana 2.1 (Alta Qualidade)" },
  { value: "@cf/black-forest-labs/flux-1-schnell", label: "Grátis — FLUX.1 schnell (rápido)" },
  { value: "@cf/leonardo/lucid-origin", label: "Grátis — Lucid Origin (melhor qualidade)" },
  { value: "@cf/leonardo/phoenix-1.0", label: "Grátis — Phoenix 1.0 (segue o prompt)" },
  { value: "seedream-4.5", label: "Seedream 4.5 (BytePlus — 2K Ultra HD)" },
  { value: "seedream-4.0", label: "Seedream 4.0 (BytePlus — Rápido)" },
  { value: "kieai", label: "Kie.ai — pago" },
];

const isFree = (value: string) => value.startsWith("@cf/");
const isSeedream = (value: string) => value.startsWith("seedream");
const isGeminiImg = (value: string) => value.startsWith("gemini-");
const resolveEngineParam = (value: string) =>
  isFree(value) ? "workers-ai" : isGeminiImg(value) ? "gemini" : isSeedream(value) ? "seedream" : "kieai";
const resolveModelParam = (value: string) =>
  isFree(value) || isSeedream(value) || isGeminiImg(value) ? value : undefined;

const ASPECT_RATIOS: { value: string; label: string }[] = [
  { value: "1:1", label: "1:1 — Quadrado" },
  { value: "9:16", label: "9:16 — Vertical (Story/Reels)" },
  { value: "16:9", label: "16:9 — Horizontal (YouTube)" },
  { value: "1.91:1", label: "1.91:1 — Horizontal (LinkedIn)" },
];

/** Map post-type IDs to recommended aspect ratios */
const POST_TYPE_ASPECT: Record<string, string> = {
  "ig-feed": "1:1",
  "ig-reels": "9:16",
  "ig-story": "9:16",
  "ig-carousel": "1:1",
  "fb-feed": "1:1",
  "fb-carousel": "1:1",
  "fb-reels": "9:16",
  "fb-story": "9:16",
  "fb-video": "16:9",
  "tt-video": "9:16",
  "tt-story": "9:16",
  "yt-video": "16:9",
  "yt-shorts": "9:16",
  "yt-community": "1:1",
  "li-text": "1.91:1",
  "li-article": "1.91:1",
  "li-video": "16:9",
  "li-document": "1:1",
};

interface ImageGeneratorPanelProps {
  content: string;
  modelId: string;
  postTypes: Record<string, string>;
  activePlatformKeys: string[];
  images: string[];
  onImagesChange: (imgs: string[]) => void;
  imageFile: File | null;
  onImageFileChange: (f: File | null) => void;
}

export default function ImageGeneratorPanel({
  content,
  modelId,
  postTypes,
  activePlatformKeys,
  images,
  onImagesChange,
  imageFile,
  onImageFileChange,
}: ImageGeneratorPanelProps) {
  const [quantity, setQuantity] = useState(1);
  const [engine, setEngine] = useState(ENGINES[0].value);
  const [aspectRatio, setAspectRatio] = useState("1:1");
  const [generating, setGenerating] = useState(false);
  const [regeneratingIdx, setRegeneratingIdx] = useState<number | null>(null);
  const [carouselIdx, setCarouselIdx] = useState(0);
  const [uploadingMulti, setUploadingMulti] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Auto-detect carousel mode
  const isCarousel = Object.values(postTypes).some((t) => t === "ig-carousel");

  // Auto-detect best aspect ratio from selected post types
  const detectedRatio = (() => {
    for (const pk of activePlatformKeys) {
      const typeId = postTypes[pk];
      if (typeId && POST_TYPE_ASPECT[typeId]) return POST_TYPE_ASPECT[typeId];
    }
    return null;
  })();

  const effectiveRatio = detectedRatio || aspectRatio;
  const effectiveQuantity = isCarousel && quantity < 2 ? 3 : quantity;

  const handleGenerate = async () => {
    if (!content.trim()) {
      toast.error("Escreva o conteúdo do post primeiro");
      return;
    }
    setGenerating(true);
    try {
      const apiKeys = await fetchApiKeysForEdge();
      const { data, error } = await invokeEdgeFunction<GenerateImageResponse>("generate-image", {
          prompt: content.trim().slice(0, 500),
          quantity: effectiveQuantity,
          aspectRatio: effectiveRatio,
          engine: resolveEngineParam(engine),
          model: resolveModelParam(engine),
          geminiSlot: getActiveGeminiSlot(),
          ...apiKeys,
      });
      if (error) throw new Error(edgeErrorMessage(error, "Erro ao gerar imagem"));
      if (data?.error) throw new Error(data.error);

      if (data?.imageUrls?.length) {
        onImagesChange(data.imageUrls);
        onImageFileChange(null);
        setCarouselIdx(0);
        rememberMedia(
          (data.imageUrls as string[]).map((url) => ({ url, kind: "image" as const, title: mediaTitle(), source: engine })),
        );
        toast.success(`${data.imageUrls.length} imagens geradas! 🎨`);
      } else if (data?.imageUrl) {
        onImagesChange([data.imageUrl]);
        onImageFileChange(null);
        setCarouselIdx(0);
        rememberMedia([{ url: data.imageUrl as string, kind: "image", title: mediaTitle(), source: engine }]);
        toast.success("Imagem gerada com IA! 🎨");
      } else {
        toast.error("Nenhuma imagem foi gerada. Tente outro texto.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro desconhecido");
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerate = async (idx: number) => {
    if (!content.trim()) return;
    setRegeneratingIdx(idx);
    try {
      const apiKeys = await fetchApiKeysForEdge();
      const { data, error } = await invokeEdgeFunction<GenerateImageResponse>("generate-image", {
          prompt: content.trim().slice(0, 500),
          quantity: 1,
          aspectRatio: effectiveRatio,
          carouselIndex: idx,
          carouselTotal: images.length,
          engine: resolveEngineParam(engine),
          model: resolveModelParam(engine),
          geminiSlot: getActiveGeminiSlot(),
          ...apiKeys,
      });
      if (error) throw new Error(edgeErrorMessage(error, "Erro ao regenerar imagem"));
      if (data?.error) throw new Error(data.error);
      const newUrl = data?.imageUrl || data?.imageUrls?.[0];
      if (newUrl) {
        const updated = [...images];
        updated[idx] = newUrl;
        onImagesChange(updated);
        rememberMedia([{ url: newUrl as string, kind: "image", title: mediaTitle(), source: engine }]);
        toast.success(`Imagem ${idx + 1} regenerada! 🔄`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro");
    } finally {
      setRegeneratingIdx(null);
    }
  };

  /** Rótulo do item no acervo: a primeira linha do post, que é o que o usuário reconhece depois. */
  const mediaTitle = () => content.trim().split("\n")[0]?.slice(0, 80) || "Sem título";

  /** O `blob:` do vídeo escolhido no aparelho. Não tem extensão, então só dá para reconhecê-lo guardando-o. */
  const localVideoUrl = useRef<string | null>(null);
  const [previewFalhou, setPreviewFalhou] = useState(false);
  const ehVideo = (url: string | undefined) => !!url && (url === localVideoUrl.current || looksLikeVideoUrl(url));
  useEffect(() => () => {
    if (localVideoUrl.current) URL.revokeObjectURL(localVideoUrl.current);
  }, []);
  // A falha de UMA prévia não pode apagar a próxima.
  useEffect(() => setPreviewFalhou(false), [carouselIdx, images]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const fileArray = Array.from(files).slice(0, 10);
    const firstRaw = fileArray[0];
    const firstMime = firstRaw ? await resolveFileMime(firstRaw) : "";
    const firstIsVideo = firstMime.startsWith("video/");

    if (fileArray.length === 1 && firstIsVideo && firstRaw) {
      // A single video: keep the raw File (normalizado com o MIME real quando o
      // tablet entrega `file.type` vazio) and preview it locally — a post has only one video.
      const safeName = (firstRaw.name || "").trim() || "video.mp4";
      const file =
        firstMime && firstRaw.type !== firstMime
          ? new File([firstRaw], safeName, { type: firstMime, lastModified: firstRaw.lastModified })
          : firstRaw;
      onImageFileChange(file);
      // ENDEREÇO LOCAL, NÃO BASE64. Ler o vídeo inteiro com readAsDataURL
      // transformava 50 MB de vídeo em ~67 MB de texto na memória do celular,
      // e o navegador desistia de desenhar — a prévia ficava preta. O
      // `blob:` aponta para o arquivo sem copiá-lo.
      if (localVideoUrl.current) URL.revokeObjectURL(localVideoUrl.current);
      const url = URL.createObjectURL(file);
      localVideoUrl.current = url;
      setPreviewFalhou(false);
      onImagesChange([url]);
      setCarouselIdx(0);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }

    // One or more images: upload each to get a hosted public URL (a data URL
    // isn't reachable by the social platforms), always ADDING to whatever is
    // already there — never replacing previously added images.
    setUploadingMulti(true);
    onImageFileChange(null);
    try {
      const uploaded: string[] = [];
      for (const file of fileArray) {
        const url = await uploadMedia(file);
        uploaded.push(url);
      }
      // O vídeo local sai quando entram imagens: o `blob:` só existe neste
      // navegador, e mandá-lo junto como se fosse endereço público quebraria a
      // publicação.
      const base = images.filter((u) => u !== localVideoUrl.current);
      if (localVideoUrl.current) {
        URL.revokeObjectURL(localVideoUrl.current);
        localVideoUrl.current = null;
      }
      const startIdx = base.length;
      onImagesChange([...base, ...uploaded]);
      setCarouselIdx(startIdx);
      rememberMedia(uploaded.map((url) => ({ url, title: mediaTitle(), source: "upload" })));
      toast.success(uploaded.length > 1 ? `${uploaded.length} imagens enviadas!` : "Imagem enviada!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar imagem(ns)");
    } finally {
      setUploadingMulti(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const clearAll = () => {
    if (localVideoUrl.current) {
      URL.revokeObjectURL(localVideoUrl.current);
      localVideoUrl.current = null;
    }
    setPreviewFalhou(false);
    onImagesChange([]);
    onImageFileChange(null);
    if (fileRef.current) fileRef.current.value = "";
    setCarouselIdx(0);
  };

  return (
    <div className="glass rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-foreground">Mídia</h2>
        <div className="flex flex-wrap items-center gap-2">
          <SocialCardDialog
            postTitle={content.split("\n")[0]?.slice(0, 90) || ""}
            onCardsGenerated={(urls) => {
              rememberMedia(urls.map((url) => ({ url, kind: "image" as const, title: mediaTitle(), source: "cartao" })));
              // Só o primeiro formato entra como mídia do post. Mandar os
              // quatro criaria uma galeria com proporções diferentes, que o
              // Instagram recusa — os outros ficam no diálogo para baixar.
              if (urls.length === 0) return;
              onImagesChange([urls[0]]);
              onImageFileChange(null);
            }}
          />
          <CoverGeneratorDialog
            postTitle={content.split("\n")[0]?.slice(0, 80) || ""}
            onCoverGenerated={(url) => {
              onImagesChange([url]);
              onImageFileChange(null);
            }}
          />
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={handleFileUpload}
        multiple
      />

      {/* Controls */}
      <div className="flex flex-wrap gap-2">
        <Select value={String(effectiveQuantity)} onValueChange={(v) => setQuantity(Number(v))}>
          <SelectTrigger className="w-[100px] bg-accent/30 border-border">
            <SelectValue placeholder="Qtd" />
          </SelectTrigger>
          <SelectContent>
            {QUANTITY_OPTIONS.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n} {n === 1 ? "imagem" : "imagens"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={effectiveRatio}
          onValueChange={(v) => setAspectRatio(v)}
        >
          <SelectTrigger className="flex-1 min-w-[160px] bg-accent/30 border-border">
            <SelectValue placeholder="Proporção" />
          </SelectTrigger>
          <SelectContent>
            {ASPECT_RATIOS.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
                {detectedRatio === r.value && " ✓"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Select value={engine} onValueChange={setEngine}>
        <SelectTrigger className="w-full bg-accent/30 border-border">
          <SelectValue placeholder="Motor de geração" />
        </SelectTrigger>
        <SelectContent>
          {ENGINES.map((e) => (
            <SelectItem key={e.value} value={e.value}>
              {e.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {isFree(engine) && (
        <p className="text-xs text-emerald-500">
          💚 Motor grátis da Cloudflare — cota diária compartilhada, sem chave de API
        </p>
      )}

      {detectedRatio && (
        <p className="text-xs text-muted-foreground">
          📐 Proporção <span className="text-primary font-medium">{detectedRatio}</span> detectada automaticamente pelo tipo de publicação
        </p>
      )}

      {isCarousel && (
        <p className="text-xs text-primary font-medium">
          🎠 Modo carrossel ativo — imagens serão geradas com estilo visual consistente
        </p>
      )}

      {/* Image preview / carousel */}
      {images.length > 0 ? (
        <div className="space-y-3">
          {/* Main preview */}
          <div className="relative">
            {/* A MÍDIA INTEIRA À VISTA. Antes a caixa tinha teto de altura e a
                mídia dentro dela ocupava a largura toda na proporção 9:16 — ficava
                mais alta que a caixa, e o que aparecia era uma fatia do meio.
                Agora a altura manda e a largura se ajusta. */}
            <div className="w-full overflow-hidden rounded-lg border border-border bg-black flex items-center justify-center">
              {previewFalhou ? (
                <p className="p-6 text-center text-xs text-muted-foreground">
                  O navegador não conseguiu mostrar esta prévia. O arquivo continua anexado e vai ser publicado normalmente.
                </p>
              ) : ehVideo(images[carouselIdx] || images[0]) ? (
                <video
                  key={images[carouselIdx] || images[0]}
                  src={images[carouselIdx] || images[0]}
                  controls
                  playsInline
                  preload="metadata"
                  onError={() => setPreviewFalhou(true)}
                  className="block max-h-[60vh] max-w-full w-auto object-contain"
                />
              ) : (
                <img
                  key={images[carouselIdx] || images[0]}
                  src={images[carouselIdx] || images[0]}
                  alt={`Preview ${carouselIdx + 1}`}
                  onError={() => setPreviewFalhou(true)}
                  className="block max-h-[60vh] max-w-full w-auto object-contain"
                />
              )}
            </div>

            {/* Close */}
            <button
              onClick={clearAll}
              className="absolute top-2 right-2 p-1 rounded-full bg-background/80 text-foreground hover:bg-destructive hover:text-destructive-foreground transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Regenerate single */}
            <button
              onClick={() => handleRegenerate(carouselIdx)}
              disabled={regeneratingIdx !== null}
              className="absolute top-2 left-2 p-1.5 rounded-full bg-background/80 text-foreground hover:bg-primary/20 transition-colors"
              title="Regenerar esta imagem"
            >
              {regeneratingIdx === carouselIdx ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
            </button>

            {/* Carousel navigation */}
            {images.length > 1 && (
              <>
                <button
                  onClick={() => setCarouselIdx((i) => Math.max(0, i - 1))}
                  disabled={carouselIdx === 0}
                  className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-background/80 text-foreground hover:bg-accent disabled:opacity-30 transition-colors"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  onClick={() => setCarouselIdx((i) => Math.min(images.length - 1, i + 1))}
                  disabled={carouselIdx === images.length - 1}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-background/80 text-foreground hover:bg-accent disabled:opacity-30 transition-colors"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Thumbnail strip */}
          {images.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {images.map((img, i) => (
                <button
                  key={i}
                  onClick={() => setCarouselIdx(i)}
                  className={cn(
                    "relative w-16 h-16 rounded-lg border-2 overflow-hidden shrink-0 transition-all",
                    carouselIdx === i ? "border-primary" : "border-border opacity-60 hover:opacity-100"
                  )}
                >
                  {ehVideo(img) ? (
                    <video src={img} preload="metadata" muted playsInline className="w-full h-full object-cover" />
                  ) : (
                    <img src={img} alt={`Thumb ${i + 1}`} className="w-full h-full object-cover" />
                  )}
                  {regeneratingIdx === i && (
                    <div className="absolute inset-0 bg-background/60 flex items-center justify-center">
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    </div>
                  )}
                  <span className="absolute bottom-0.5 right-1 text-[10px] font-bold text-foreground bg-background/70 rounded px-0.5">
                    {i + 1}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Counter */}
          {images.length > 1 && (
            <p className="text-xs text-muted-foreground text-center">
              {carouselIdx + 1} de {images.length} imagens
            </p>
          )}

          {/* Add more */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => fileRef.current?.click()}
            disabled={uploadingMulti}
            className="w-full gap-2"
          >
            {uploadingMulti ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            {uploadingMulti ? "Enviando..." : "Adicionar mais imagens"}
          </Button>

          <Button variant="outline" size="sm" className="w-full gap-2" onClick={() => setPickerOpen(true)}>
            <Images className="w-4 h-4" />
            Escolher da biblioteca
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploadingMulti}
            className="w-full py-10 border-2 border-dashed border-border rounded-lg flex flex-col items-center gap-2 text-muted-foreground hover:border-primary/40 hover:text-foreground transition-colors disabled:opacity-60"
          >
            {uploadingMulti ? <Loader2 className="w-8 h-8 animate-spin" /> : <Upload className="w-8 h-8" />}
            <span className="text-sm">{uploadingMulti ? "Enviando imagens..." : "Clique para enviar uma ou várias imagens/vídeo"}</span>
          </button>

          {/* A mídia que já está na biblioteca não precisa ser enviada de novo:
              o vídeo que o app gerou, ou que já subiu numa pasta, está lá
              hospedado. Sem este botão o caminho era sair da tela, baixar o
              arquivo e subir outra vez — o atrito que a biblioteca existe para
              tirar. */}
          <Button variant="outline" size="sm" className="w-full gap-2" onClick={() => setPickerOpen(true)}>
            <Images className="w-4 h-4" />
            Escolher da biblioteca
          </Button>
        </div>
      )}

      {/* Generate button */}
      <Button
        onClick={handleGenerate}
        disabled={generating || !content.trim()}
        variant="outline"
        className="w-full border-primary/30 text-primary hover:bg-primary/10"
      >
        {generating ? (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            Gerando {effectiveQuantity > 1 ? `${effectiveQuantity} imagens` : "imagem"}...
          </>
        ) : (
          <>
            <ImagePlus className="w-4 h-4 mr-2" />
            Gerar {effectiveQuantity > 1 ? `${effectiveQuantity} Imagens` : "Imagem"} com IA
          </>
        )}
      </Button>

      <MediaLibraryPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        accept={["image", "video"]}
        title="Escolher da biblioteca"
        onPick={(url) => {
          // Some com o arquivo local: a mídia da biblioteca já está hospedada,
          // e manter os dois faria a tela publicar um enquanto mostra o outro.
          onImageFileChange(null);
          onImagesChange([...images, url]);
        }}
      />
    </div>
  );
}
