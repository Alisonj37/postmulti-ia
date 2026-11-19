import { useState, useEffect, useRef } from "react";
import { Loader2, AlertTriangle, Clapperboard, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import {
  generateAIVideo,
  listKieGenerations,
  resumeKieGeneration,
  cancelKieGeneration,
  isKieConfigured,
  VIDEO_MODELS as MODELS,
  DEFAULT_VIDEO_MODEL,
  type VideoAspectRatio,
  type KieGenerationJob,
} from "@/services/kieai";
import VideoActions from "@/components/VideoActions";
import { rememberMedia } from "@/services/mediaLibraryService";
import { ReferenceImages } from "@/components/ReferenceImages";
import { VEO_MAX_REFERENCE_IMAGES } from "../../cf-shared/kieai";
import { Link, useSearchParams } from "react-router-dom";
import { PARAMETRO_DA_IMAGEM, imagemAceitavel } from "@/lib/estudioDeVideo";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { ChaveDeTexto } from "@/lib/i18n";
import AvisoDeCusto from "@/components/AvisoDeCusto";
import { useTetoGastoUsd } from "@/lib/custoControle";
import { estimarGasto, passaDoTeto, servicoPorModelo } from "../../cf-shared/custoEmDinheiro";

const ASPECT_RATIOS: { value: VideoAspectRatio; label: ChaveDeTexto }[] = [
  { value: "16:9", label: "estudio.proporcao.horizontal" },
  { value: "9:16", label: "estudio.proporcao.vertical" },
  { value: "auto", label: "estudio.proporcao.auto" },
];

const DURATIONS: { value: 5 | 10; label: ChaveDeTexto }[] = [
  { value: 5, label: "estudio.duracao.5" },
  { value: 10, label: "estudio.duracao.10" },
];

export default function KieAiVideoSection() {
  const { t } = useIdioma();
  const [model, setModel] = useState<string>(DEFAULT_VIDEO_MODEL);
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>("16:9");
  const [duration, setDuration] = useState<5 | 10>(5);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [activeJob, setActiveJob] = useState<KieGenerationJob | null>(null);
  const [history, setHistory] = useState<KieGenerationJob[]>([]);
  const resumingRef = useRef(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const tetoUsd = useTetoGastoUsd();
  const [autorizadoTeto, setAutorizadoTeto] = useState(false);

  const estimativa = estimarGasto([{ servico: servicoPorModelo(model), quantidade: duration }]);
  const bloqueadoPorTeto = passaDoTeto(estimativa, tetoUsd) && !autorizadoTeto;

  useEffect(() => {
    setAutorizadoTeto(false);
  }, [model, duration]);

  useEffect(() => {
    isKieConfigured().then(setConfigured);
    if (resumingRef.current) return;
    resumingRef.current = true;
    void listKieGenerations().then(async (jobs) => {
      const videos = jobs.filter((job) => job.kind === "video");
      setHistory(videos);
      const pending = videos.find((job) => ["queued", "processing"].includes(job.status));
      if (!pending) return;
      setActiveJob(pending);
      setGenerating(true);
      try {
        const url = await resumeKieGeneration(pending, setActiveJob);
        rememberMedia([{ url, kind: "video", title: pending.prompt?.slice(0, 80) || "Cena IA", source: "kie-video" }]);
        setResultUrl(url);
        setPrompt("");
        setHistory((await listKieGenerations()).filter((job) => job.kind === "video"));
        toast.success(t("estudio.retomadaConcluida"));
      } catch (err) {
        setError(err instanceof Error ? err.message : t("estudio.cena.erroRetomar"));
      } finally {
        setGenerating(false);
        setActiveJob(null);
      }
    }).catch(() => undefined);
  }, [t]);

  // O Robô de Criativos abre este estúdio com a imagem já preparada. Depois
  // de consumi-la, removemos a URL para que recarregar a tela não a restaure.
  useEffect(() => {
    const vinda = searchParams.get(PARAMETRO_DA_IMAGEM);
    if (!vinda) return;
    if (imagemAceitavel(vinda)) setImageUrls([vinda]);
    const resto = new URLSearchParams(searchParams);
    resto.delete(PARAMETRO_DA_IMAGEM);
    setSearchParams(resto, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      toast.error(t("estudio.cena.faltaPrompt"));
      return;
    }
    if (bloqueadoPorTeto) {
      toast.error("Custo estimado acima do seu teto configurado. Marque a confirmação abaixo para continuar.");
      return;
    }
    const usedPrompt = prompt.trim();
    setGenerating(true);
    setResultUrl(null);
    setError(null);

    try {
      // The server waits for the whole generation and returns the final URL.
      const url = await generateAIVideo({
        prompt: usedPrompt,
        model,
        aspectRatio,
        duration,
        imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
      }, setActiveJob);
      rememberMedia([{ url, kind: "video", title: usedPrompt.slice(0, 80) || "Cena IA", source: "kie-video" }]);
      setPrompt("");
      setImageUrls([]);
      setResultUrl(url);
      setHistory((await listKieGenerations()).filter((job) => job.kind === "video"));
      toast.success(t("estudio.cena.pronto"));
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("estudio.cena.erroGerar");
      setError(msg);
      toast.error(msg);
    } finally {
      setGenerating(false);
      setActiveJob(null);
    }
  };

  const handleCancel = async () => {
    if (!activeJob) return;
    try {
      const cancelled = await cancelKieGeneration(activeJob.id);
      setActiveJob(cancelled);
      setGenerating(false);
      setError(cancelled.error || t("estudio.cancelada"));
      setHistory((await listKieGenerations()).filter((job) => job.kind === "video"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("estudio.erroCancelar"));
    }
  };

  return (
    <div className="space-y-5">
      {configured === false && (
        <div className="flex items-center gap-2 text-sm text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 rounded-lg px-3 py-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {t("estudio.kie.configure")}{" "}
            <Link to="/settings" className="underline text-primary">{t("estudio.configuracoes")}</Link>
          </span>
        </div>
      )}

      {/* Model selector */}
      <div className="glass rounded-xl p-5 space-y-4">
        <Label className="text-foreground font-medium">{t("estudio.modeloIa")}</Label>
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
          <Label className="text-foreground font-medium">{t("estudio.prompt")}</Label>
          {/* Alto e redimensionável: um prompt de vídeo bom passa de 2.000
              caracteres, e revisar isso numa caixa de três linhas é inviável. */}
          <Textarea
            placeholder={t("estudio.cena.promptExemplo")}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="bg-accent/30 border-border min-h-[220px]"
          />
          <p className="text-[11px] text-muted-foreground">{t("estudio.caracteres", { n: prompt.length })}</p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-foreground font-medium">{t("estudio.cena.fotosRef")}</Label>
          <ReferenceImages
            urls={imageUrls}
            onChange={setImageUrls}
            max={VEO_MAX_REFERENCE_IMAGES}
            hint={
              imageUrls.length === 0
                ? t("estudio.cena.semFotos")
                : t("estudio.cena.comFotos")
            }
          />
        </div>
      </div>

      {/* Settings */}
      <div className="glass rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label className="text-foreground font-medium">{t("estudio.proporcao")}</Label>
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
                  {t(ar.label)}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-foreground font-medium">{t("estudio.duracao")}</Label>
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
                  {t(d.label)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <AvisoDeCusto
        estimativa={estimativa}
        tetoUsd={tetoUsd}
        autorizadoAcimaDoTeto={autorizadoTeto}
        onAutorizarChange={setAutorizadoTeto}
      />

      {/* Generate button */}
      <Button
        onClick={handleGenerate}
        disabled={generating || !prompt.trim() || configured === false || bloqueadoPorTeto}
        className="w-full h-12 text-base font-semibold bg-primary text-primary-foreground hover:bg-primary/90"
      >
        {generating ? (
          <span className="flex items-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin" />
            {t("estudio.gerando")}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <Clapperboard className="w-5 h-5" />
            {t("estudio.cena.gerar")}
          </span>
        )}
      </Button>
      {generating && activeJob && (
        <Button type="button" variant="destructive" className="w-full gap-2" onClick={() => void handleCancel()}>
          <XCircle className="h-4 w-4" /> {t("estudio.cancelar")}
        </Button>
      )}

      {/* Progress — Kie.ai doesn't report a percentage, so this is an
          indeterminate "still working" indicator rather than a fake bar. */}
      {generating && (
        <div className="glass rounded-xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{t("estudio.podeSair")}</span>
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
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-foreground">{t("estudio.resultado")}</h3>
            <button
              type="button"
              onClick={() => setResultUrl(null)}
              className="text-xs text-muted-foreground hover:text-foreground underline"
            >
              Limpar da tela
            </button>
          </div>
          <div className={`rounded-lg overflow-hidden border border-border bg-black ${
            aspectRatio === "9:16" ? "aspect-[9/16] max-h-[500px]" : aspectRatio === "16:9" ? "aspect-video" : "aspect-video"
          }`}>
            <video src={resultUrl} controls className="w-full h-full object-contain" />
          </div>
          <VideoActions videoUrl={resultUrl} onDone={() => setResultUrl(null)} />
        </div>
      )}

      {history.some((item) => item.status === "completed" && item.url && item.url !== resultUrl) && (
        <div className="glass rounded-xl p-4 space-y-3">
          <h3 className="font-semibold text-foreground">{t("estudio.anteriores")}</h3>
          {history.filter((item) => item.status === "completed" && item.url && item.url !== resultUrl).slice(0, 5).map((item) => (
            <div key={item.id} className="space-y-2 rounded-lg border border-border p-3">
              <p className="line-clamp-2 text-xs text-muted-foreground">{item.prompt}</p>
              <video src={item.url} controls className="w-full rounded-md bg-black" />
              <VideoActions videoUrl={item.url!} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
