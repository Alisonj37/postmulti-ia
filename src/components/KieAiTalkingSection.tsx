import { useState, useEffect, useRef } from "react";
import { Loader2, AlertTriangle, Upload, Link as LinkIcon, Sparkles, ImagePlus, Mic, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import {
  generateTalkingVideo,
  isKieConfigured,
  listKieGenerations,
  resumeKieGeneration,
  cancelKieGeneration,
  generateAIImage,
  type KieGenerationJob,
} from "@/services/kieai";
import { apiFetch } from "@/lib/apiClient";
import { uploadMedia } from "@/services/lateService";
import { dataUrlToBlob } from "@/lib/dataUrl";
import VideoActions from "@/components/VideoActions";
import { rememberMedia } from "@/services/mediaLibraryService";
import { notifyProviderErrorIfQuotaRelated } from "@/services/aiService";
import {
  PROVEDORES_NARRACAO,
  VOZES_NARRACAO,
  MODELOS_GEMINI_TTS,
  type GeminiTtsModel,
} from "@/services/hyperframesService";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { ChaveDeTexto } from "@/lib/i18n";
import AvisoDeCusto from "@/components/AvisoDeCusto";
import { useTetoGastoUsd } from "@/lib/custoControle";
import { estimarGasto, passaDoTeto, type ItemDeGasto } from "../../cf-shared/custoEmDinheiro";

type InputMode = "url" | "file" | "ai";

const STYLES: { value: string; label: ChaveDeTexto; icon: string }[] = [
  { value: "cartoon_2d", label: "estudio.falando.estilo.cartoon", icon: "🎨" },
  { value: "3d_realistic", label: "estudio.falando.estilo.3d", icon: "🧊" },
  { value: "anime", label: "estudio.falando.estilo.anime", icon: "🌸" },
];

const EMOTIONS: { value: string; label: ChaveDeTexto; icon: string }[] = [
  { value: "happy", label: "estudio.falando.emocao.feliz", icon: "😄" },
  { value: "angry", label: "estudio.falando.emocao.bravo", icon: "😠" },
  { value: "excited", label: "estudio.falando.emocao.animado", icon: "🤩" },
  { value: "funny", label: "estudio.falando.emocao.engracado", icon: "😂" },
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
  const { t } = useIdioma();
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

  // AI speech (text-to-speech) — Gemini 3.8 TTS como prioridade principal
  const [speechText, setSpeechText] = useState("");
  const [ttsProvider, setTtsProvider] = useState<"gemini" | "openai">("gemini");
  const [ttsVoice, setTtsVoice] = useState("francisca");
  const [geminiTtsModel, setGeminiTtsModel] = useState<GeminiTtsModel>("gemini-3.8-flash-lite-tts");
  const [generatingAudio, setGeneratingAudio] = useState(false);
  const [aiAudioUrl, setAiAudioUrl] = useState<string | null>(null);

  const [generating, setGenerating] = useState(false);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [activeJob, setActiveJob] = useState<KieGenerationJob | null>(null);
  const resumingRef = useRef(false);
  const tetoUsd = useTetoGastoUsd();
  const [autorizadoTeto, setAutorizadoTeto] = useState(false);

  const itensEstimativa: ItemDeGasto[] = [{ servico: "byteplus-seedance", quantidade: 5 }];
  if (audioMode === "ai" && ttsProvider === "openai" && speechText.trim()) {
    itensEstimativa.push({
      servico: "openai-tts",
      quantidade: Math.max(0.1, speechText.trim().length / 1000),
    });
  }
  const estimativa = estimarGasto(itensEstimativa);
  const bloqueadoPorTeto = passaDoTeto(estimativa, tetoUsd) && !autorizadoTeto;

  useEffect(() => {
    isKieConfigured().then(setConfigured);
    if (resumingRef.current) return;
    resumingRef.current = true;
    void listKieGenerations().then(async (jobs) => {
      const pending = jobs.find((job) => job.kind === "talking" && ["queued", "processing"].includes(job.status));
      if (!pending) return;
      setActiveJob(pending);
      setGenerating(true);
      try {
        const url = await resumeKieGeneration(pending, setActiveJob);
        rememberMedia([{ url, kind: "video", title: pending.prompt?.slice(0, 80) || "Talking Object", source: "kie-talking" }]);
        setResultUrl(url);
        setPrompt("");
        toast.success(t("estudio.retomadaConcluida"));
      } catch (err) {
        setError(err instanceof Error ? err.message : t("estudio.falando.erroRetomar"));
      } finally {
        setGenerating(false);
        setActiveJob(null);
      }
    }).catch(() => undefined);
  }, [t]);

  const hasImage = imageMode === "url" ? !!imageUrl.trim() : imageMode === "file" ? !!imageFile : !!aiImageUrl;
  const hasAudio = audioMode === "url" ? !!audioUrl.trim() : audioMode === "file" ? !!audioFile : !!aiAudioUrl;

  const handleGenerateImage = async () => {
    if (!objectDesc.trim()) {
      toast.error(t("estudio.falando.faltaDescricao"));
      return;
    }
    setGeneratingImage(true);
    setAiImageUrl(null);
    try {
      const raw = await generateAIImage({
        prompt: getStylePrompt(objectDesc, style, emotion),
        aspectRatio: "1:1",
      });
      if (!raw) throw new Error(t("estudio.falando.semImagem"));
      const hosted = await ensureHostedUrl(raw, `talking-object-${Date.now()}.png`);
      setAiImageUrl(hosted);
      toast.success(t("estudio.falando.imagemPronta"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("estudio.falando.erroImagem"));
    } finally {
      setGeneratingImage(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (!speechText.trim()) {
      toast.error(t("estudio.falando.faltaFala"));
      return;
    }
    setGeneratingAudio(true);
    setAiAudioUrl(null);
    try {
      const res = await apiFetch("/api/text-to-speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: speechText.trim(),
          emotion,
          provider: ttsProvider,
          voice: ttsVoice,
          model: ttsProvider === "gemini" ? geminiTtsModel : undefined,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        const errText = (data?.error as string) || `Erro ao gerar áudio (${res.status})`;
        const errProv = (data?.provider as string) || ttsProvider;
        if (errProv === "gemini" || errProv === "openai") {
          notifyProviderErrorIfQuotaRelated(errText, errProv, res.status, {
            code: data?.code as string | undefined,
          });
        }
        throw new Error(errText);
      }
      const blob = await res.blob();
      const contentType = (res.headers.get("content-type") || blob.type || "audio/wav").toLowerCase();
      const isWav = contentType.includes("wav");
      const ext = isWav ? "wav" : "mp3";
      const mime = isWav ? "audio/wav" : "audio/mpeg";
      const file = new File([blob], `talking-object-speech-${Date.now()}.${ext}`, { type: mime });
      const hosted = await uploadMedia(file);
      setAiAudioUrl(hosted);
      toast.success(t("estudio.falando.narracaoPronta"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("estudio.falando.erroAudio"));
    } finally {
      setGeneratingAudio(false);
    }
  };

  const handleGenerate = async () => {
    if (!hasImage) {
      toast.error(t("estudio.falando.faltaImagem"));
      return;
    }
    if (!hasAudio) {
      toast.error(t("estudio.falando.faltaAudio"));
      return;
    }
    if (bloqueadoPorTeto) {
      toast.error("Custo estimado acima do seu teto configurado. Marque a confirmação abaixo para continuar.");
      return;
    }

    setGenerating(true);
    setResultUrl(null);
    setError(null);

    try {
      const imgSrc =
        imageMode === "url" ? imageUrl.trim() : imageMode === "ai" ? aiImageUrl! : await uploadMedia(imageFile!);
      const audSrc =
        audioMode === "url" ? audioUrl.trim() : audioMode === "ai" ? aiAudioUrl! : await uploadMedia(audioFile!);

      // The server waits for the whole generation and returns the final URL.
      const url = await generateTalkingVideo(
        { imageUrl: imgSrc, audioUrl: audSrc, prompt: prompt.trim() || undefined },
        setActiveJob,
      );
      rememberMedia([{ url, kind: "video", title: (prompt.trim() || objectDesc.trim() || speechText.trim() || "Talking Object").slice(0, 80), source: "kie-talking" }]);
      setPrompt("");
      setSpeechText("");
      setObjectDesc("");
      setResultUrl(url);
      toast.success(t("estudio.falando.pronto"));
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("estudio.falando.erroGerar");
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
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("estudio.erroCancelar"));
    }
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
        <Sparkles className="w-3 h-3" /> {t("estudio.falando.modoIa")}
      </button>
      <button
        type="button"
        onClick={() => onChange("file")}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
          mode === "file" ? "bg-primary/10 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <Upload className="w-3 h-3" /> {t("estudio.falando.modoArquivo")}
      </button>
      <button
        type="button"
        onClick={() => onChange("url")}
        className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
          mode === "url" ? "bg-primary/10 text-primary border border-primary/30" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <LinkIcon className="w-3 h-3" /> {t("estudio.falando.modoUrl")}
      </button>
    </div>
  );

  return (
    <div className="glass rounded-xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <h3 className="font-semibold text-foreground">🎬 Talking Objects</h3>
      </div>
      <p className="text-xs text-muted-foreground -mt-3">
        {t("estudio.falando.explicacao")}
      </p>

      {configured === false && (
        <div className="flex items-center gap-2 text-sm text-yellow-500 bg-yellow-500/10 border border-yellow-500/20 rounded-lg px-3 py-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {t("estudio.kie.configure")}{" "}
            <Link to="/settings" className="underline text-primary">{t("estudio.configuracoes")}</Link>
          </span>
        </div>
      )}

      {/* Image input */}
      <div className="space-y-1">
        <Label className="text-foreground text-sm font-medium">{t("estudio.falando.imagem")}</Label>
        <ModeToggle mode={imageMode} onChange={setImageMode} />

        {imageMode === "ai" && (
          <div className="space-y-3 rounded-lg border border-border bg-accent/10 p-3">
            <Input
              placeholder={t("estudio.falando.descricaoExemplo")}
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
                  <span>{t(s.label)}</span>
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
                  <span>{t(e.label)}</span>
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
              {generatingImage ? t("estudio.falando.gerandoImagem") : t("estudio.falando.gerarImagem")}
            </Button>
            {aiImageUrl && (
              <img src={aiImageUrl} alt={t("estudio.falando.imagem")} className="w-full max-h-48 object-contain rounded-lg border border-border" />
            )}
          </div>
        )}
        {imageMode === "url" && (
          <Input
            placeholder={t("estudio.falando.urlImagem")}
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
        <Label className="text-foreground text-sm font-medium">{t("estudio.falando.audio")}</Label>
        <ModeToggle mode={audioMode} onChange={setAudioMode} />

        {audioMode === "ai" && (
          <div className="space-y-2.5 rounded-lg border border-border bg-accent/10 p-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block space-y-1 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Motor de Voz (TTS)</span>
                <select
                  value={ttsProvider}
                  onChange={(e) => setTtsProvider(e.target.value as "gemini" | "openai")}
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                >
                  {PROVEDORES_NARRACAO.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Voz da Narração</span>
                <select
                  value={ttsVoice}
                  onChange={(e) => setTtsVoice(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                >
                  {VOZES_NARRACAO.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {ttsProvider === "gemini" && (
              <label className="block space-y-1 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Modelo Gemini 3.8 TTS</span>
                <select
                  value={geminiTtsModel}
                  onChange={(e) => setGeminiTtsModel(e.target.value as GeminiTtsModel)}
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                >
                  {MODELOS_GEMINI_TTS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Textarea
              placeholder={t("estudio.falando.falaExemplo")}
              value={speechText}
              onChange={(e) => setSpeechText(e.target.value)}
              className="bg-accent/30 border-border min-h-[80px] resize-none"
              maxLength={3000}
            />
            <p className="text-[11px] text-muted-foreground">
              {t("estudio.falando.idiomaDaNarracao")}
            </p>
            <Button
              type="button"
              onClick={handleGenerateAudio}
              disabled={generatingAudio || !speechText.trim()}
              variant="outline"
              className="w-full gap-2 border-primary/30 text-primary hover:bg-primary/10"
            >
              {generatingAudio ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
              {generatingAudio ? t("estudio.falando.gerandoNarracao") : t("estudio.falando.gerarNarracao")}
            </Button>
            {aiAudioUrl && <audio src={aiAudioUrl} controls className="w-full h-10" />}
          </div>
        )}
        {audioMode === "url" && (
          <Input
            placeholder={t("estudio.falando.urlAudio")}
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
        <Label className="text-foreground text-sm font-medium">{t("estudio.falando.descricaoVisual")}</Label>
        <Textarea
          placeholder={t("estudio.falando.descricaoVisualExemplo")}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className="bg-accent/30 border-border min-h-[60px] resize-none"
        />
      </div>

      <AvisoDeCusto
        estimativa={estimativa}
        tetoUsd={tetoUsd}
        autorizadoAcimaDoTeto={autorizadoTeto}
        onAutorizarChange={setAutorizadoTeto}
        rotulo="Custo base estimado do Talking Object"
      />

      {/* Generate Button */}
      <Button
        onClick={handleGenerate}
        disabled={generating || !hasImage || !hasAudio || configured === false || bloqueadoPorTeto}
        className="w-full bg-primary text-primary-foreground hover:bg-primary/90"
      >
        {generating ? (
          <span className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            {t("estudio.gerando")}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            🎬 {t("estudio.falando.gerar")}
          </span>
        )}
      </Button>
      {generating && activeJob && (
        <Button type="button" variant="destructive" className="w-full gap-2" onClick={() => void handleCancel()}>
          <XCircle className="h-4 w-4" /> {t("estudio.cancelar")}
        </Button>
      )}

      <p className="text-[10px] text-muted-foreground text-center">
        Powered by Kie.ai · InfiniteTalk API {speechText || aiAudioUrl || objectDesc || aiImageUrl ? t("estudio.falando.maisOpenai") : ""}
      </p>

      {/* Progress — Kie.ai reports no percentage, so this is an
          indeterminate "still working" indicator rather than a fake bar. */}
      {generating && (
        <div className="glass rounded-xl p-4 space-y-2">
          <p className="text-xs text-muted-foreground">
            {t("estudio.podeSair")}
          </p>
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
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-emerald-400 font-medium">Salvo automaticamente na Biblioteca</span>
            <button
              type="button"
              onClick={() => setResultUrl(null)}
              className="text-xs text-muted-foreground hover:text-foreground underline"
            >
              Limpar da tela
            </button>
          </div>
          <div className="aspect-square rounded-lg overflow-hidden border border-border bg-black">
            <video src={resultUrl} controls className="w-full h-full object-contain" />
          </div>
          <VideoActions videoUrl={resultUrl} onDone={() => setResultUrl(null)} />
        </div>
      )}
    </div>
  );
}
