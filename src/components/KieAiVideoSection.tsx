import { useState, useEffect } from "react";
import { Film, Loader2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import {
  generateAIVideo,
  isKieConfigured,
  VIDEO_MODELS as MODELS,
  DEFAULT_VIDEO_MODEL,
  type VideoAspectRatio,
  type GenerationType,
} from "@/services/kieai";
import VideoActions from "@/components/VideoActions";
import { Link } from "react-router-dom";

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
  const [model, setModel] = useState<string>(DEFAULT_VIDEO_MODEL);
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>("16:9");
  const [duration, setDuration] = useState<5 | 10>(5);
  const [imageUrl, setImageUrl] = useState("");
  const [generating, setGenerating] = useState(false);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    isKieConfigured().then(setConfigured);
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

    try {
      // The server waits for the whole generation and returns the final URL.
      const url = await generateAIVideo({
        prompt: prompt.trim(),
        model,
        aspectRatio,
        duration,
        imageUrls: mode === "REFERENCE_2_VIDEO" && imageUrl.trim() ? [imageUrl.trim()] : undefined,
      });
      setResultUrl(url);
      toast.success("Vídeo gerado com sucesso!");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao gerar vídeo";
      setError(msg);
      toast.error(msg);
    } finally {
      setGenerating(false);
    }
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

      {/* Progress — Kie.ai doesn't report a percentage, so this is an
          indeterminate "still working" indicator rather than a fake bar. */}
      {generating && (
        <div className="glass rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Gerando o vídeo… isso costuma levar de 1 a 3 minutos. Mantenha esta aba aberta.</span>
          </div>
          <Progress value={undefined} className="h-2" />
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
