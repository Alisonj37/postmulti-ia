import { useState, useRef, useEffect } from "react";
import { Loader2, Download, AlertTriangle, Upload, Link as LinkIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { generateTalkingVideo, getTaskStatus, isKieConfigured, type TaskStatus } from "@/services/kieai";

type InputMode = "url" | "file";

export default function KieAiTalkingSection() {
  const [imageMode, setImageMode] = useState<InputMode>("url");
  const [audioMode, setAudioMode] = useState<InputMode>("url");
  const [imageUrl, setImageUrl] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [prompt, setPrompt] = useState("");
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

  const getImageUrl = (): string => {
    if (imageMode === "url") return imageUrl.trim();
    if (imageFile) return URL.createObjectURL(imageFile);
    return "";
  };

  const getAudioUrl = (): string => {
    if (audioMode === "url") return audioUrl.trim();
    if (audioFile) return URL.createObjectURL(audioFile);
    return "";
  };

  const hasImage = imageMode === "url" ? !!imageUrl.trim() : !!imageFile;
  const hasAudio = audioMode === "url" ? !!audioUrl.trim() : !!audioFile;

  const handleGenerate = async () => {
    const imgSrc = getImageUrl();
    const audSrc = getAudioUrl();

    if (!imgSrc) {
      toast.error("Adicione a imagem do personagem");
      return;
    }
    if (!audSrc) {
      toast.error("Adicione o áudio da fala");
      return;
    }

    setGenerating(true);
    setResultUrl(null);
    setError(null);
    setProgress(0);
    setStatus("pending");

    try {
      const result = await generateTalkingVideo({
        imageUrl: imgSrc,
        audioUrl: audSrc,
        prompt: prompt.trim() || undefined,
      });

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

  const ModeToggle = ({ mode, onChange, fileLabel, urlLabel }: { mode: InputMode; onChange: (m: InputMode) => void; fileLabel?: string; urlLabel?: string }) => (
    <div className="flex gap-1 mb-1.5">
      <button
        type="button"
        onClick={() => onChange("file")}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
          mode === "file" ? "bg-primary/10 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Upload className="w-3 h-3" /> {fileLabel || "Upload de arquivo"}
      </button>
      <button
        type="button"
        onClick={() => onChange("url")}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
          mode === "url" ? "bg-primary/10 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <LinkIcon className="w-3 h-3" /> {urlLabel || "Colar URL"}
      </button>
    </div>
  );

  return (
    <div className="glass rounded-xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <h3 className="font-semibold text-foreground">🎬 Gerar Talking Object com IA (Kie.ai)</h3>
      </div>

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
        <ModeToggle mode={imageMode} onChange={(m) => { setImageMode(m); setImageFile(null); setImageUrl(""); }} />
        {imageMode === "url" ? (
          <Input
            placeholder="Cole a URL da imagem (PNG/JPG)"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            className="bg-accent/30 border-border"
          />
        ) : (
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
        <Label className="text-foreground text-sm font-medium">Áudio da Fala (MP3/WAV)</Label>
        <ModeToggle mode={audioMode} onChange={(m) => { setAudioMode(m); setAudioFile(null); setAudioUrl(""); }} />
        {audioMode === "url" ? (
          <Input
            placeholder="Cole a URL do áudio"
            value={audioUrl}
            onChange={(e) => setAudioUrl(e.target.value)}
            className="bg-accent/30 border-border"
          />
        ) : (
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
        Powered by Kie.ai · InfiniteTalk API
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
          <a href={resultUrl} target="_blank" rel="noopener noreferrer" download>
            <Button variant="outline" className="w-full gap-2">
              <Download className="w-4 h-4" />
              ⬇️ Baixar Vídeo
            </Button>
          </a>
        </div>
      )}
    </div>
  );
}
