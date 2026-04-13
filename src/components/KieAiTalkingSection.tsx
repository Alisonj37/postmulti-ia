import { useState, useRef, useEffect } from "react";
import { Video, Loader2, Download, AlertTriangle, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { generateTalkingVideo, getTaskStatus, type TaskStatus } from "@/services/kieai";

export default function KieAiTalkingSection() {
  const [imageUrl, setImageUrl] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [prompt, setPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [status, setStatus] = useState<TaskStatus | null>(null);
  const [progress, setProgress] = useState(0);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => () => clearPolling(), []);

  const handleGenerate = async () => {
    if (!imageUrl.trim()) {
      toast.error("Adicione a URL da imagem do personagem");
      return;
    }
    if (!audioUrl.trim()) {
      toast.error("Adicione a URL do áudio");
      return;
    }

    setGenerating(true);
    setResultUrl(null);
    setError(null);
    setProgress(0);
    setStatus("pending");

    try {
      const result = await generateTalkingVideo({
        imageUrl: imageUrl.trim(),
        audioUrl: audioUrl.trim(),
        prompt: prompt.trim() || undefined,
      });

      setTaskId(result.taskId);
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
          setError("Falha ao gerar o vídeo. Tente novamente.");
          setGenerating(false);
          clearPolling();
        }
      } catch {
        // Continue polling on transient errors
      }
    }, 5000);
  };

  return (
    <div className="glass rounded-xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <h3 className="font-semibold text-foreground">Gerar Talking Object com IA</h3>
        <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-medium">
          Powered by Kie.ai
        </span>
      </div>

      {/* Image URL */}
      <div className="space-y-1.5">
        <Label className="text-foreground text-sm font-medium">Imagem do Personagem</Label>
        <Input
          placeholder="Cole a URL da imagem (PNG/JPG)"
          value={imageUrl}
          onChange={(e) => setImageUrl(e.target.value)}
          className="bg-accent/30 border-border"
        />
      </div>

      {/* Audio URL */}
      <div className="space-y-1.5">
        <Label className="text-foreground text-sm font-medium">Áudio da Fala (MP3/WAV)</Label>
        <Input
          placeholder="Cole a URL do áudio"
          value={audioUrl}
          onChange={(e) => setAudioUrl(e.target.value)}
          className="bg-accent/30 border-border"
        />
      </div>

      {/* Optional prompt */}
      <div className="space-y-1.5">
        <Label className="text-foreground text-sm font-medium">Descrição visual opcional</Label>
        <Textarea
          placeholder="Descreva movimentos ou expressões (opcional)"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className="bg-accent/30 border-border min-h-[60px] resize-none"
        />
      </div>

      {/* Generate Button */}
      <Button
        onClick={handleGenerate}
        disabled={generating || !imageUrl.trim() || !audioUrl.trim()}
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

      {/* Progress */}
      {generating && status && (
        <div className="space-y-2">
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
        <div className="space-y-3">
          <div className="aspect-square rounded-lg overflow-hidden border border-border bg-black">
            <video src={resultUrl} controls className="w-full h-full object-contain" />
          </div>
          <a href={resultUrl} target="_blank" rel="noopener noreferrer" download>
            <Button variant="outline" className="w-full gap-2">
              <Download className="w-4 h-4" />
              Baixar Vídeo
            </Button>
          </a>
        </div>
      )}
    </div>
  );
}
