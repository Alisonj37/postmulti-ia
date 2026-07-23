import { useState, useRef } from "react";
import {
  Video,
  Sparkles,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { invokeEdgeFunction, fetchApiKeysForEdge } from "@/services/edgeFunctionDebug";
import VideoActions from "@/components/VideoActions";
import KieAiTalkingSection from "@/components/KieAiTalkingSection";

const STYLES = [
  { value: "cartoon_2d", label: "Cartoon 2D", icon: "🎨" },
  { value: "3d_realistic", label: "3D Realista", icon: "🧊" },
  { value: "anime", label: "Anime", icon: "🌸" },
];

const EMOTIONS = [
  { value: "happy", label: "Feliz", icon: "😄" },
  { value: "angry", label: "Bravo", icon: "😠" },
  { value: "excited", label: "Animado", icon: "🤩" },
  { value: "funny", label: "Engraçado", icon: "😂" },
];

const LANGUAGES = [
  { value: "pt-BR", label: "Português BR", flag: "🇧🇷" },
  { value: "en-US", label: "Inglês", flag: "🇺🇸" },
  { value: "ht", label: "Créole Haïtien", flag: "🇭🇹" },
  { value: "es-ES", label: "Espanhol", flag: "🇪🇸" },
];

const DURATIONS = [
  { value: "15", label: "15s" },
  { value: "30", label: "30s" },
  { value: "60", label: "60s" },
];

export default function TalkingObjects() {
  const [objectDesc, setObjectDesc] = useState("");
  const [style, setStyle] = useState("cartoon_2d");
  const [emotion, setEmotion] = useState("happy");
  const [speechText, setSpeechText] = useState("");
  const [language, setLanguage] = useState("pt-BR");
  const [duration, setDuration] = useState("15");
  const [generating, setGenerating] = useState(false);
  const [generatingStep, setGeneratingStep] = useState("");
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const getStylePrompt = () => {
    const styleMap: Record<string, string> = {
      cartoon_2d: `${objectDesc}, cute cartoon character with face and arms, friendly expression, clean white background, professional 2D illustration, Pixar style, high quality, centered`,
      "3d_realistic": `${objectDesc} as a realistic 3D character with a face, photorealistic texture, natural lighting, white background, professional product render, high quality, centered, 4K`,
      anime: `${objectDesc} as anime character with face, Studio Ghibli style, soft colors, clean lines, white background, high quality, centered`,
    };
    const emotionMap: Record<string, string> = {
      happy: "happy, smiling, cheerful expression",
      angry: "angry, serious, intense expression",
      excited: "excited, energetic, enthusiastic",
      funny: "funny, laughing, playful expression",
    };
    const base = styleMap[style] || `${objectDesc}, high quality, centered`;
    const emotionSuffix = emotionMap[emotion] || "";
    return emotionSuffix ? `${base}, ${emotionSuffix}` : base;
  };

  const handleGenerate = async () => {
    if (!objectDesc.trim()) {
      toast.error("Descreva o objeto que deseja animar");
      return;
    }
    if (!speechText.trim()) {
      toast.error("Digite o texto que o objeto vai falar");
      return;
    }

    const { getApiKey } = await import("@/services/apiKeyService");
    const didKey = await getApiKey("did", "VITE_DID_API_KEY");
    if (!didKey) {
      toast.error("Configure sua chave D-ID em Configurações");
      return;
    }

    setGenerating(true);
    setVideoUrl(null);
    setImagePreview(null);

    try {
      // Step 1: Generate image
      setGeneratingStep("Gerando imagem do objeto...");
      const prompt = getStylePrompt();
      const apiKeys = await fetchApiKeysForEdge();

      const provider = apiKeys.openaiApiKey ? "openai" : "gemini";
      const { data: imgData, error: imgError } = await invokeEdgeFunction(
        "generate-image",
        {
          prompt,
          provider,
          modelId: provider === "openai" ? "dall-e-3" : "gemini-2.5-flash",
          quantity: 1,
          aspectRatio: "1:1",
          quality: "hd",
          imageSize: "1024x1024",
          imageStyle: "natural",
          ...apiKeys,
        }
      );

      if (imgError) {
        const errorMsg = typeof imgError === "object" && imgError !== null && "message" in imgError
          ? (imgError as { message: string }).message
          : "Falha ao gerar imagem. Verifique se as API Keys de IA estão configuradas em Configurações.";
        throw new Error(errorMsg);
      }

      const imageUrl = imgData?.imageUrl || imgData?.images?.[0];
      if (!imageUrl) {
        throw new Error("Nenhuma imagem foi retornada. Configure sua API Key de imagem (OpenAI ou Gemini) em Configurações.");
      }
      setImagePreview(imageUrl);

      // Step 2: Animate with D-ID
      setGeneratingStep("Animando objeto com lip sync...");
      const { data: vidData, error: vidError } = await invokeEdgeFunction(
        "animate-talking-object",
        {
          imageUrl,
          text: speechText,
          language,
          duration: parseInt(duration),
          didApiKey: didKey,
        }
      );

      if (vidError || !vidData?.videoUrl) {
        throw new Error(vidData?.error || "Falha ao animar objeto");
      }

      setVideoUrl(vidData.videoUrl);
      toast.success("Vídeo gerado com sucesso!");
    } catch (err) {
      console.error("Error generating talking object:", err);
      const msg = err instanceof Error ? err.message : "Erro ao gerar vídeo";
      if (msg.toLowerCase().includes("not configured") || msg.toLowerCase().includes("api_key")) {
        toast.error("Configure sua API Key de imagem em Configurações antes de gerar.");
      } else {
        toast.error(msg);
      }
    } finally {
      setGenerating(false);
      setGeneratingStep("");
    }
  };


  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Video className="w-6 h-6 text-primary" />
          Talking Objects
        </h1>
        <p className="text-muted-foreground text-sm">
          Crie vídeos de objetos animados que falam com lip sync
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Controls */}
        <div className="space-y-5">
          {/* Object description */}
          <div className="glass rounded-xl p-5 space-y-4">
            <div className="space-y-2">
              <Label className="text-foreground font-medium">
                Descreva o objeto
              </Label>
              <Input
                placeholder="Ex: banana animada feliz, abacaxi dançarino..."
                value={objectDesc}
                onChange={(e) => setObjectDesc(e.target.value)}
                className="bg-accent/30 border-border"
              />
            </div>

            {/* Style selector */}
            <div className="space-y-2">
              <Label className="text-foreground font-medium">Estilo</Label>
              <div className="grid grid-cols-3 gap-2">
                {STYLES.map((s) => (
                  <button
                    key={s.value}
                    onClick={() => setStyle(s.value)}
                    className={`flex flex-col items-center gap-1 p-3 rounded-lg border transition-all text-sm ${
                      style === s.value
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                    }`}
                  >
                    <span className="text-xl">{s.icon}</span>
                    <span className="text-xs font-medium">{s.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Emotion selector */}
            <div className="space-y-2">
              <Label className="text-foreground font-medium">Emoção</Label>
              <div className="grid grid-cols-4 gap-2">
                {EMOTIONS.map((e) => (
                  <button
                    key={e.value}
                    onClick={() => setEmotion(e.value)}
                    className={`flex flex-col items-center gap-1 p-3 rounded-lg border transition-all text-sm ${
                      emotion === e.value
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                    }`}
                  >
                    <span className="text-xl">{e.icon}</span>
                    <span className="text-xs font-medium">{e.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Speech & language */}
          <div className="glass rounded-xl p-5 space-y-4">
            <div className="space-y-2">
              <Label className="text-foreground font-medium">
                Texto que o objeto vai falar
              </Label>
              <Textarea
                placeholder="Digite aqui o que o objeto vai dizer..."
                value={speechText}
                onChange={(e) => setSpeechText(e.target.value)}
                className="bg-accent/30 border-border min-h-[100px] resize-none overflow-hidden"
                maxLength={3000}
                onInput={(e) => {
                  const target = e.target as HTMLTextAreaElement;
                  target.style.height = "auto";
                  target.style.height = target.scrollHeight + "px";
                }}
              />
              <p className="text-xs text-muted-foreground text-right">
                {speechText.length}/3000
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-foreground font-medium">Idioma da voz</Label>
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger className="bg-accent/30 border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LANGUAGES.map((l) => (
                      <SelectItem key={l.value} value={l.value}>
                        <span className="flex items-center gap-2">
                          <span>{l.flag}</span>
                          <span>{l.label}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-foreground font-medium">Duração</Label>
                <Select value={duration} onValueChange={setDuration}>
                  <SelectTrigger className="bg-accent/30 border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DURATIONS.map((d) => (
                      <SelectItem key={d.value} value={d.value}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Generate button */}
          <Button
            onClick={handleGenerate}
            disabled={generating || !objectDesc.trim() || !speechText.trim()}
            className="w-full h-12 text-base font-semibold bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {generating ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin" />
                {generatingStep}
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <Sparkles className="w-5 h-5" />
                Gerar Vídeo
              </span>
            )}
          </Button>
        </div>

        {/* Right: Preview + KIE.AI */}
        <div className="space-y-4">
          <div className="glass rounded-xl p-5 space-y-4">
            <h3 className="font-semibold text-foreground">Preview</h3>

            {!videoUrl && !imagePreview && !generating && (
              <div className="aspect-square rounded-lg bg-accent/20 border border-dashed border-border flex flex-col items-center justify-center text-muted-foreground">
                <Video className="w-12 h-12 mb-2 opacity-40" />
                <p className="text-sm">O preview aparecerá aqui</p>
              </div>
            )}

            {generating && !videoUrl && (
              <div className="aspect-square rounded-lg bg-accent/20 border border-border flex flex-col items-center justify-center">
                <div className="relative">
                  <Loader2 className="w-16 h-16 text-primary animate-spin" />
                  <Sparkles className="w-6 h-6 text-primary absolute top-0 right-0 animate-pulse" />
                </div>
                <p className="text-sm text-muted-foreground mt-4">
                  {generatingStep}
                </p>
              </div>
            )}

            {imagePreview && !videoUrl && !generating && (
              <div className="aspect-square rounded-lg overflow-hidden border border-border">
                <img
                  src={imagePreview}
                  alt="Generated object"
                  className="w-full h-full object-cover"
                />
                <p className="text-xs text-muted-foreground text-center mt-2">
                  Imagem gerada — aguardando animação
                </p>
              </div>
            )}

            {videoUrl && (
              <div className="space-y-3">
                <div className="aspect-square rounded-lg overflow-hidden border border-border bg-black">
                  <video
                    ref={videoRef}
                    src={videoUrl}
                    controls
                    className="w-full h-full object-contain"
                  />
                </div>

                <VideoActions videoUrl={videoUrl} />
              </div>
            )}
          </div>

          {/* KIE.AI Talking Section */}
          <KieAiTalkingSection />
        </div>
      </div>
    </div>
  );
}
