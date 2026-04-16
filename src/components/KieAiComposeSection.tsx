import { useState, useRef, useEffect } from "react";
import { Image, Film, Loader2, Download, AlertTriangle, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { toast } from "sonner";
import {
  generateAIImage,
  generateAIVideo,
  getTaskStatus,
  isKieConfigured,
  type ImageModel,
  type ImageAspectRatio,
  type VideoModel,
  type VideoAspectRatio,
  type TaskStatus,
} from "@/services/kieai";
import { Link } from "react-router-dom";

interface KieAiComposeSectionProps {
  activePlatformKeys: string[];
  postTypes: Record<string, string>;
  onMediaReady: (url: string) => void;
}

const IMAGE_MODELS: { value: ImageModel; label: string; desc: string }[] = [
  { value: "4o-image", label: "GPT-4o Image", desc: "Imagens realistas com texto" },
  { value: "flux-kontext", label: "Flux Kontext", desc: "Edição de imagem existente" },
  { value: "nano-banana", label: "Nano Banana", desc: "Consistência de personagem" },
];

const VIDEO_MODELS: { value: VideoModel; label: string; desc: string }[] = [
  { value: "veo3", label: "Veo 3.1 Quality", desc: "Alta qualidade" },
  { value: "veo3_fast", label: "Veo 3.1 Fast", desc: "Rápido e econômico" },
  { value: "runway_aleph", label: "Runway Aleph", desc: "Controle de câmera" },
];

function getAspectRatioForPlatform(platforms: string[], postTypes: Record<string, string>): { image: ImageAspectRatio; video: VideoAspectRatio } {
  // Check post types for story/reel/tiktok
  const hasVertical = platforms.some((p) => {
    const type = postTypes[p];
    return type === "story" || type === "reel" || p === "tiktok";
  });
  const hasYoutube = platforms.includes("youtube");

  if (hasVertical) return { image: "9:16", video: "9:16" };
  if (hasYoutube) return { image: "16:9", video: "16:9" };
  return { image: "1:1", video: "16:9" };
}

export default function KieAiComposeSection({ activePlatformKeys, postTypes, onMediaReady }: KieAiComposeSectionProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("image");
  const [configured, setConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    isKieConfigured().then(setConfigured);
  }, []);

  // Image state
  const [imgModel, setImgModel] = useState<ImageModel>("4o-image");
  const [imgPrompt, setImgPrompt] = useState("");
  const [imgInputUrl, setImgInputUrl] = useState("");
  const [imgGenerating, setImgGenerating] = useState(false);
  const [imgStatus, setImgStatus] = useState<TaskStatus | null>(null);
  const [imgProgress, setImgProgress] = useState(0);
  const [imgResult, setImgResult] = useState<string | null>(null);
  const [imgError, setImgError] = useState<string | null>(null);

  // Video state
  const [vidModel, setVidModel] = useState<VideoModel>("veo3");
  const [vidPrompt, setVidPrompt] = useState("");
  const [vidImageUrl, setVidImageUrl] = useState("");
  const [vidGenerating, setVidGenerating] = useState(false);
  const [vidStatus, setVidStatus] = useState<TaskStatus | null>(null);
  const [vidProgress, setVidProgress] = useState(0);
  const [vidResult, setVidResult] = useState<string | null>(null);
  const [vidError, setVidError] = useState<string | null>(null);

  const imgPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const vidPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearImgPoll = () => { if (imgPollRef.current) { clearInterval(imgPollRef.current); imgPollRef.current = null; } };
  const clearVidPoll = () => { if (vidPollRef.current) { clearInterval(vidPollRef.current); vidPollRef.current = null; } };

  useEffect(() => () => { clearImgPoll(); clearVidPoll(); }, []);

  const ratios = getAspectRatioForPlatform(activePlatformKeys, postTypes);

  // Image generation
  const handleImageGenerate = async () => {
    if (!imgPrompt.trim()) { toast.error("Digite o prompt da imagem"); return; }
    setImgGenerating(true);
    setImgResult(null);
    setImgError(null);
    setImgProgress(0);
    setImgStatus("pending");

    try {
      const result = await generateAIImage({
        model: imgModel,
        prompt: imgPrompt.trim(),
        aspectRatio: ratios.image,
        inputImage: (imgModel !== "4o-image" && imgInputUrl.trim()) ? imgInputUrl.trim() : undefined,
      });
      startImgPoll(result.taskId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao gerar imagem";
      setImgError(msg);
      toast.error(msg);
      setImgGenerating(false);
      setImgStatus(null);
    }
  };

  const startImgPoll = (id: string) => {
    clearImgPoll();
    imgPollRef.current = setInterval(async () => {
      try {
        const task = await getTaskStatus(id, "image");
        setImgStatus(task.status);
        setImgProgress(task.progress ?? 0);
        if (task.status === "completed" && task.resultUrl) {
          setImgResult(task.resultUrl);
          setImgGenerating(false);
          clearImgPoll();
          toast.success("Imagem gerada!");
        } else if (task.status === "failed") {
          setImgError("Falha ao gerar imagem.");
          setImgGenerating(false);
          clearImgPoll();
        }
      } catch { /* continue */ }
    }, 5000);
  };

  // Video generation
  const handleVideoGenerate = async () => {
    if (!vidPrompt.trim()) { toast.error("Digite o prompt do vídeo"); return; }
    setVidGenerating(true);
    setVidResult(null);
    setVidError(null);
    setVidProgress(0);
    setVidStatus("pending");

    try {
      const result = await generateAIVideo({
        prompt: vidPrompt.trim(),
        model: vidModel,
        aspectRatio: ratios.video,
        generationType: vidImageUrl.trim() ? "REFERENCE_2_VIDEO" : "TEXT_2_VIDEO",
        imageUrls: vidImageUrl.trim() ? [vidImageUrl.trim()] : undefined,
      });
      startVidPoll(result.taskId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao gerar vídeo";
      setVidError(msg);
      toast.error(msg);
      setVidGenerating(false);
      setVidStatus(null);
    }
  };

  const startVidPoll = (id: string) => {
    clearVidPoll();
    vidPollRef.current = setInterval(async () => {
      try {
        const task = await getTaskStatus(id, "veo");
        setVidStatus(task.status);
        setVidProgress(task.progress ?? 0);
        if (task.status === "completed" && task.resultUrl) {
          setVidResult(task.resultUrl);
          setVidGenerating(false);
          clearVidPoll();
          toast.success("Vídeo gerado!");
        } else if (task.status === "failed") {
          setVidError("Falha ao gerar vídeo.");
          setVidGenerating(false);
          clearVidPoll();
        }
      } catch { /* continue */ }
    }, 5000);
  };

  const handleUseMedia = (url: string) => {
    onMediaReady(url);
    setOpen(false);
    toast.success("✅ Mídia adicionada ao post");
  };

  const needsInputImage = imgModel === "flux-kontext" || imgModel === "nano-banana";

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <button className="w-full glass rounded-xl p-4 flex items-center justify-between hover:bg-accent/30 transition-colors">
          <div className="flex items-center gap-2">
            <span className="text-primary">✨</span>
            <span className="font-medium text-foreground text-sm">Gerar Conteúdo com IA (Kie.ai)</span>
          </div>
          <span className="text-muted-foreground text-xs">{open ? "▲" : "▼"}</span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="glass rounded-b-xl p-5 -mt-2 space-y-4">
          {configured === false && (
            <div className="flex items-center gap-2 text-sm text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 rounded-lg px-3 py-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                ⚠️ Configure sua chave Kie.ai em{" "}
                <Link to="/settings" className="underline text-primary">Configurações</Link>
                {" "}para usar esta funcionalidade.
              </span>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Aspect ratio automático: <span className="text-primary font-medium">{ratios.image}</span> baseado na plataforma
          </p>

          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="w-full">
              <TabsTrigger value="image" className="flex-1 gap-1">
                <Image className="w-3.5 h-3.5" /> Gerar Imagem
              </TabsTrigger>
              <TabsTrigger value="video" className="flex-1 gap-1">
                <Film className="w-3.5 h-3.5" /> Gerar Vídeo
              </TabsTrigger>
            </TabsList>

            {/* IMAGE TAB */}
            <TabsContent value="image" className="space-y-4 mt-4">
              {/* Model selector */}
              <div className="space-y-2">
                <Label className="text-sm font-medium text-foreground">Modelo</Label>
                <div className="grid grid-cols-3 gap-2">
                  {IMAGE_MODELS.map((m) => (
                    <button
                      key={m.value}
                      onClick={() => setImgModel(m.value)}
                      className={`p-2 rounded-lg border text-left transition-all ${
                        imgModel === m.value
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                      }`}
                    >
                      <p className="text-xs font-medium">{m.label}</p>
                      <p className="text-[10px] opacity-70">{m.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium text-foreground">Prompt de geração</Label>
                <Textarea
                  placeholder="Descreva a imagem que deseja criar..."
                  value={imgPrompt}
                  onChange={(e) => setImgPrompt(e.target.value)}
                  className="bg-accent/30 border-border min-h-[80px] resize-none"
                />
              </div>

              {needsInputImage && (
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-foreground">Imagem base (opcional)</Label>
                  <Input
                    placeholder="URL da imagem base"
                    value={imgInputUrl}
                    onChange={(e) => setImgInputUrl(e.target.value)}
                    className="bg-accent/30 border-border"
                  />
                </div>
              )}

              <Button
                onClick={handleImageGenerate}
                disabled={imgGenerating || !imgPrompt.trim() || configured === false}
                className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {imgGenerating ? (
                  <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Gerando...</span>
                ) : (
                  <span className="flex items-center gap-2">🖼️ Gerar Imagem</span>
                )}
              </Button>

              {imgGenerating && imgStatus && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{imgStatus === "pending" ? "Na fila..." : "Processando..."}</span>
                    <span>{Math.round(imgProgress)}%</span>
                  </div>
                  <Progress value={imgProgress} className="h-1.5" />
                </div>
              )}

              {imgError && (
                <div className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 rounded-lg px-3 py-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{imgError}</span>
                </div>
              )}

              {imgResult && (
                <div className="space-y-2">
                  <div className="rounded-lg overflow-hidden border border-border">
                    <img src={imgResult} alt="Generated" className="w-full" />
                  </div>
                  <Button onClick={() => handleUseMedia(imgResult)} className="w-full gap-2 bg-accent text-foreground hover:bg-accent/80">
                    <Check className="w-4 h-4" /> Usar esta imagem no post
                  </Button>
                </div>
              )}
            </TabsContent>

            {/* VIDEO TAB */}
            <TabsContent value="video" className="space-y-4 mt-4">
              <div className="space-y-2">
                <Label className="text-sm font-medium text-foreground">Modelo</Label>
                <div className="grid grid-cols-3 gap-2">
                  {VIDEO_MODELS.map((m) => (
                    <button
                      key={m.value}
                      onClick={() => setVidModel(m.value)}
                      className={`p-2 rounded-lg border text-left transition-all ${
                        vidModel === m.value
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                      }`}
                    >
                      <p className="text-xs font-medium">{m.label}</p>
                      <p className="text-[10px] opacity-70">{m.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium text-foreground">Prompt</Label>
                <Textarea
                  placeholder="Descreva o vídeo..."
                  value={vidPrompt}
                  onChange={(e) => setVidPrompt(e.target.value)}
                  className="bg-accent/30 border-border min-h-[80px] resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-sm font-medium text-foreground">Imagem de referência (opcional)</Label>
                <Input
                  placeholder="URL da imagem"
                  value={vidImageUrl}
                  onChange={(e) => setVidImageUrl(e.target.value)}
                  className="bg-accent/30 border-border"
                />
              </div>

              <Button
                onClick={handleVideoGenerate}
                disabled={vidGenerating || !vidPrompt.trim() || configured === false}
                className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {vidGenerating ? (
                  <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Gerando...</span>
                ) : (
                  <span className="flex items-center gap-2">🎬 Gerar Vídeo</span>
                )}
              </Button>

              {vidGenerating && vidStatus && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{vidStatus === "pending" ? "Na fila..." : "Processando..."}</span>
                    <span>{Math.round(vidProgress)}%</span>
                  </div>
                  <Progress value={vidProgress} className="h-1.5" />
                </div>
              )}

              {vidError && (
                <div className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 rounded-lg px-3 py-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{vidError}</span>
                </div>
              )}

              {vidResult && (
                <div className="space-y-2">
                  <div className="rounded-lg overflow-hidden border border-border bg-black aspect-video">
                    <video src={vidResult} controls className="w-full h-full object-contain" />
                  </div>
                  <Button onClick={() => handleUseMedia(vidResult)} className="w-full gap-2 bg-accent text-foreground hover:bg-accent/80">
                    <Check className="w-4 h-4" /> Usar este vídeo no post
                  </Button>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
