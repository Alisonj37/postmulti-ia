import { useState, useRef, useEffect } from "react";
import { Film, Loader2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import {
  generateAIVideo,
  getTaskStatus,
  isKieConfigured,
  type VideoModel,
  type VideoAspectRatio,
  type GenerationType,
  type TaskStatus,
} from "@/services/kieai";
import VideoActions from "@/components/VideoActions";
import { Link } from "react-router-dom";

const MODELS: { value: VideoModel; label: string; desc: string }[] = [
  { value: "veo3", label: "Veo 3.1", desc: "Alta qualidade, áudio sincronizado" },
  { value: "veo3_fast", label: "Veo 3.1 Fast", desc: "Geração rápida e econômica" },
  { value: "veo3_lite", label: "Veo 3.1 Lite", desc: "Mais leve e barato" },
];

const ASPECT_RATIOS: { value: VideoAspectRatio; label: string }[] = [
  { value: "16:9", label: "16:9 (Landscape)" },
  { value: "9:16", label: "9:16 (Vertical)" },
  { value: "auto", label: "Auto" },
];

const DURATIONS: { value: 5 | 10; label: string }[] = [
  { value: 5, label: "5 segundos" },
  { value: 10, label: "10 segundos" },
];

export default function KieAiVideoSection() {
  const [mode, setMode] = useState<GenerationType>("TEXT_2_VIDEO");
  const [model, setModel] = useState<VideoModel>("veo3");
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>("16:9");
  const [duration, setDuration] = useState<5 | 10>(5);
  const [imageUrl, setImageUrl] = useState("");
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

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      toast.error("Digite o prompt do vídeo");
      return;
    }
    if (mode === "REFERENCE_2_VIDEO" && !imageUrl.trim()) {
      toast.error("Adicione a URL da imagem de referência");
      return;
    }

    setGenerating(true);
    setResultUrl(null);
    setError(null);
    setProgress(0);
    setStatus("pending");

    try {
      const result = await generateAIVideo({
        prompt: prompt.trim(),
        model,
        aspectRatio,
        duration,
        generationType: mode,
        imageUrls: mode === "REFERENCE_2_VIDEO" && imageUrl.trim() ? [imageUrl.trim()] : undefined,
      });

      startPolling(result.taskId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao gerar vídeo";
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
        const task = await getTaskStatus(id, "veo");
        setStatus(task.status);
        setProgress(task.progress ?? 0);

        if (task.status === "completed" && task.resultUrl) {
          setResultUrl(task.resultUrl);
          setGenerating(false);
          clearPolling();
          toast.success("Vídeo gerado com sucesso!");
        } else if (task.status === "failed") {
          setError("Falha ao gerar o vídeo. Tente novamente.");
          setGenerating(false);
          clearPolling();
        }
      } catch {
        // continue polling
      }
    }, 5000);
  };

  return (
    <div className="space-y-5">
      {configured === false && (
        <div className="flex items-center gap-2 text-sm text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 rounded-lg px-3 py-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            ⚠️ Configure sua chave Kie.ai em{" "}
            <Link to="/settings" className="underline text-primary">Configurações</Link>
            {" "}para gerar vídeos com IA.
          </span>
        </div>
      )}

      {/* Mode selector */}
      <div className="glass rounded-xl p-5 space-y-4">
        <Label className="text-foreground font-medium">Modo de Geração</Label>
        <div className="grid grid-cols-2 gap-2">
          {(["TEXT_2_VIDEO", "REFERENCE_2_VIDEO"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`p-3 rounded-lg border text-sm font-medium transition-all ${
                mode === m
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
              }`}
            >
              {m === "TEXT_2_VIDEO" ? "Texto para Vídeo" : "Imagem para Vídeo"}
            </button>
          ))}
        </div>
      </div>

      {/* Model selector */}
      <div className="glass rounded-xl p-5 space-y-4">
        <Label className="text-foreground font-medium">Modelo de IA</Label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {MODELS.map((m) => (
            <button
              key={m.value}
              onClick={() => setModel(m.value)}
              className={`flex flex-col items-start gap-1 p-3 rounded-lg border transition-all text-left ${
                model === m.value
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
              }`}
            >
              <span className="text-sm font-medium">{m.label}</span>
              <span className="text-xs opacity-70">{m.desc}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Prompt + Image ref */}
      <div className="glass rounded-xl p-5 space-y-4">
        <div className="space-y-1.5">
          <Label className="text-foreground font-medium">Prompt</Label>
          <Textarea
            placeholder="Descreva o vídeo que deseja criar..."
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="bg-accent/30 border-border min-h-[100px] resize-none"
          />
        </div>

        {mode === "REFERENCE_2_VIDEO" && (
          <div className="space-y-1.5">
            <Label className="text-foreground font-medium">URL da Imagem de Referência</Label>
            <Input
              placeholder="Cole a URL da imagem"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              className="bg-accent/30 border-border"
            />
          </div>
        )}
      </div>

      {/* Settings */}
      <div className="glass rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label className="text-foreground font-medium">Aspect Ratio</Label>
            <div className="flex flex-col gap-1.5">
              {ASPECT_RATIOS.map((ar) => (
                <button
                  key={ar.value}
                  onClick={() => setAspectRatio(ar.value)}
                  className={`px-3 py-2 rounded-lg border text-xs font-medium transition-all ${
                    aspectRatio === ar.value
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                  }`}
                >
                  {ar.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-foreground font-medium">Duração</Label>
            <div className="flex flex-col gap-1.5">
              {DURATIONS.map((d) => (
                <button
                  key={d.value}
                  onClick={() => setDuration(d.value)}
                  className={`px-3 py-2 rounded-lg border text-xs font-medium transition-all ${
                    duration === d.value
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Generate button */}
      <Button
        onClick={handleGenerate}
        disabled={generating || !prompt.trim() || configured === false}
        className="w-full h-12 text-base font-semibold bg-primary text-primary-foreground hover:bg-primary/90"
      >
        {generating ? (
          <span className="flex items-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin" />
            Gerando...
          </span>
        ) : (
          <span className="flex items-center gap-2">
            🎬 Gerar Vídeo com IA
          </span>
        )}
      </Button>

      {/* Progress */}
      {generating && status && (
        <div className="glass rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {status === "pending" ? "Na fila..." : status === "processing" ? "Processando..." : ""}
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
        <div className="glass rounded-xl p-5 space-y-3">
          <h3 className="font-semibold text-foreground">Resultado</h3>
          <div className={`rounded-lg overflow-hidden border border-border bg-black ${
            aspectRatio === "9:16" ? "aspect-[9/16] max-h-[500px]" : aspectRatio === "16:9" ? "aspect-video" : "aspect-video"
          }`}>
            <video src={resultUrl} controls className="w-full h-full object-contain" />
          </div>
          <VideoActions videoUrl={resultUrl} />
        </div>
      )}
    </div>
  );
}
