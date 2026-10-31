import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  Film,
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Terminal,
  Upload,
  Volume2,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import { enviarEmPartes, SemArmazenamentoDoApp } from "@/lib/envioEmPartes";
import { uploadMedia } from "@/services/cloudinaryService";
import { rememberMedia } from "@/services/mediaLibraryService";
import {
  DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT,
  VIDEO_USE_COLOR_GRADES,
  runVideoUsePipeline,
  type VideoUseCaptionChunk,
  type VideoUsePipelineResult,
} from "../../../cf-shared/videoUseEngine";
import { MOTION_STYLE_COMMANDS } from "../../../cf-shared/motionStyleCatalog";

const NATURAL_COMMAND_PRESETS = [
  {
    id: "viral-2w",
    label: "✂️ Smart Cut + 2 Palavras CAIXA ALTA + Cinema",
    command:
      "Corte agressivo de silêncios (0.22s), remova todos os vícios de linguagem ('uhm', 'ééé', 'tipo'), aplique fade de 30ms nas fronteiras, legenda de 2 palavras em CAIXA ALTA e cor Cinema Teal & Orange",
  },
  {
    id: "linkedin-b2b",
    label: "💼 LinkedIn Executivo B2B (Nitidez + 3 Palavras)",
    command:
      "Remova vícios de linguagem e pausas longas (> 0.35s), aplique fade anti-pop de 30ms, legenda executiva de 3 palavras em CAIXA ALTA e cor Crisp Studio B2B para LinkedIn",
  },
  {
    id: "reels-punch",
    label: "🔥 Reels / TikTok Alto Impacto (Corte Rápido)",
    command:
      "Corte rápido 0.22s sem pausas mortas, remova falsos começos, legenda dinâmica de 2 palavras em CAIXA ALTA e cor Viral Punch",
  },
  {
    id: "doc-warm",
    label: "🎞️ Storytelling Documentário (Kodak 2383)",
    command:
      "Remova apenas vícios de fala e pausas maiores que 0.4s, fade suave de 45ms, legenda de 3 palavras e cor Warm Documentary Kodak",
  },
] as const;

export interface VideoUseExportToHyperframesPayload {
  cleanTranscript: string;
  durationSeconds: number;
  timedCaptions: Array<{ start?: number; end?: number; text?: string; inicio?: number; fim?: number; texto?: string }>;
  colorGradeId: string;
  motionStyleCommand: string;
  mediaUrl?: string;
}

export default function VideoUseStudioPanel({
  onExportToHyperframes,
}: {
  onExportToHyperframes?: (payload: VideoUseExportToHyperframesPayload) => void;
}) {
  const navigate = useNavigate();

  // State for transcript & natural language command
  const [transcriptText, setTranscriptText] = useState(DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT);
  const [naturalCommand, setNaturalCommand] = useState<string>(NATURAL_COMMAND_PRESETS[0].command);
  const [removeFillers, setRemoveFillers] = useState(true);
  const [removeFalseStarts, setRemoveFalseStarts] = useState(true);
  const [removeSilences, setRemoveSilences] = useState(true);
  const [maxSilenceSeconds, setMaxSilenceSeconds] = useState(0.35);
  const [audioBoundaryFadeMs, setAudioBoundaryFadeMs] = useState(30);
  const [wordsPerCaption, setWordsPerCaption] = useState<1 | 2 | 3 | 4>(2);
  const [uppercaseCaptions, setUppercaseCaptions] = useState(true);
  const [colorGradeId, setColorGradeId] = useState("cinema-teal-orange");
  const [motionStyleCommand, setMotionStyleCommand] = useState("/kinetic-type");

  // Manual token overrides (user can click any word in the inventory to keep or cut it)
  const [manualToggleMap, setManualToggleMap] = useState<Record<string, boolean>>({});

  // Video / Media state
  const [mediaUrl, setMediaUrl] = useState("");
  const [sourceDuration, setSourceDuration] = useState<number | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [skipCutsPreview, setSkipCutsPreview] = useState(true);
  const [activeTab, setActiveTab] = useState<"inventory" | "segments" | "ffmpeg">("inventory");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const simTimerRef = useRef<number | null>(null);

  // Run the deterministic `video-use` pipeline
  const baseResult: VideoUsePipelineResult = useMemo(() => {
    return runVideoUsePipeline({
      transcriptText,
      naturalCommand,
      sourceDurationSeconds: sourceDuration,
      removeFillers,
      removeFalseStarts,
      removeSilences,
      maxSilenceSeconds,
      audioBoundaryFadeMs,
      wordsPerCaption,
      uppercaseCaptions,
      colorGradeId,
      motionStyleCommand,
    });
  }, [
    transcriptText,
    naturalCommand,
    sourceDuration,
    removeFillers,
    removeFalseStarts,
    removeSilences,
    maxSilenceSeconds,
    audioBoundaryFadeMs,
    wordsPerCaption,
    uppercaseCaptions,
    colorGradeId,
    motionStyleCommand,
  ]);

  // Apply any manual word click overrides on top of the automatic inventory
  const tokens = useMemo(() => {
    return baseResult.tokens.map((tok) => {
      if (Object.prototype.hasOwnProperty.call(manualToggleMap, tok.id)) {
        const manualKept = manualToggleMap[tok.id];
        return {
          ...tok,
          kept: manualKept,
          cutReason: manualKept ? undefined : tok.cutReason || "Cortado manualmente pelo usuário",
        };
      }
      return tok;
    });
  }, [baseResult.tokens, manualToggleMap]);

  // Active caption for current preview timestamp
  const activeCaption: VideoUseCaptionChunk | null = useMemo(() => {
    return (
      baseResult.captions.find(
        (c) => currentTime >= c.sourceStart - 0.08 && currentTime <= c.sourceEnd + 0.12
      ) ||
      baseResult.captions.find(
        (c) => currentTime >= c.outputStart - 0.08 && currentTime <= c.outputEnd + 0.12
      ) ||
      baseResult.captions[0] ||
      null
    );
  }, [baseResult.captions, currentTime]);

  // Simulated clock when previewing without an uploaded video file
  useEffect(() => {
    if (!playing || mediaUrl) {
      if (simTimerRef.current) {
        window.clearInterval(simTimerRef.current);
        simTimerRef.current = null;
      }
      return;
    }

    simTimerRef.current = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + 0.1;
        if (next >= baseResult.originalDurationSeconds) {
          setPlaying(false);
          return 0;
        }
        if (skipCutsPreview) {
          // If inside a cut token, jump straight to the next kept token!
          const inCut = tokens.find(
            (t) => !t.kept && next >= t.start && next < t.end - 0.02
          );
          if (inCut) {
            const nextKept = tokens.find((t) => t.kept && t.start >= inCut.end - 0.01);
            if (nextKept) return nextKept.start;
          }
        }
        return Number(next.toFixed(2));
      });
    }, 100);

    return () => {
      if (simTimerRef.current) {
        window.clearInterval(simTimerRef.current);
        simTimerRef.current = null;
      }
    };
  }, [playing, mediaUrl, baseResult.originalDurationSeconds, skipCutsPreview, tokens]);

  // Real <video> smart-cut skipper
  const handleVideoTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const t = vid.currentTime;
    setCurrentTime(Number(t.toFixed(2)));

    if (skipCutsPreview) {
      const cutTok = tokens.find((tok) => !tok.kept && t >= tok.start && t < tok.end - 0.04);
      if (cutTok) {
        const nextKept = tokens.find((tok) => tok.kept && tok.start >= cutTok.end - 0.02);
        if (nextKept) {
          vid.currentTime = nextKept.start;
        }
      }
    }
  };

  const togglePlay = () => {
    if (mediaUrl && videoRef.current) {
      if (videoRef.current.paused) {
        void videoRef.current.play();
        setPlaying(true);
      } else {
        videoRef.current.pause();
        setPlaying(false);
      }
    } else {
      setPlaying((prev) => !prev);
    }
  };

  const applyPresetCommand = (cmd: string) => {
    setNaturalCommand(cmd);
    setManualToggleMap({});
    if (/corte agressivo|0\.22/i.test(cmd)) setMaxSilenceSeconds(0.22);
    else if (/0\.4/i.test(cmd)) setMaxSilenceSeconds(0.4);
    else setMaxSilenceSeconds(0.35);

    if (/3 palavras/i.test(cmd)) setWordsPerCaption(3);
    else setWordsPerCaption(2);

    if (/crisp studio|linkedin/i.test(cmd)) setColorGradeId("crisp-studio-b2b");
    else if (/viral punch/i.test(cmd)) setColorGradeId("high-contrast-punch");
    else if (/warm documentary|kodak/i.test(cmd)) setColorGradeId("warm-documentary");
    else setColorGradeId("cinema-teal-orange");

    toast.success("Comando Video-Use aplicado! Cortes, fades de 30ms e legendas recalculados.");
  };

  async function handleUploadVideo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      let url = "";
      try {
        url = await enviarEmPartes(file);
      } catch (err) {
        if (err instanceof SemArmazenamentoDoApp) {
          const uploaded = await uploadMedia(file);
          url = uploaded.originalUrl;
        } else {
          throw err;
        }
      }
      if (url) {
        setMediaUrl(url);
        rememberMedia([{ url, kind: "video", title: file.name, source: "upload" }]);
        toast.success("Vídeo carregado no motor Video-Use!");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao enviar vídeo.");
    } finally {
      setUploading(false);
    }
  }

  function handleDownloadEdl() {
    const blob = new Blob([baseResult.edlJson], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "video-use-inventory-edl.json";
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Inventário EDL JSON do Video-Use baixado!");
  }

  function handleCopyFfmpeg() {
    void navigator.clipboard.writeText(baseResult.ffmpegScript);
    toast.success("Script FFmpeg do Video-Use copiado para a área de transferência!");
  }

  function handleSendToHyperframes() {
    const payload: VideoUseExportToHyperframesPayload = {
      cleanTranscript: baseResult.cleanTranscript,
      durationSeconds: Math.max(4, Math.min(60, Math.round(baseResult.finalDurationSeconds))),
      timedCaptions: baseResult.hyperframesTimedCaptions,
      colorGradeId: baseResult.colorGrade.id,
      motionStyleCommand,
      mediaUrl: mediaUrl || undefined,
    };

    if (onExportToHyperframes) {
      onExportToHyperframes(payload);
      toast.success("Edição Video-Use aplicada diretamente no HyperFrames Studio!");
      return;
    }

    try {
      sessionStorage.setItem("pmia_video_use_handoff", JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
    toast.success("Abrindo HyperFrames Studio com seu corte, legendas de 2 palavras e estilo Motion!");
    navigate("/hyperframes");
  }

  return (
    <div className="space-y-5">
      {/* Banner Principal: Arquitetura browser-use/video-use */}
      <div className="rounded-xl border border-cyan-500/30 bg-[#070B14] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-cyan-400">
              <span>GITHUB OPEN-SOURCE ENGINE</span>
              <span aria-hidden="true">·</span>
              <span>browser-use/video-use</span>
              <span aria-hidden="true">·</span>
              <span>Inventário: {baseResult.inventorySizeKb} KB</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-100 flex items-center gap-2">
              <Scissors className="h-5 w-5 text-cyan-400" />
              Motor Video-Use IA — Edição por Transcrição & Agente
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-3xl">
              Edite vídeos por linguagem natural sem precisar cortar na mão: o motor analisa a transcrição palavra por palavra, remove vícios de fala (<code className="text-amber-300">uhm, ééé, tipo</code>) e pausas mortas, aplica <strong>fade de 30ms</strong> em cada corte para o som nunca estalar, adiciona <strong>Color Grading ASC CDL</strong> e queima <strong>legendas de 2 palavras em CAIXA ALTA</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-mono text-emerald-300">
              Autoavaliação: <strong>{baseResult.evaluation.score}%</strong> · {baseResult.evaluation.wpm} WPM
            </div>
            <button
              type="button"
              onClick={handleSendToHyperframes}
              className="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-xs font-bold text-slate-950 transition-colors flex items-center gap-1.5"
            >
              <Clapperboard className="h-4 w-4" />
              Enviar Corte + Legendas para o HyperFrames Motion
            </button>
          </div>
        </div>

        {/* Métricas de Economia de Tempo e Cortes */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-2.5">
            <span className="text-slate-400 block">Duração Original</span>
            <span className="text-base font-bold font-mono text-slate-100">
              {baseResult.originalDurationSeconds}s
            </span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-2.5">
            <span className="text-slate-400 block">Duração Pós-Corte</span>
            <span className="text-base font-bold font-mono text-cyan-300">
              {baseResult.finalDurationSeconds}s
            </span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-2.5">
            <span className="text-slate-400 block">Tempo Economizado</span>
            <span className="text-base font-bold font-mono text-emerald-400">
              -{baseResult.savedSeconds}s ({baseResult.savedPercentage}%)
            </span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-2.5">
            <span className="text-slate-400 block">Cortes Automáticos</span>
            <span className="text-base font-bold font-mono text-amber-300">
              {baseResult.cutCount} ({baseResult.fillerCutCount} vícios · {baseResult.silenceCutCount} pausas)
            </span>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-2.5">
            <span className="text-slate-400 block">Proteção de Áudio</span>
            <span className="text-base font-bold font-mono text-indigo-300">
              {baseResult.audioBoundaryFadeMs}ms Fade · {baseResult.targetLufs} LUFS
            </span>
          </div>
        </div>
      </div>

      {/* Layout Principal em 2 Colunas: Controles + Inventário (Esquerda) | Preview + Auditoria (Direita) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Coluna Esquerda (7 cols): Comando Natural, Parâmetros e Inventário Palavra por Palavra */}
        <div className="lg:col-span-7 space-y-4">
          {/* 1. Comando em Linguagem Natural (Estilo Claude Code / video-use) */}
          <div className="rounded-xl border border-slate-800 bg-[#090E1A] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="vu-natural-cmd" className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Wand2 className="h-4 w-4" />
                1. Comando em Linguagem Natural (Agente Video-Use)
              </label>
              <span className="text-[11px] text-slate-400">Edite pedindo em português</span>
            </div>

            <textarea
              id="vu-natural-cmd"
              rows={2}
              value={naturalCommand}
              onChange={(e) => setNaturalCommand(e.target.value)}
              placeholder="Ex.: Remova todas as pausas e vícios de fala ('uhm', 'ééé'), aplique fade de 30ms, legenda de 2 palavras em CAIXA ALTA e cor Cinema Teal & Orange..."
              className="w-full rounded-lg border border-slate-700 bg-[#060911] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />

            <div className="flex flex-wrap gap-1.5">
              {NATURAL_COMMAND_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPresetCommand(preset.command)}
                  className="rounded-md border border-slate-700/80 bg-[#0E1526] hover:border-cyan-500/50 hover:text-cyan-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Controles Finos de Corte, Legenda, Color Grade e Estilo Motion */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-800/80 text-xs">
              <label className="space-y-1 text-slate-300">
                <span className="block text-[11px] text-slate-400">Color Grading (ASC CDL)</span>
                <select
                  value={colorGradeId}
                  onChange={(e) => {
                    setColorGradeId(e.target.value);
                    setNaturalCommand((prev) => `${prev.replace(/cor\s+[^,]+/gi, "").trim()}, cor ${e.target.value}`);
                  }}
                  className="w-full rounded border border-slate-700 bg-[#060911] px-2 py-1.5 text-xs text-slate-100"
                >
                  {VIDEO_USE_COLOR_GRADES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.labelPt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-slate-300">
                <span className="block text-[11px] text-slate-400">Palavras por Legenda</span>
                <select
                  value={wordsPerCaption}
                  onChange={(e) => {
                    const n = Number(e.target.value) as 1 | 2 | 3 | 4;
                    setWordsPerCaption(n);
                    setNaturalCommand((prev) => `${prev}, ${n} palavras`);
                  }}
                  className="w-full rounded border border-slate-700 bg-[#060911] px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value={1}>1 palavra (Impacto)</option>
                  <option value={2}>2 palavras (Padrão Video-Use)</option>
                  <option value={3}>3 palavras (Executivo)</option>
                  <option value={4}>4 palavras (Cinema)</option>
                </select>
              </label>

              <label className="space-y-1 text-slate-300">
                <span className="block text-[11px] text-slate-400">Fade Anti-Pop (ms)</span>
                <input
                  type="number"
                  min={15}
                  max={100}
                  step={5}
                  value={audioBoundaryFadeMs}
                  onChange={(e) => {
                    const ms = Math.max(15, Math.min(100, Number(e.target.value) || 30));
                    setAudioBoundaryFadeMs(ms);
                  }}
                  className="w-full rounded border border-slate-700 bg-[#060911] px-2 py-1.5 text-xs font-mono text-slate-100"
                />
              </label>

              <label className="space-y-1 text-slate-300">
                <span className="block text-[11px] text-slate-400">Estilo Motion Associado</span>
                <select
                  value={motionStyleCommand}
                  onChange={(e) => setMotionStyleCommand(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#060911] px-2 py-1.5 text-xs text-slate-100"
                >
                  {MOTION_STYLE_COMMANDS.map((st) => (
                    <option key={st.id} value={st.command}>
                      {st.name} ({st.command})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeFillers}
                  onChange={(e) => setRemoveFillers(e.target.checked)}
                />
                <span>Cortar vícios ("uhm", "ééé", "tipo")</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeFalseStarts}
                  onChange={(e) => setRemoveFalseStarts(e.target.checked)}
                />
                <span>Cortar gagueiras / repetições</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeSilences}
                  onChange={(e) => setRemoveSilences(e.target.checked)}
                />
                <span>Cortar pausas mortas (&gt; {maxSilenceSeconds}s)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={uppercaseCaptions}
                  onChange={(e) => setUppercaseCaptions(e.target.checked)}
                />
                <span>Legendas em CAIXA ALTA</span>
              </label>
            </div>
          </div>

          {/* 2. Transcrição Bruta / Roteiro com Timestamps */}
          <div className="rounded-xl border border-slate-800 bg-[#090E1A] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="vu-raw-transcript" className="text-xs font-bold uppercase tracking-wider text-slate-200">
                2. Transcrição com Timestamps / Fala Bruta
              </label>
              <button
                type="button"
                onClick={() => {
                  setTranscriptText(DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT);
                  setManualToggleMap({});
                }}
                className="text-[11px] text-cyan-400 hover:underline flex items-center gap-1"
              >
                <RotateCcw className="h-3 w-3" />
                Restaurar exemplo com pausas e vícios
              </button>
            </div>
            <textarea
              id="vu-raw-transcript"
              rows={4}
              value={transcriptText}
              onChange={(e) => {
                setTranscriptText(e.target.value);
                setManualToggleMap({});
              }}
              placeholder="Cole aqui a transcrição do vídeo ou seu roteiro falado (use [pausa 0.8s] ou '...' para pausas e 'uhm', 'ééé', 'tipo' para testar o corte automático)..."
              className="w-full rounded-lg border border-slate-700 bg-[#060911] px-3 py-2 text-xs font-mono text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          {/* 3. Abas do Motor: Inventário Interativo de Palavras | Takes Mantidos | Script FFmpeg */}
          <div className="rounded-xl border border-slate-800 bg-[#090E1A] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ["inventory", `Inventário de Palavras (${tokens.length})`],
                    ["segments", `Takes Limpos (${baseResult.keepSegments.length})`],
                    ["ffmpeg", "Script FFmpeg & EDL"],
                  ] as const
                ).map(([tabKey, tabLabel]) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setActiveTab(tabKey)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      activeTab === tabKey
                        ? "bg-cyan-500 text-slate-950"
                        : "bg-[#0E1526] text-slate-300 hover:text-white"
                    }`}
                  >
                    {tabLabel}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-400">
                Clique em qualquer palavra para cortar ou restaurar manualmente
              </span>
            </div>

            {activeTab === "inventory" && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1.5 max-h-64 overflow-y-auto p-1">
                  {tokens.map((tok) => {
                    const isCurrent = currentTime >= tok.start && currentTime <= tok.end;
                    const bgClass = tok.kept
                      ? isCurrent
                        ? "border-cyan-400 bg-cyan-500/25 text-white"
                        : "border-slate-700/80 bg-[#0E1526] text-slate-200 hover:border-cyan-500/40"
                      : tok.kind === "silence"
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-300 line-through opacity-75"
                      : "border-red-500/40 bg-red-500/10 text-red-300 line-through opacity-75";

                    return (
                      <button
                        key={tok.id}
                        type="button"
                        onClick={() => {
                          setManualToggleMap((prev) => ({
                            ...prev,
                            [tok.id]: !tok.kept,
                          }));
                        }}
                        title={
                          tok.cutReason
                            ? `${tok.cutReason} (${tok.start}s–${tok.end}s) — clique para restaurar`
                            : `Mantido (${tok.start}s–${tok.end}s) — clique para cortar`
                        }
                        className={`rounded border px-2 py-1 text-xs font-mono transition-all ${bgClass}`}
                      >
                        <span>{tok.word}</span>
                        <span className="ml-1 text-[9px] opacity-60">{tok.start.toFixed(1)}s</span>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-lg border border-slate-800 bg-[#060911] p-2.5 text-xs">
                  <span className="font-bold text-emerald-400 block mb-1">
                    ✓ Texto Final Limpo (Pós-Corte Video-Use):
                  </span>
                  <p className="text-slate-300 leading-relaxed">{baseResult.cleanTranscript}</p>
                </div>
              </div>
            )}

            {activeTab === "segments" && (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {baseResult.keepSegments.map((seg) => (
                  <div
                    key={seg.id}
                    className="rounded-lg border border-slate-800 bg-[#060911] p-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-400">
                        <span>TAKE #{seg.index}</span>
                        <span>·</span>
                        <span>
                          Original: {seg.sourceStart.toFixed(2)}s → {seg.sourceEnd.toFixed(2)}s
                        </span>
                        <span>·</span>
                        <span className="text-emerald-300">
                          Final: {seg.outputStart.toFixed(2)}s → {seg.outputEnd.toFixed(2)}s
                        </span>
                      </div>
                      <p className="text-slate-200 font-medium">{seg.text}</p>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-indigo-300">
                      Fade In/Out: {seg.fadeInMs}ms
                    </span>
                  </div>
                ))}
              </div>
            )}

            {activeTab === "ffmpeg" && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-cyan-300 flex items-center gap-1.5">
                    <Terminal className="h-3.5 w-3.5" />
                    Pipeline FFmpeg Programático (Segment Trim + 30ms Afade + ASC CDL + Loudnorm)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyFfmpeg}
                      className="rounded border border-slate-700 bg-[#0E1526] hover:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 flex items-center gap-1"
                    >
                      <Copy className="h-3 w-3" />
                      Copiar FFmpeg
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadEdl}
                      className="rounded border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-2.5 py-1 text-[11px] text-cyan-200 flex items-center gap-1"
                    >
                      <Download className="h-3 w-3" />
                      Baixar EDL JSON
                    </button>
                  </div>
                </div>
                <pre className="rounded-lg border border-slate-800 bg-[#05080F] p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-56">
                  {baseResult.ffmpegScript}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Coluna Direita (5 cols): Player de Prévia com Color Grade + Legendas 2 Palavras + Autoavaliação */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-slate-800 bg-[#090E1A] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                <Film className="h-4 w-4 text-cyan-400" />
                Prévia Video-Use (Color Grade + Legendas 2 Palavras)
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/*,audio/*"
                  className="hidden"
                  onChange={(e) => void handleUploadVideo(e)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="rounded border border-slate-700 bg-[#0E1526] hover:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 flex items-center gap-1"
                >
                  <Upload className="h-3 w-3" />
                  {uploading ? "Enviando…" : "Enviar Vídeo"}
                </button>
                <button
                  type="button"
                  onClick={() => setLibraryOpen(true)}
                  className="rounded border border-slate-700 bg-[#0E1526] hover:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 flex items-center gap-1"
                >
                  <FolderOpen className="h-3 w-3" />
                  Biblioteca
                </button>
              </div>
            </div>

            {/* Palco Visual do Vídeo com Filtro ASC CDL + Overlay de Legenda 2 Palavras CAIXA ALTA */}
            <div className="relative mx-auto aspect-[9/16] max-h-[420px] w-full overflow-hidden rounded-xl border border-slate-700 bg-[#050811] flex items-center justify-center">
              {mediaUrl ? (
                <video
                  ref={videoRef}
                  src={mediaUrl}
                  onTimeUpdate={handleVideoTimeUpdate}
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur >= 2) {
                      setSourceDuration(Number(dur.toFixed(2)));
                    }
                  }}
                  onEnded={() => setPlaying(false)}
                  style={{ filter: baseResult.colorGrade.cssFilter }}
                  className="h-full w-full object-cover"
                  playsInline
                />
              ) : (
                <div
                  style={{ filter: baseResult.colorGrade.cssFilter }}
                  className="h-full w-full bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-950 flex flex-col items-center justify-center p-6 text-center"
                >
                  <div className="text-[11px] font-mono uppercase tracking-widest text-cyan-400 mb-2">
                    {baseResult.colorGrade.name}
                  </div>
                  <p className="text-xs text-slate-300 max-w-xs">
                    Simulando reprodução com salto automático de pausas e vícios ({currentTime.toFixed(1)}s / {baseResult.originalDurationSeconds}s)
                  </p>
                </div>
              )}

              {/* Tint Overlay do Color Grading ASC CDL */}
              <div
                style={{ background: baseResult.colorGrade.tintOverlay }}
                className="pointer-events-none absolute inset-0"
              />

              {/* Indicador Superior de Status do Corte */}
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between text-[10px] font-mono">
                <span className="rounded bg-black/75 px-2 py-0.5 text-cyan-300 border border-cyan-500/30">
                  {skipCutsPreview ? "SMART CUT ATIVO (30ms FADE)" : "ORIGINAL SEM CORTE"}
                </span>
                <span className="rounded bg-black/75 px-2 py-0.5 text-slate-200">
                  {currentTime.toFixed(1)}s
                </span>
              </div>

              {/* Legenda Queimada Estilo Video-Use (2 Palavras em CAIXA ALTA) */}
              {activeCaption && (
                <div className="pointer-events-none absolute left-4 right-4 bottom-10 flex justify-center">
                  <div className="rounded-xl border-2 border-yellow-400/80 bg-black/90 px-4 py-2 text-center shadow-2xl">
                    <span className="text-lg sm:text-xl font-black tracking-wide text-yellow-300">
                      {activeCaption.text}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Controles do Player */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 flex items-center gap-1.5"
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? "Pausar Prévia" : "Testar Corte & Legendas"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentTime(0);
                    if (videoRef.current) videoRef.current.currentTime = 0;
                  }}
                  className="rounded-lg border border-slate-700 bg-[#0E1526] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
                >
                  00:00
                </button>
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipCutsPreview}
                  onChange={(e) => setSkipCutsPreview(e.target.checked)}
                />
                <Volume2 className="h-3.5 w-3.5 text-cyan-400" />
                <span>Pular vícios e silêncios na reprodução</span>
              </label>
            </div>
          </div>

          {/* Card de Autoavaliação (Self-Evaluation Loop do video-use) */}
          <div className="rounded-xl border border-slate-800 bg-[#090E1A] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4" />
                Self-Evaluation Loop (Auditoria Automática)
              </span>
              <span className="font-mono text-xs font-bold text-emerald-400">
                Score: {baseResult.evaluation.score}/100
              </span>
            </div>

            <div className="space-y-1.5">
              {baseResult.evaluation.checks.map((chk) => (
                <div
                  key={chk.id}
                  className="rounded-lg border border-slate-800/90 bg-[#060911] p-2 text-xs flex items-start gap-2"
                >
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 mt-0.5 ${
                      chk.passed ? "text-emerald-400" : "text-amber-400"
                    }`}
                  />
                  <div>
                    <div className="font-semibold text-slate-200">{chk.label}</div>
                    <div className="text-[11px] text-slate-400">{chk.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <MediaLibraryPicker
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        accept={["video", "image"]}
        title="Escolher Vídeo para o Motor Video-Use"
        onPick={(url) => {
          setMediaUrl(url);
          setLibraryOpen(false);
          toast.success("Mídia selecionada da biblioteca!");
        }}
      />
    </div>
  );
}
