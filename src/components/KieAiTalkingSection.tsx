import { useState, useRef, useEffect } from "react";
import { Loader2, AlertTriangle, Upload, Link as LinkIcon, Sparkles, ImagePlus, Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { generateTalkingVideo, getTaskStatus, isKieConfigured, type TaskStatus } from "@/services/kieai";
import { invokeEdgeFunction, fetchApiKeysForEdge } from "@/services/edgeFunctionDebug";
import { apiFetch } from "@/lib/apiClient";
import { uploadMedia } from "@/services/lateService";
import { dataUrlToBlob } from "@/lib/dataUrl";
import VideoActions from "@/components/VideoActions";

type InputMode = "url" | "file" | "ai";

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

function getStylePrompt(objectDesc: string, style: string, emotion: string): string {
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
}

/** Turn a data: URI or already-hosted URL into a real, publicly reachable HTTPS URL — Kie.ai's servers need to be able to fetch it themselves. */
async function ensureHostedUrl(url: string, filenameHint: string): Promise<string> {
  if (!url.startsWith("data:")) return url;
  const blob = dataUrlToBlob(url);
  const file = new File([blob], filenameHint, { type: blob.type || "image/png" });
  return uploadMedia(file);
}

export default function KieAiTalkingSection() {
  const [imageMode, setImageMode] = useState<InputMode>("ai");
  const [audioMode, setAudioMode] = useState<InputMode>("ai");
  const [imageUrl, setImageUrl] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [prompt, setPrompt] = useState("");

  // AI character image
  const [objectDesc, setObjectDesc] = useState("");
  const [style, setStyle] = useState("cartoon_2d");
  const [emotion, setEmotion] = useState("happy");
  const [generatingImage, setGeneratingImage] = useState(false);
  const [aiImageUrl, setAiImageUrl] = useState<string | null>(null);

  // AI speech (text-to-speech)
  const [speechText, setSpeechText] = useState("");
  const [generatingAudio, setGeneratingAudio] = useState(false);
  const [aiAudioUrl, setAiAudioUrl] = useState<string | null>(null);

  const [generating, setGenerating] = useState(false);
  const [status, setStatus] = useState<TaskStatus | null>(null);
  const [progress, setProgress] = useState(0);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => {
    isKieConfigured().then(setConfigured);
    return () => clearPolling();
  }, []);

  const hasImage = imageMode === "url" ? !!imageUrl.trim() : imageMode === "file" ? !!imageFile : !!aiImageUrl;
  const hasAudio = audioMode === "url" ? !!audioUrl.trim() : audioMode === "file" ? !!audioFile : !!aiAudioUrl;

  const handleGenerateImage = async () => {
    if (!objectDesc.trim()) {
      toast.error("Descreva o personagem/objeto que deseja animar");
      return;
    }
    setGeneratingImage(true);
    setAiImageUrl(null);
    try {
      const apiKeys = await fetchApiKeysForEdge();
      const provider = apiKeys.openaiApiKey ? "openai" : "gemini";
      const { data, error: err } = await invokeEdgeFunction("generate-image", {
        prompt: getStylePrompt(objectDesc, style, emotion),
        provider,
        modelId: provider === "openai" ? "gpt-4.1-mini" : "gemini-2.5-flash",
        quantity: 1,
        aspectRatio: "1:1",
        quality: "hd",
        ...apiKeys,
      });
      if (err) throw new Error(typeof err === "object" && err !== null && "message" in err ? String((err as { message: unknown }).message) : "Falha ao gerar imagem");
      const raw = data?.imageUrl || data?.images?.[0];
      if (!raw) throw new Error("Nenhuma imagem foi retornada. Configure sua API Key de imagem (OpenAI ou Gemini) em Configurações.");
      const hosted = await ensureHostedUrl(raw, `talking-object-${Date.now()}.png`);
      setAiImageUrl(hosted);
      toast.success("Imagem do personagem gerada! 🎨");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar imagem");
    } finally {
      setGeneratingImage(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (!speechText.trim()) {
      toast.error("Digite o texto que o personagem vai falar");
      return;
    }
    setGeneratingAudio(true);
    setAiAudioUrl(null);
    try {
      const apiKeys = await fetchApiKeysForEdge();
      if (!apiKeys.openaiApiKey) {
        throw new Error("Configure sua chave OpenAI em Configurações para gerar a narração.");
      }
      const res = await apiFetch("/api/text-to-speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: speechText.trim(), emotion, openaiApiKey: apiKeys.openaiApiKey }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || `Erro ao gerar áudio (${res.status})`);
      }
      const blob = await res.blob();
      const file = new File([blob], `talking-object-speech-${Date.now()}.mp3`, { type: "audio/mpeg" });
      const hosted = await uploadMedia(file);
      setAiAudioUrl(hosted);
      toast.success("Narração gerada! 🎙️");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar áudio");
    } finally {
      setGeneratingAudio(false);
    }
  };

  const handleGenerate = async () => {
    if (!hasImage) {
      toast.error("Adicione a imagem do personagem");
      return;
    }
    if (!hasAudio) {
      toast.error("Adicione o áudio da fala");
      return;
    }

    setGenerating(true);
    setResultUrl(null);
    setError(null);
    setProgress(0);
    setStatus("pending");

    try {
      const imgSrc =
        imageMode === "url" ? imageUrl.trim() : imageMode === "ai" ? aiImageUrl! : await uploadMedia(imageFile!);
      const audSrc =
        audioMode === "url" ? audioUrl.trim() : audioMode === "ai" ? aiAudioUrl! : await uploadMedia(audioFile!);

      const result = await generateTalkingVideo({ imageUrl: imgSrc, audioUrl: audSrc, prompt: prompt.trim() || undefined });
      startPolling(result.taskId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao gerar talking video";
      setError(msg);
      toast.error(msg);
      setGenerating(false);
      setStatus(null);
    }
  };

  const startPolling = (id: string) => {
    clearPolling();
    pollRef.current = setInterval(async () => {
      try {
        const task = await getTaskStatus(id, "talking");
        setStatus(task.status);
        setProgress(task.progress ?? 0);

        if (task.status === "completed" && task.resultUrl) {
          setResultUrl(task.resultUrl);
          setGenerating(false);
          clearPolling();
          toast.success("Talking video gerado com sucesso!");
        } else if (task.status === "failed") {
          setError("❌ Falha ao gerar o vídeo. Verifique sua chave Kie.ai e tente novamente.");
          setGenerating(false);
          clearPolling();
        }
      } catch {
        // Continue polling on transient errors
      }
    }, 5000);
  };

  const ModeToggle = ({ mode, onChange }: { mode: InputMode; onChange: (m: InputMode) => void }) => (
    <div className="flex gap-1 mb-1.5">
      <button
        type="button"
        onClick={() => onChange("ai")}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
          mode === "ai" ? "bg-primary/10 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Sparkles className="w-3 h-3" /> Gerar com IA
      </button>
      <button
        type="button"
        onClick={() => onChange("file")}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
          mode === "file" ? "bg-primary/10 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Upload className="w-3 h-3" /> Upload
      </button>
      <button
        type="button"
        onClick={() => onChange("url")}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
          mode === "url" ? "bg-primary/10 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <LinkIcon className="w-3 h-3" /> Colar URL
      </button>
    </div>
  );

  return (
    <div className="glass rounded-xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <h3 className="font-semibold text-foreground">🎬 Talking Objects</h3>
      </div>
      <p className="text-xs text-muted-foreground -mt-3">
        Crie vídeos de personagens/objetos animados que falam com lip sync — descreva o personagem e o texto, ou traga sua própria imagem e áudio.
      </p>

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

      {/* Image input */}
      <div className="space-y-1">
        <Label className="text-foreground text-sm font-medium">Imagem do Personagem</Label>
        <ModeToggle mode={imageMode} onChange={setImageMode} />

        {imageMode === "ai" && (
          <div className="space-y-3 rounded-lg border border-border bg-accent/10 p-3">
            <Input
              placeholder="Ex: banana animada feliz, abacaxi dançarino..."
              value={objectDesc}
              onChange={(e) => setObjectDesc(e.target.value)}
              className="bg-accent/30 border-border"
            />
            <div className="grid grid-cols-3 gap-2">
              {STYLES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => setStyle(s.value)}
                  className={`flex flex-col items-center gap-1 p-2 rounded-lg border text-xs transition-all ${
                    style === s.value ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:border-primary/50"
                  }`}
                >
                  <span>{s.icon}</span>
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {EMOTIONS.map((e) => (
                <button
                  key={e.value}
                  type="button"
                  onClick={() => setEmotion(e.value)}
                  className={`flex flex-col items-center gap-1 p-2 rounded-lg border text-xs transition-all ${
                    emotion === e.value ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:border-primary/50"
                  }`}
                >
                  <span>{e.icon}</span>
                  <span>{e.label}</span>
                </button>
              ))}
            </div>
            <Button
              type="button"
              onClick={handleGenerateImage}
              disabled={generatingImage || !objectDesc.trim()}
              variant="outline"
              className="w-full gap-2 border-primary/30 text-primary hover:bg-primary/10"
            >
              {generatingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
              {generatingImage ? "Gerando imagem..." : "Gerar Imagem"}
            </Button>
            {aiImageUrl && (
              <img src={aiImageUrl} alt="Personagem gerado" className="w-full max-h-48 object-contain rounded-lg border border-border" />
            )}
          </div>
        )}
        {imageMode === "url" && (
          <Input
            placeholder="Cole a URL da imagem (PNG/JPG)"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            className="bg-accent/30 border-border"
          />
        )}
        {imageMode === "file" && (
          <Input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setImageFile(e.target.files?.[0] || null)}
            className="bg-accent/30 border-border"
          />
        )}
      </div>

      {/* Audio input */}
      <div className="space-y-1">
        <Label className="text-foreground text-sm font-medium">Áudio da Fala</Label>
        <ModeToggle mode={audioMode} onChange={setAudioMode} />

        {audioMode === "ai" && (
          <div className="space-y-2 rounded-lg border border-border bg-accent/10 p-3">
            <Textarea
              placeholder="Digite aqui o que o personagem vai dizer..."
              value={speechText}
              onChange={(e) => setSpeechText(e.target.value)}
              className="bg-accent/30 border-border min-h-[80px] resize-none"
              maxLength={3000}
            />
            <p className="text-[11px] text-muted-foreground">
              A narração sai automaticamente no mesmo idioma do texto digitado. A emoção escolhida acima também influencia o tom da voz.
            </p>
            <Button
              type="button"
              onClick={handleGenerateAudio}
              disabled={generatingAudio || !speechText.trim()}
              variant="outline"
              className="w-full gap-2 border-primary/30 text-primary hover:bg-primary/10"
            >
              {generatingAudio ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
              {generatingAudio ? "Gerando narração..." : "Gerar Narração"}
            </Button>
            {aiAudioUrl && <audio src={aiAudioUrl} controls className="w-full h-10" />}
          </div>
        )}
        {audioMode === "url" && (
          <Input
            placeholder="Cole a URL do áudio"
            value={audioUrl}
            onChange={(e) => setAudioUrl(e.target.value)}
            className="bg-accent/30 border-border"
          />
        )}
        {audioMode === "file" && (
          <Input
            type="file"
            accept="audio/mpeg,audio/wav,audio/mp3"
            onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
            className="bg-accent/30 border-border"
          />
        )}
      </div>

      {/* Optional prompt */}
      <div className="space-y-1.5">
        <Label className="text-foreground text-sm font-medium">Descrição visual opcional</Label>
        <Textarea
          placeholder="Ex: personagem sorrindo, olhando para câmera..."
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className="bg-accent/30 border-border min-h-[60px] resize-none"
        />
      </div>

      {/* Generate Button */}
      <Button
        onClick={handleGenerate}
        disabled={generating || !hasImage || !hasAudio || configured === false}
        className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
      >
        {generating ? (
          <span className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Gerando...
          </span>
        ) : (
          <span className="flex items-center gap-2">
            🎬 Gerar Talking Video
          </span>
        )}
      </Button>

      <p className="text-[10px] text-muted-foreground text-center">
        Powered by Kie.ai · InfiniteTalk API {speechText || aiAudioUrl || objectDesc || aiImageUrl ? "+ OpenAI (imagem/narração)" : ""}
      </p>

      {/* Progress */}
      {generating && status && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {status === "pending" ? "Na fila..." : status === "processing" ? "Gerando talking video..." : ""}
            </span>
            <span>{Math.round(progress)}%</span>
          </div>
          <Progress value={progress} className="h-2" />
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Result */}
      {resultUrl && (
        <div className="space-y-3">
          <div className="aspect-square rounded-lg overflow-hidden border border-border bg-black">
            <video src={resultUrl} controls className="w-full h-full object-contain" />
          </div>
          <VideoActions videoUrl={resultUrl} />
        </div>
      )}
    </div>
  );
}
