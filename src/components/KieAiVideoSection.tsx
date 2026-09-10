import { useState, useEffect } from "react";
import { Film, Loader2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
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
} from "@/services/kieai";
import VideoActions from "@/components/VideoActions";
import { ReferenceImages } from "@/components/ReferenceImages";
import { VEO_MAX_REFERENCE_IMAGES } from "../../cf-shared/kieai";
import { Link, useSearchParams } from "react-router-dom";
import { PARAMETRO_DA_IMAGEM, imagemAceitavel } from "@/lib/estudioDeVideo";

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
  const [model, setModel] = useState<string>(DEFAULT_VIDEO_MODEL);
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>("16:9");
  const [duration, setDuration] = useState<5 | 10>(5);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    isKieConfigured().then(setConfigured);
  }, []);

  // A imagem pode chegar pela URL: é assim que o Robô de Criativos manda o
  // criativo pronto para cá, em vez de ter uma tela de vídeo própria.
  useEffect(() => {
    const vinda = searchParams.get(PARAMETRO_DA_IMAGEM);
    if (!vinda) return;
    if (imagemAceitavel(vinda)) setImageUrls([vinda]);

    // Consumida, ela SAI da URL. Sem isto, remover a foto e recarregar a
    // página traria a mesma de volta, e a pessoa não teria como se livrar
    // dela a não ser editando o endereço na mão.
    //
    // Tirar o parâmetro faz este efeito rodar de novo, agora sem achar nada,
    // e ele para na primeira linha — por isso as dependências podem ser
    // honestas em vez de silenciadas.
    const resto = new URLSearchParams(searchParams);
    resto.delete(PARAMETRO_DA_IMAGEM);
    setSearchParams(resto, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      toast.error("Digite o prompt do vídeo");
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
        imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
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
          {/* Alto e redimensionável: um prompt de vídeo bom passa de 2.000
              caracteres, e revisar isso numa caixa de três linhas é inviável. */}
          <Textarea
            placeholder="Descreva o vídeo: quem aparece, o que acontece a cada segundo, o cenário, o áudio e o que EVITAR."
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="bg-accent/30 border-border min-h-[220px]"
          />
          <p className="text-[11px] text-muted-foreground">{prompt.length} caracteres</p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-foreground font-medium">Fotos de referência (opcional)</Label>
          <ReferenceImages
            urls={imageUrls}
            onChange={setImageUrls}
            max={VEO_MAX_REFERENCE_IMAGES}
            hint={
              imageUrls.length === 0
                ? "Sem fotos, o vídeo é criado só a partir do texto. Com fotos, a IA mantém o mesmo rosto e a mesma roupa do início ao fim."
                : "Escolha as que mostram melhor o rosto e a roupa — mais fotos não deixam a identidade mais fiel."
            }
          />
        </div>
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
