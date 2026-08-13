import { useState, useRef } from "react";
import {
  Film,
  Sparkles,
  Loader2,
  Clock,
  Globe,
  Palette,
  MonitorPlay,
  LayoutTemplate,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { invokeEdgeFunction } from "@/services/edgeFunctionDebug";
import { Textarea } from "@/components/ui/textarea";
import ViralTemplatesDialog, { type ViralTemplate } from "@/components/ViralTemplatesDialog";
import VideoActions from "@/components/VideoActions";
import KieAiVideoSection from "@/components/KieAiVideoSection";
import { VEO_MAX_REFERENCE_IMAGES } from "../../cf-shared/kieai";

const VIDEO_STYLES = [
  { value: "educational", label: "Educativo", icon: "📚", desc: "Informativo e didático" },
  { value: "entertainment", label: "Entretenimento", icon: "🎬", desc: "Divertido e engajante" },
  { value: "sales", label: "Vendas", icon: "💰", desc: "Persuasivo e comercial" },
  { value: "motivational", label: "Motivacional", icon: "🔥", desc: "Inspirador e energético" },
  { value: "kids", label: "Infantil", icon: "🧸", desc: "Lúdico e colorido" },
  { value: "cartoon", label: "Desenho Animado", icon: "🎨", desc: "Animação estilizada" },
];

const FORMATS = [
  { value: "16:9", label: "YouTube (16:9)", icon: "🖥️" },
  { value: "9:16", label: "TikTok / Reels (9:16)", icon: "📱" },
  { value: "1:1", label: "Instagram Feed (1:1)", icon: "📸" },
];

const DURATIONS = [
  { value: "30", label: "30 segundos" },
  { value: "60", label: "1 minuto" },
  { value: "180", label: "3 minutos" },
  { value: "300", label: "5 minutos" },
];

const LANGUAGES = [
  { value: "pt-BR", label: "Português BR", flag: "🇧🇷" },
  { value: "en-US", label: "Inglês", flag: "🇺🇸" },
  { value: "ht", label: "Créole Haïtien", flag: "🇭🇹" },
  { value: "es-ES", label: "Espanhol", flag: "🇪🇸" },
  { value: "fr-FR", label: "Francês", flag: "🇫🇷" },
];

export default function CreateFullVideo() {
  const [topic, setTopic] = useState("");
  const [style, setStyle] = useState("educational");
  const [format, setFormat] = useState("9:16");
  const [duration, setDuration] = useState("60");
  const [language, setLanguage] = useState("pt-BR");
  const [generating, setGenerating] = useState(false);
  const [generatingStep, setGeneratingStep] = useState("");
  const [progress, setProgress] = useState(0);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const handleGenerate = async () => {
    if (!topic.trim()) {
      toast.error("Digite o tema do vídeo");
      return;
    }

    const { getApiKey } = await import("@/services/apiKeyService");
    const invideoKey = await getApiKey("invideo", "VITE_INVIDEO_API_KEY");
    if (!invideoKey) {
      toast.error("Configure sua chave InVideo AI em Configurações");
      return;
    }

    setGenerating(true);
    setVideoUrl(null);
    setProgress(0);

    try {
      setGeneratingStep("Enviando para InVideo AI...");
      setProgress(10);

      const { data, error } = await invokeEdgeFunction<{ jobId?: string; error?: string }>("invideo-generate", {
          topic: topic.trim(),
          style,
          format,
          duration: parseInt(duration),
          language,
          invideoApiKey: invideoKey,
      });

      if (error || !data?.jobId) {
        throw new Error(data?.error || "Falha ao iniciar o vídeo");
      }

      // Poll the status endpoint (each poll is a short, separate request).
      setGeneratingStep("Processando vídeo... isso pode levar alguns minutos");
      const { apiFetch } = await import("@/lib/apiClient");
      const jobId = data.jobId;
      let finalUrl: string | null = null;
      const maxAttempts = 100; // ~5 min at 3s
      for (let i = 0; i < maxAttempts; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        setProgress(Math.min(10 + Math.round((i / maxAttempts) * 85), 95));
        const statusRes = await apiFetch("/api/invideo-status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId, invideoApiKey: invideoKey }),
        });
        const statusData = await statusRes.json().catch(() => ({}));
        if (statusData.status === "done" && statusData.videoUrl) {
          finalUrl = statusData.videoUrl;
          break;
        }
        if (statusData.status === "failed") {
          throw new Error(statusData.error || "InVideo falhou ao processar o vídeo");
        }
      }

      if (!finalUrl) {
        throw new Error("Tempo esgotado: o vídeo ainda está sendo processado. Tente novamente em alguns minutos.");
      }

      setVideoUrl(finalUrl);
      setProgress(100);
      toast.success("Vídeo gerado com sucesso!");
    } catch (err) {
      console.error("Error generating video:", err);
      toast.error(err instanceof Error ? err.message : "Erro ao gerar vídeo");
    } finally {
      setGenerating(false);
      setGeneratingStep("");
    }
  };

  const selectedStyle = VIDEO_STYLES.find((s) => s.value === style);

  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Film className="w-6 h-6 text-primary" />
          Criar Vídeo Completo com IA
        </h1>
        <p className="text-muted-foreground text-sm">
          Digite apenas o tema e a IA cria o vídeo completo — roteiro, narração, imagens e edição
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Controls */}
        <div className="space-y-5">
           {/* Topic + Template */}
          <div className="glass rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <Label className="text-foreground font-medium flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                Tema do Vídeo
              </Label>
              <ViralTemplatesDialog onSelect={(tpl: ViralTemplate) => setTopic(tpl.script)}>
                <Button variant="outline" size="sm" className="gap-1.5 border-primary/40 text-primary hover:bg-primary/10">
                  <LayoutTemplate className="w-4 h-4" />
                  Usar Template
                </Button>
              </ViralTemplatesDialog>
            </div>
            <Textarea
              placeholder="Ex: dicas de emagrecimento, receita de bolo de cenoura..."
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="bg-accent/30 border-border text-sm min-h-[80px] resize-y"
              rows={3}
            />
            <p className="text-xs text-muted-foreground">
              Descreva o tema ou use um template viral para estruturar seu roteiro
            </p>
          </div>

          {/* Style selector */}
          <div className="glass rounded-xl p-5 space-y-3">
            <Label className="text-foreground font-medium flex items-center gap-2">
              <Palette className="w-4 h-4 text-primary" />
              Estilo do Vídeo
            </Label>
            <div className="grid grid-cols-2 gap-2">
              {VIDEO_STYLES.map((s) => (
                <button
                  key={s.value}
                  onClick={() => setStyle(s.value)}
                  className={`flex items-center gap-3 p-3 rounded-lg border transition-all text-left ${
                    style === s.value
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                  }`}
                >
                  <span className="text-2xl">{s.icon}</span>
                  <div>
                    <p className="text-sm font-medium">{s.label}</p>
                    <p className="text-xs opacity-70">{s.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Format + Duration + Language */}
          <div className="glass rounded-xl p-5 space-y-4">
            {/* Format */}
            <div className="space-y-2">
              <Label className="text-foreground font-medium flex items-center gap-2">
                <MonitorPlay className="w-4 h-4 text-primary" />
                Formato
              </Label>
              <div className="grid grid-cols-3 gap-2">
                {FORMATS.map((f) => (
                  <button
                    key={f.value}
                    onClick={() => setFormat(f.value)}
                    className={`flex flex-col items-center gap-1 p-3 rounded-lg border transition-all ${
                      format === f.value
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                    }`}
                  >
                    <span className="text-xl">{f.icon}</span>
                    <span className="text-xs font-medium text-center">{f.label}</span>
                  </button>
                ))}
              </div>
            </div>

      {/* Geração por prompt + fotos — o fluxo mais pedido, então vem primeiro.
          Antes ficava no rodapé, abaixo de outra ferramenta, e passava
          despercebido. */}
      <div>
        <h2 className="text-xl font-bold text-foreground flex items-center gap-2 mb-1">
          🎬 Gerar vídeo com IA (prompt + suas fotos)
        </h2>
        <p className="text-muted-foreground text-sm mb-5">
          Escreva o prompt, envie até {VEO_MAX_REFERENCE_IMAGES} fotos de referência para manter o mesmo rosto e a mesma
          roupa, e escolha o modelo e o formato (9:16 para Reels/TikTok/Shorts).
        </p>
        <KieAiVideoSection />
      </div>

            <div className="grid grid-cols-2 gap-4">
              {/* Duration */}
              <div className="space-y-2">
                <Label className="text-foreground font-medium flex items-center gap-2">
                  <Clock className="w-4 h-4 text-primary" />
                  Duração
                </Label>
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

              {/* Language */}
              <div className="space-y-2">
                <Label className="text-foreground font-medium flex items-center gap-2">
                  <Globe className="w-4 h-4 text-primary" />
                  Idioma e Voz
                </Label>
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
            </div>
          </div>

          {/* Generate button */}
          <Button
            onClick={handleGenerate}
            disabled={generating || !topic.trim()}
            className="w-full h-12 text-base font-semibold bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {generating ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin" />
                {generatingStep}
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <Film className="w-5 h-5" />
                Gerar Vídeo Completo
              </span>
            )}
          </Button>
        </div>

        {/* Right: Preview */}
        <div className="space-y-4">
          <div className="glass rounded-xl p-5 space-y-4">
            <h3 className="font-semibold text-foreground">Preview</h3>

            {!videoUrl && !generating && (
              <div
                className={`rounded-lg bg-accent/20 border border-dashed border-border flex flex-col items-center justify-center text-muted-foreground ${
                  format === "9:16"
                    ? "aspect-[9/16] max-h-[500px]"
                    : format === "1:1"
                    ? "aspect-square"
                    : "aspect-video"
                }`}
              >
                <Film className="w-12 h-12 mb-2 opacity-40" />
                <p className="text-sm">O vídeo aparecerá aqui</p>
                <p className="text-xs opacity-60 mt-1">
                  Formato: {FORMATS.find((f) => f.value === format)?.label}
                </p>
              </div>
            )}

            {generating && (
              <div
                className={`rounded-lg bg-accent/20 border border-border flex flex-col items-center justify-center ${
                  format === "9:16"
                    ? "aspect-[9/16] max-h-[500px]"
                    : format === "1:1"
                    ? "aspect-square"
                    : "aspect-video"
                }`}
              >
                <div className="relative mb-4">
                  <Loader2 className="w-16 h-16 text-primary animate-spin" />
                  <Sparkles className="w-6 h-6 text-primary absolute -top-1 -right-1 animate-pulse" />
                </div>
                <p className="text-sm text-muted-foreground">{generatingStep}</p>
                <div className="w-48 h-2 bg-accent/30 rounded-full mt-3 overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-1000"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  Isso pode levar alguns minutos...
                </p>
              </div>
            )}

            {videoUrl && (
              <div className="space-y-4">
                <div
                  className={`rounded-lg overflow-hidden border border-border bg-black ${
                    format === "9:16"
                      ? "aspect-[9/16] max-h-[500px]"
                      : format === "1:1"
                      ? "aspect-square"
                      : "aspect-video"
                  }`}
                >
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

          {/* Info card */}
          {!videoUrl && !generating && (
            <div className="glass rounded-xl p-4">
              <h4 className="text-sm font-medium text-foreground mb-2">
                ✨ O que a IA faz por você:
              </h4>
              <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
                <li>Cria o roteiro completo sobre o tema</li>
                <li>Gera narração com voz natural no idioma escolhido</li>
                <li>Seleciona e edita imagens e vídeos de apoio</li>
                <li>Adiciona transições, texto e música de fundo</li>
                <li>Exporta no formato ideal para a plataforma</li>
              </ul>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}
