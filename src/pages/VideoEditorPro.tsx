import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import {
  Clapperboard,
  Upload,
  Loader2,
  Wand2,
  Send,
  Clock,
  Check,
  Sparkles,
  Images,
  Scissors,
  Smartphone,
  Monitor,
  Square,
  Eye,
  EyeOff,
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Type,
  Mic,
  Palette,
  Film,
  Download,
  Plus,
  Trash2,
  ChevronRight,
  Maximize2,
  Layers,
  Sparkle,
  Compass,
  Image as ImageIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import PlatformIcon from "@/components/PlatformIcon";
import { fetchAccounts, createPost, type ZernioAccount } from "@/services/lateService";
import { apiFetch } from "@/lib/apiClient";
import { invokeEdgeFunction } from "@/services/edgeFunctionDebug";
import { notifyProviderErrorIfQuotaRelated } from "@/services/aiService";
import { useIdioma } from "@/contexts/IdiomaContext";
import { uploadFile, toDirectUrl } from "@/services/cloudinaryService";
import { CapCutTimeline } from "@/components/video-editor/CapCutTimeline";
import { VideoStudioOnboarding } from "@/components/video-editor/VideoStudioOnboarding";
import { SequencePreview } from "@/components/video-editor/SequencePreview";
import { OperationInspector } from "@/components/video-editor/OperationInspector";
import { DelogoRegionPicker } from "@/components/video-editor/DelogoRegionPicker";
import { ClipStrip } from "@/components/video-editor/ClipStrip";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import { newDraft, buildOperationsPayload, type OpDraft } from "@/components/video-editor/opDraft";
import { buildClipJoinOperations, type ClipItem, type ClipTransition } from "@/components/video-editor/ClipItem";
import { OPERATION_META, MANUAL_ADD_OPERATION_TYPES, CATEGORY_ACCENT, type OperationType } from "@/components/video-editor/operationChips";
import { computeContainRect, formatTimecode } from "@/components/video-editor/timelineMath";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const ACCEPTED = ".mp4,.mov,.avi,.webm,.mkv";
const TRIM_EPSILON = 0.05;

const INITIAL_DEMO_CLIPS: ClipItem[] = [
  {
    id: "demo-clip-1",
    url: "/placeholder.svg",
    type: "image",
    name: "01. Gancho Viral (Intro)",
    durationSec: 4,
    transitionToNext: "fade",
  },
  {
    id: "demo-clip-2",
    url: "/placeholder.svg",
    type: "image",
    name: "02. Demonstração Principal",
    durationSec: 6.5,
    transitionToNext: "wipeleft",
  },
  {
    id: "demo-clip-3",
    url: "/placeholder.svg",
    type: "image",
    name: "03. Chamada para Ação (CTA)",
    durationSec: 3.5,
    transitionToNext: "cut",
  },
];

type AspectRatioMode = "9:16" | "16:9" | "1:1" | "4:5";
type SidebarToolTab = "media" | "captions" | "silence" | "effects" | "ai";

const STAGE_LABEL: Record<string, string> = {
  queued: "Na fila...",
  downloading: "Baixando o vídeo...",
  transcribing: "Transcrevendo a fala (legenda automática)...",
  rendering: "Renderizando com FFmpeg...",
  uploading: "Salvando o vídeo...",
  completed: "Concluído",
  failed: "Falhou",
  cancelled: "Cancelado",
};

function parseStepProgress(step: string): { index: number; total: number } | null {
  const match = step.match(/operação (\d+)\/(\d+)/);
  if (!match) return null;
  return { index: Number(match[1]), total: Number(match[2]) };
}

export default function VideoEditorPro() {
  const { idioma } = useIdioma();
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const videoBoxRef = useRef<HTMLDivElement>(null);

  const [projectName, setProjectName] = useState("Projeto CapCut Pro");
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>("9:16");
  const [showSafeZone, setShowSafeZone] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<SidebarToolTab>("media");
  const [showInlineGuide, setShowInlineGuide] = useState(false);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);

  const [duration, setDuration] = useState(14);
  const [nativeSize, setNativeSize] = useState({ width: 1080, height: 1920 });
  const [displayedBoxSize, setDisplayedBoxSize] = useState({ width: 0, height: 0 });
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(4);

  const [clips, setClips] = useState<ClipItem[]>(INITIAL_DEMO_CLIPS);
  const [chips, setChips] = useState<OpDraft[]>(() => [newDraft("burn_captions"), newDraft("silence_trim")]);
  const [selectedChipId, setSelectedChipId] = useState<string | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>("demo-clip-1");
  const [description, setDescription] = useState("");
  const [planning, setPlanning] = useState(false);

  const [running, setRunning] = useState(false);
  const [step, setStep] = useState("");
  const [progress, setProgress] = useState<number | undefined>(undefined);
  const [resultUrl, setResultUrl] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<ZernioAccount[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [caption, setCaption] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    fetchAccounts().then(setAccounts).catch(() => setAccounts([]));
  }, []);

  useEffect(() => {
    const measure = () => {
      const el = videoBoxRef.current;
      if (el) setDisplayedBoxSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [videoUrl, aspectRatio]);

  // Keyboard shortcut: Space toggles play/pause when not in an input/textarea
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
        if (tag !== "input" && tag !== "textarea") {
          e.preventDefault();
          setPlaying((prev) => !prev);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleUpload = async (file: File) => {
    setImporting(true);
    try {
      const uploaded = await uploadFile(file);
      setVideoFile(file);
      setVideoUrl(uploaded.originalUrl);
      resetTimelineState();
      setClips([{ id: `${Date.now()}`, url: uploaded.originalUrl, type: "video", name: file.name }]);
      setProjectName(file.name.replace(/\.[^/.]+$/, ""));
      toast.success("Vídeo importado para a timeline!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar vídeo", { duration: 9000 });
    } finally {
      setImporting(false);
    }
  };

  const handlePickFromLibrary = (url: string) => {
    setVideoUrl(url);
    setVideoFile(null);
    resetTimelineState();
    setClips([{ id: `${Date.now()}`, url, type: "video", name: "Da biblioteca" }]);
    toast.success("Vídeo carregado da biblioteca!");
  };

  const resetTimelineState = () => {
    setDuration(0);
    setTrimStart(0);
    setTrimEnd(0);
    setCurrentTime(0);
    setChips([]);
    setSelectedChipId(null);
    setResultUrl(null);
  };

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error("Cole o link do vídeo");
      return;
    }
    setImporting(true);
    try {
      const res = await apiFetch(`/api/fetch-video?url=${encodeURIComponent(toDirectUrl(url))}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `Erro ${res.status}` }));
        throw new Error(err.error || `Erro ${res.status}`);
      }
      const blob = await res.blob();
      if (!blob.type.startsWith("video/") && blob.size < 1024) {
        throw new Error("O link não devolveu um arquivo de vídeo. Verifique se o compartilhamento é público.");
      }
      const name = url.split("/").pop()?.split("?")[0] || "video.mp4";
      const uploaded = await uploadFile(new File([blob], name, { type: blob.type || "video/mp4" }));
      setVideoUrl(uploaded.originalUrl);
      setVideoFile(null);
      resetTimelineState();
      setClips([{ id: `${Date.now()}`, url: uploaded.originalUrl, type: "video", name }]);
      setProjectName(name.replace(/\.[^/.]+$/, ""));
      toast.success("Vídeo importado pelo link!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar o link", { duration: 9000 });
    } finally {
      setImporting(false);
    }
  };

  const handleLoadedMetadata = (loadedDuration: number, width: number, height: number) => {
    setDuration(loadedDuration);
    setTrimEnd(loadedDuration);
    setNativeSize({ width, height });
    if (width > 0 && height > 0) {
      if (height > width) setAspectRatio("9:16");
      else if (Math.abs(width - height) < 10) setAspectRatio("1:1");
      else setAspectRatio("16:9");
    }
    setClips((prev) => (prev.length > 0 && prev[0].durationSec === undefined ? [{ ...prev[0], durationSec: loadedDuration }, ...prev.slice(1)] : prev));
    const el = videoBoxRef.current;
    if (el) setDisplayedBoxSize({ width: el.clientWidth, height: el.clientHeight });
  };

  const handleClipDuration = (clipId: string, durationSec: number) =>
    setClips((prev) => prev.map((c) => (c.id === clipId && c.durationSec !== durationSec ? { ...c, durationSec } : c)));

  const handleSeek = (t: number) => {
    setCurrentTime(t);
    if (videoRef.current) videoRef.current.currentTime = t;
  };

  const stepForward = (seconds = 1) => {
    const next = Math.min(currentTime + seconds, duration);
    handleSeek(next);
  };

  const stepBackward = (seconds = 1) => {
    const next = Math.max(currentTime - seconds, 0);
    handleSeek(next);
  };

  const addChip = (type: OperationType) => {
    const draft = newDraft(type);
    setChips((prev) => [...prev, draft]);
    setSelectedChipId(draft.id);
    if (type === "burn_captions") setSidebarTab("captions");
    else if (type === "silence_trim") setSidebarTab("silence");
    else if (type === "delogo" || type === "watermark" || type === "chromakey") setSidebarTab("effects");
    toast.success(`Operação "${OPERATION_META[type].label}" adicionada!`);
  };

  const removeChip = (id: string) => {
    setChips((prev) => prev.filter((c) => c.id !== id));
    setSelectedChipId((cur) => (cur === id ? null : cur));
  };

  const updateChip = (id: string, patch: Partial<OpDraft>) =>
    setChips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const reorderChips = (from: number, to: number) =>
    setChips((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });

  // Split tool at playhead
  const handleSplitAtPlayhead = () => {
    if (!videoUrl || duration <= 0) return;
    if (currentTime <= trimStart + TRIM_EPSILON || currentTime >= trimEnd - TRIM_EPSILON) {
      toast.info("Posicione a agulha dentro do clipe para dividir.");
      return;
    }
    const oldEnd = trimEnd;
    setTrimEnd(currentTime);
    const newClip: ClipItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      url: videoUrl,
      type: "video",
      name: `Corte (${formatTimecode(currentTime)})`,
      durationSec: oldEnd - currentTime,
    };
    setClips((prev) => [...prev, newClip]);
    toast.success(`Clipe dividido em ${formatTimecode(currentTime)}!`);
  };

  const selectedChip = chips.find((c) => c.id === selectedChipId) ?? null;
  const selectedClip = clips.find((c) => c.id === selectedClipId) ?? null;
  const videoContentRect = useMemo(() => computeContainRect(displayedBoxSize, nativeSize), [displayedBoxSize, nativeSize]);

  const handlePlanFromText = async () => {
    if (!description.trim()) {
      toast.error("Descreva a edição desejada");
      return;
    }
    setPlanning(true);
    try {
      const { data, error } = await invokeEdgeFunction<{
        operations?: Record<string, unknown>[];
        notes?: string;
        error?: string;
        code?: string;
        provider?: "gemini" | "openai" | "openrouter";
      }>("video-edit-plan", { description, language: idioma });
      if (error || !data?.operations) {
        const errMsg = data?.error || "Não consegui interpretar o pedido de edição";
        notifyProviderErrorIfQuotaRelated(errMsg, data?.provider || "gemini");
        throw new Error(errMsg);
      }

      let addedChips = 0;
      for (const op of data.operations) {
        if (op.type === "trim") {
          if (op.start !== undefined) setTrimStart(Number(op.start));
          if (op.end !== undefined) setTrimEnd(Number(op.end));
          continue;
        }
        const d = newDraft(op.type as OperationType);
        const style = (op.style as Record<string, unknown>) || {};
        const parsed: OpDraft = {
          ...d,
          fontSize: style.fontSize !== undefined ? String(style.fontSize) : undefined,
          color: typeof style.color === "string" ? style.color : undefined,
          highlightColor: typeof style.highlightColor === "string" ? style.highlightColor : undefined,
          maxWords: style.maxWords !== undefined ? String(style.maxWords) : undefined,
          imageUrl: typeof op.imageUrl === "string" ? op.imageUrl : undefined,
          position: typeof op.position === "string" ? op.position : undefined,
          x: op.x !== undefined ? String(op.x) : undefined,
          y: op.y !== undefined ? String(op.y) : undefined,
          width: op.width !== undefined ? String(op.width) : undefined,
          height: op.height !== undefined ? String(op.height) : undefined,
          keyColor: typeof op.keyColor === "string" ? op.keyColor : undefined,
          similarity: op.similarity !== undefined ? String(op.similarity) : undefined,
          blend: op.blend !== undefined ? String(op.blend) : undefined,
          backgroundColor: typeof op.backgroundColor === "string" ? op.backgroundColor : undefined,
          thresholdDb: op.thresholdDb !== undefined ? String(op.thresholdDb) : undefined,
          minSilenceDurationSec: op.minSilenceDurationSec !== undefined ? String(op.minSilenceDurationSec) : undefined,
          paddingSec: op.paddingSec !== undefined ? String(op.paddingSec) : undefined,
        };
        setChips((prev) => [...prev, parsed]);
        addedChips++;
      }

      if (data.notes) toast.message("Aviso da IA", { description: data.notes, duration: 10000 });
      toast.success(`${addedChips} operações adicionadas pela IA! Revise na timeline.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao interpretar o pedido";
      notifyProviderErrorIfQuotaRelated(msg, "gemini");
      toast.error(msg, { duration: 9000 });
    } finally {
      setPlanning(false);
    }
  };

  const pollStatus = async (jobId: string) => {
    const maxAttempts = 200;
    const inicio = Date.now();
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const res = await apiFetch("/api/video-edit-status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId }),
        });
        const data = await res.json();
        if (data.status === "done" && data.videoUrl) {
          setResultUrl(data.videoUrl);
          setSelectedClipId(null);
          setSelectedChipId(null);
          toast.success("Vídeo renderizado com sucesso! Botão de download liberado. 🚀");
          return;
        }
        if (data.status === "error") {
          throw new Error(data.failedStage ? `${STAGE_LABEL[data.failedStage] ?? data.failedStage}: ${data.error || "falhou"}` : data.error || "A edição falhou");
        }
        const min = Math.floor((Date.now() - inicio) / 60000);
        const seg = Math.floor(((Date.now() - inicio) % 60000) / 1000);
        const decorrido = min > 0 ? `${min}min${String(seg).padStart(2, "0")}` : `${seg}s`;
        const base = data.step || STAGE_LABEL[data.stage] || (data.status === "processing" ? "Processando..." : "Na fila...");
        setStep(`${base} · ${decorrido}`);
        setProgress(Math.min(10 + Math.round((i / maxAttempts) * 85), 95));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao acompanhar a edição", { duration: 9000 });
        return;
      }
    }
    toast.error("Tempo limite de 10 minutos atingido no processamento.", { duration: 14000 });
  };

  const handleDownloadResult = async () => {
    if (!resultUrl) return;
    toast.loading("Iniciando download do vídeo...", { id: "download-video" });
    try {
      const res = await fetch(resultUrl);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeProject = projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "video-final";
      a.download = `${safeProject}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Download do vídeo concluído com sucesso!", { id: "download-video" });
    } catch {
      const a = document.createElement("a");
      a.href = resultUrl;
      a.target = "_blank";
      a.rel = "noreferrer";
      a.download = "video-final.mp4";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast.success("Download iniciado!", { id: "download-video" });
    }
  };

  const handleRun = async () => {
    const effectiveVideoUrl = videoUrl || (clips.find((c) => c.type === "video")?.url ?? "");
    if (!effectiveVideoUrl) {
      toast.error("Importe ao menos um vídeo para começar.");
      return;
    }
    if (clips.length > 0 && clips[0].type !== "video") {
      toast.error("O primeiro clipe precisa ser um vídeo.");
      return;
    }
    if (!videoUrl && effectiveVideoUrl) {
      setVideoUrl(effectiveVideoUrl);
    }
    const trimmed = trimStart > TRIM_EPSILON || trimEnd < duration - TRIM_EPSILON;
    const joinOps = buildClipJoinOperations(clips);
    if (chips.length === 0 && !trimmed && joinOps.length === 0) {
      toast.error("Adicione ao menos uma operação ou ajuste o corte antes de exportar.");
      return;
    }
    setRunning(true);
    setResultUrl(null);
    setProgress(0);
    setStep(clips.length > 1 ? `Iniciando união de ${clips.length} clipes com FFmpeg...` : "Iniciando renderização FFmpeg...");
    try {
      const operations: Record<string, unknown>[] = [];
      if (trimmed) operations.push({ type: "trim", start: trimStart, end: trimEnd });
      operations.push(...joinOps);
      operations.push(...buildOperationsPayload(chips));

      const { data, error } = await invokeEdgeFunction<{ jobId?: string; error?: string }>("video-edit-run", { videoUrl: effectiveVideoUrl, operations });
      if (error || !data?.jobId) throw new Error(data?.error || "Não consegui iniciar o job de edição");
      await pollStatus(data.jobId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao rodar a edição", { duration: 9000 });
    } finally {
      setRunning(false);
      setStep("");
    }
  };

  const toggleAccount = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handlePublish = async () => {
    if (!resultUrl) {
      toast.error("Exporte o vídeo final antes de publicar.");
      return;
    }
    if (selected.size === 0) {
      toast.error("Selecione ao menos um canal para publicar.");
      return;
    }
    setPublishing(true);
    try {
      await createPost({
        content: caption,
        platforms: [],
        accounts,
        selectedAccountIds: [...selected],
        mediaUrl: resultUrl,
        mediaType: "video",
        publishNow: !scheduleAt,
        scheduledAt: scheduleAt || undefined,
      });
      toast.success(scheduleAt ? "Vídeo agendado com sucesso! 🗓️" : "Vídeo publicado nas redes! 🚀");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao publicar");
    } finally {
      setPublishing(false);
    }
  };

  const stepProgress = parseStepProgress(step);

  // Aspect Ratio styles for the preview container
  const aspectClass = {
    "9:16": "w-[270px] sm:w-[310px] md:w-[330px] aspect-[9/16]",
    "16:9": "w-full max-w-[560px] aspect-[16/9]",
    "1:1": "w-[320px] sm:w-[380px] aspect-square",
    "4:5": "w-[300px] sm:w-[350px] aspect-[4/5]",
  }[aspectRatio];

  return (
    <div className="flex flex-col min-h-[calc(100vh-4.5rem)] bg-[#07090E] text-slate-100 rounded-xl overflow-hidden border border-slate-800/80 shadow-2xl">
      {/* ── CapCut Pro Studio Top Bar ─────────────────────────────── */}
      <header className="h-14 px-4 bg-[#0D111A] border-b border-slate-800/90 flex items-center justify-between gap-4 shrink-0 select-none">
        {/* Left: Project Branding & Name */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 shrink-0">
            <Clapperboard className="w-4 h-4 text-white" />
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <input
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              className="bg-transparent hover:bg-slate-800/50 focus:bg-slate-800 px-2 py-1 rounded text-sm font-semibold text-slate-100 truncate border border-transparent focus:border-cyan-500 outline-none transition-colors"
              title="Clique para renomear o projeto"
            />
            <span className="text-xs text-slate-500 hidden sm:inline-block shrink-0">
              {clips.length} {clips.length === 1 ? "clipe" : "clipes"} · {formatTimecode(duration)}
            </span>
          </div>
        </div>

        {/* Center: Aspect Ratio & Safe Zone Selector */}
        <div className="flex items-center gap-1.5 bg-[#080B12] p-1 rounded-lg border border-slate-800/80">
          <button
            onClick={() => setAspectRatio("9:16")}
            className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-all ${
              aspectRatio === "9:16" ? "bg-cyan-500 text-slate-950 shadow-sm" : "text-slate-400 hover:text-slate-200"
            }`}
            title="9:16 - TikTok, Instagram Reels, YouTube Shorts"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span className="hidden md:inline">9:16</span>
          </button>
          <button
            onClick={() => setAspectRatio("16:9")}
            className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-all ${
              aspectRatio === "16:9" ? "bg-cyan-500 text-slate-950 shadow-sm" : "text-slate-400 hover:text-slate-200"
            }`}
            title="16:9 - YouTube, Vídeo Horizontal"
          >
            <Monitor className="w-3.5 h-3.5" />
            <span className="hidden md:inline">16:9</span>
          </button>
          <button
            onClick={() => setAspectRatio("1:1")}
            className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-all ${
              aspectRatio === "1:1" ? "bg-cyan-500 text-slate-950 shadow-sm" : "text-slate-400 hover:text-slate-200"
            }`}
            title="1:1 - Feed Quadrado"
          >
            <Square className="w-3.5 h-3.5" />
            <span className="hidden md:inline">1:1</span>
          </button>
          <button
            onClick={() => setAspectRatio("4:5")}
            className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-all ${
              aspectRatio === "4:5" ? "bg-cyan-500 text-slate-950 shadow-sm" : "text-slate-400 hover:text-slate-200"
            }`}
            title="4:5 - Retrato Instagram"
          >
            <span className="text-[11px] font-bold">4:5</span>
          </button>

          <div className="w-px h-4 bg-slate-800 mx-0.5" />

          {/* Safe Margins Toggle */}
          <button
            onClick={() => setShowSafeZone((v) => !v)}
            className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-all ${
              showSafeZone ? "bg-slate-800 text-cyan-400" : "text-slate-500 hover:text-slate-300"
            }`}
            title="Alternar margens de segurança do TikTok/Reels"
          >
            {showSafeZone ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden lg:inline">Margens TikTok</span>
          </button>
        </div>

        {/* Right: Guide, Demo & Export Action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowInlineGuide((v) => !v)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showInlineGuide
                ? "border-cyan-500/60 bg-cyan-500/15 text-cyan-300"
                : "border-slate-700 bg-slate-900/90 text-slate-200 hover:border-cyan-500/40 hover:text-cyan-300"
            }`}
            title="Abrir Guia Passo a Passo do CapCut Pro"
          >
            <Compass className="w-3.5 h-3.5 text-cyan-400" />
            <span>{showInlineGuide ? "Ocultar Guia" : "Guia Passo a Passo"}</span>
          </button>

          {resultUrl && (
            <Button
              onClick={() => void handleDownloadResult()}
              size="sm"
              className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 shadow-lg shadow-emerald-500/30 border-0 gap-1.5 animate-pulse"
            >
              <Download className="w-4 h-4 text-slate-950" />
              <span>Baixar Vídeo (MP4)</span>
            </Button>
          )}

          {(videoUrl || clips.length > 0) && (
            <Button
              onClick={() => void handleRun()}
              disabled={running}
              size="sm"
              className="bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-semibold px-4 shadow-lg shadow-cyan-500/25 border-0 gap-1.5"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-950" /> : <Wand2 className="w-3.5 h-3.5 text-slate-950" />}
              {running ? "Renderizando..." : clips.length > 1 ? "Juntar Clipes & Exportar" : "Exportar Vídeo"}
            </Button>
          )}
        </div>
      </header>

      {showInlineGuide && (
        <div className="p-3 sm:p-4 bg-[#080B12] border-b border-slate-800/80">
          <VideoStudioOnboarding
            open={showInlineGuide}
            onOpenChange={setShowInlineGuide}
          />
        </div>
      )}

      {/* ── Main Workspace Body ───────────────────────────────────── */}
      {!videoUrl ? (
        /* Empty State / Welcome Screen */
        <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="max-w-lg w-full bg-[#0F1420] border border-slate-800 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 flex items-center justify-center mx-auto shadow-inner">
              <Clapperboard className="w-7 h-7" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xl font-bold text-slate-100">Estúdio de Edição Profissional</h2>
              <p className="text-sm text-slate-400">
                Trabalhe no estilo CapCut: junte clipes, crie legendas automáticas com karaokê, corte pausas de silêncio e remova marcas d'água.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <Button
                onClick={() => inputRef.current?.click()}
                disabled={importing}
                className="w-full bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold gap-2 h-11"
              >
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                Upload do Computador
              </Button>

              <Button
                onClick={() => setLibraryOpen(true)}
                disabled={importing}
                variant="outline"
                className="w-full border-slate-700 hover:bg-slate-800 text-slate-200 gap-2 h-11"
              >
                <Images className="w-4 h-4 text-cyan-400" />
                Da Biblioteca
              </Button>
            </div>

            <Button
              type="button"
              onClick={() => setShowInlineGuide((v) => !v)}
              variant="outline"
              className="w-full border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 font-semibold gap-2 h-10 text-xs"
            >
              <Compass className="w-4 h-4 text-cyan-400" />
              {showInlineGuide ? "Ocultar Guia Passo a Passo (Tour CapCut)" : "Ver Guia Passo a Passo da Nova Timeline"}
            </Button>

            <input
              ref={inputRef}
              type="file"
              accept={ACCEPTED}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUpload(f);
              }}
            />

            <div className="relative flex items-center justify-center">
              <div className="border-t border-slate-800 w-full" />
              <span className="bg-[#0F1420] px-3 text-[11px] text-slate-500 uppercase tracking-wider font-semibold">
                ou link direto
              </span>
            </div>

            <div className="flex gap-2">
              <Input
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleImportLink()}
                placeholder="Link do Google Drive ou MP4 direto"
                className="bg-slate-900/80 border-slate-800 text-sm placeholder:text-slate-600 focus:border-cyan-500"
              />
              <Button
                onClick={handleImportLink}
                disabled={importing}
                variant="outline"
                className="border-slate-800 hover:bg-slate-800 text-slate-200 shrink-0"
              >
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : "Importar"}
              </Button>
            </div>

            <div className="pt-1 flex flex-wrap items-center justify-center gap-4 text-xs text-slate-500">
              <span className="flex items-center gap-1">
                <Check className="w-3.5 h-3.5 text-cyan-500" /> Karaokê com IA
              </span>
              <span className="flex items-center gap-1">
                <Check className="w-3.5 h-3.5 text-cyan-500" /> Corte de Silêncio
              </span>
              <span className="flex items-center gap-1">
                <Check className="w-3.5 h-3.5 text-cyan-500" /> Delogo Visual
              </span>
            </div>
          </div>
        </div>
      ) : (
        /* Loaded CapCut Studio Interface */
        <div className="flex-1 flex flex-col min-h-0">
          {/* Top Workbench: 3 Columns (Left Drawer, Center Monitor, Right Inspector) */}
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 border-b border-slate-800/80">
            {/* 1. Left Dock: Tools & Media Drawer (3 cols on desktop) */}
            <div className="lg:col-span-3 border-r border-slate-800/80 bg-[#0A0D15] flex flex-col min-h-0">
              {/* Tool tabs */}
              <div className="flex border-b border-slate-800/80 bg-[#0D111A] p-1 gap-1 overflow-x-auto shrink-0">
                <button
                  onClick={() => setSidebarTab("media")}
                  className={`flex-1 min-w-[54px] py-2 px-1 rounded-md text-xs font-medium flex flex-col items-center gap-1 transition-all ${
                    sidebarTab === "media" ? "bg-slate-800 text-cyan-400" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Film className="w-4 h-4" />
                  <span>Mídia</span>
                </button>
                <button
                  onClick={() => setSidebarTab("captions")}
                  className={`flex-1 min-w-[54px] py-2 px-1 rounded-md text-xs font-medium flex flex-col items-center gap-1 transition-all ${
                    sidebarTab === "captions" ? "bg-slate-800 text-cyan-400" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Type className="w-4 h-4" />
                  <span>Legendas</span>
                </button>
                <button
                  onClick={() => setSidebarTab("silence")}
                  className={`flex-1 min-w-[54px] py-2 px-1 rounded-md text-xs font-medium flex flex-col items-center gap-1 transition-all ${
                    sidebarTab === "silence" ? "bg-slate-800 text-cyan-400" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Scissors className="w-4 h-4" />
                  <span>Silêncio</span>
                </button>
                <button
                  onClick={() => setSidebarTab("effects")}
                  className={`flex-1 min-w-[54px] py-2 px-1 rounded-md text-xs font-medium flex flex-col items-center gap-1 transition-all ${
                    sidebarTab === "effects" ? "bg-slate-800 text-cyan-400" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Sparkle className="w-4 h-4" />
                  <span>Efeitos</span>
                </button>
                <button
                  onClick={() => setSidebarTab("ai")}
                  className={`flex-1 min-w-[54px] py-2 px-1 rounded-md text-xs font-medium flex flex-col items-center gap-1 transition-all ${
                    sidebarTab === "ai" ? "bg-slate-800 text-cyan-400" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>IA</span>
                </button>
              </div>

              {/* Tab Content Panel */}
              <div className="flex-1 p-4 overflow-y-auto space-y-4">
                {sidebarTab === "media" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase text-slate-400 tracking-wider">Pool de Clipes</h3>
                      <span className="text-xs text-slate-500">{clips.length} carregados</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        onClick={() => inputRef.current?.click()}
                        disabled={importing}
                        size="sm"
                        variant="outline"
                        className="border-slate-800 hover:bg-slate-800 text-xs gap-1.5 h-9"
                      >
                        <Plus className="w-3.5 h-3.5" /> Adicionar
                      </Button>
                      <Button
                        onClick={() => setLibraryOpen(true)}
                        disabled={importing}
                        size="sm"
                        variant="outline"
                        className="border-slate-800 hover:bg-slate-800 text-xs gap-1.5 h-9"
                      >
                        <Images className="w-3.5 h-3.5" /> Biblioteca
                      </Button>
                    </div>

                    {resultUrl && (
                      <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                            <Check className="w-4 h-4 text-emerald-400" /> Vídeo Unido Pronto!
                          </span>
                          <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">MP4</span>
                        </div>
                        <Button
                          onClick={() => void handleDownloadResult()}
                          size="sm"
                          className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold gap-1.5 h-8 text-xs shadow-md shadow-emerald-500/20"
                        >
                          <Download className="w-3.5 h-3.5" /> Baixar Vídeo Unido (MP4)
                        </Button>
                      </div>
                    )}

                    {clips.length >= 2 && !resultUrl && (
                      <div className="p-3 rounded-xl border border-cyan-500/30 bg-cyan-500/10 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-cyan-300 flex items-center gap-1.5">
                            <Film className="w-3.5 h-3.5" /> {clips.length} clipes na fila de união
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          Todos os clipes abaixo serão emendados em sequência com as transições configuradas.
                        </p>
                        <Button
                          onClick={() => void handleRun()}
                          disabled={running}
                          size="sm"
                          className="w-full bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-semibold gap-1.5 h-8 text-xs shadow-md shadow-cyan-500/20"
                        >
                          {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                          {running ? "Juntando clipes..." : "Juntar Clipes & Gerar Vídeo"}
                        </Button>
                      </div>
                    )}

                    <ClipStrip clips={clips} onChange={setClips} />
                  </div>
                )}

                {sidebarTab === "captions" && (
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <h3 className="text-xs font-semibold uppercase text-slate-400 tracking-wider">Legenda com Karaokê</h3>
                      <p className="text-xs text-slate-500">
                        Transcreve a fala com Whisper e destaca cada palavra falada no momento exato no estilo TikTok/Reels.
                      </p>
                    </div>

                    <Button
                      onClick={() => addChip("burn_captions")}
                      className="w-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/20 text-xs font-semibold gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" /> Inserir Trilha de Legenda
                    </Button>

                    <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800/80 space-y-2 text-xs text-slate-400">
                      <p className="font-medium text-slate-300">💡 Dica de Estilo:</p>
                      <ul className="list-disc list-inside space-y-1 text-slate-400">
                        <li>Fundo translúcido para alto contraste</li>
                        <li>Destaque amarelo ouro (#FFD60A) ou ciano</li>
                        <li>2 a 4 palavras por vez para dinamismo</li>
                      </ul>
                    </div>
                  </div>
                )}

                {sidebarTab === "silence" && (
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <h3 className="text-xs font-semibold uppercase text-slate-400 tracking-wider">Corte de Silêncio</h3>
                      <p className="text-xs text-slate-500">
                        Elimina pausas mortas, respirações e hesitações do orador automaticamente.
                      </p>
                    </div>

                    <Button
                      onClick={() => addChip("silence_trim")}
                      className="w-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20 text-xs font-semibold gap-1.5"
                    >
                      <Scissors className="w-3.5 h-3.5" /> Ativar Corte de Silêncio
                    </Button>
                  </div>
                )}

                {sidebarTab === "effects" && (
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <h3 className="text-xs font-semibold uppercase text-slate-400 tracking-wider">Efeitos & Ajustes</h3>
                      <p className="text-xs text-slate-500">Selecione uma ferramenta para aplicar sobre o vídeo:</p>
                    </div>

                    <div className="space-y-2">
                      <button
                        onClick={() => addChip("delogo")}
                        className="w-full text-left p-2.5 rounded-lg border border-slate-800 bg-slate-900/40 hover:bg-slate-800/60 transition-colors flex items-center justify-between"
                      >
                        <div>
                          <div className="text-xs font-medium text-slate-200">Remover Marca d'Água (Delogo)</div>
                          <div className="text-[11px] text-slate-500">Seletor visual direto no player</div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-600" />
                      </button>

                      <button
                        onClick={() => addChip("chromakey")}
                        className="w-full text-left p-2.5 rounded-lg border border-slate-800 bg-slate-900/40 hover:bg-slate-800/60 transition-colors flex items-center justify-between"
                      >
                        <div>
                          <div className="text-xs font-medium text-slate-200">Chroma Key (Fundo Verde)</div>
                          <div className="text-[11px] text-slate-500">Substituição de cor de fundo</div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-600" />
                      </button>

                      <button
                        onClick={() => addChip("watermark")}
                        className="w-full text-left p-2.5 rounded-lg border border-slate-800 bg-slate-900/40 hover:bg-slate-800/60 transition-colors flex items-center justify-between"
                      >
                        <div>
                          <div className="text-xs font-medium text-slate-200">Marca d'Água Própria</div>
                          <div className="text-[11px] text-slate-500">Logo com controle de opacidade</div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-600" />
                      </button>

                      <button
                        onClick={() => addChip("audio_track")}
                        className="w-full text-left p-2.5 rounded-lg border border-slate-800 bg-slate-900/40 hover:bg-slate-800/60 transition-colors flex items-center justify-between"
                      >
                        <div>
                          <div className="text-xs font-medium text-slate-200">Trilha Sonora / Música</div>
                          <div className="text-[11px] text-slate-500">Mixagem de áudio de fundo</div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-600" />
                      </button>
                    </div>
                  </div>
                )}

                {sidebarTab === "ai" && (
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <h3 className="text-xs font-semibold uppercase text-slate-400 tracking-wider">Diretor IA</h3>
                      <p className="text-xs text-slate-500">Descreva o que deseja e a IA configura as ferramentas.</p>
                    </div>

                    <Textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Ex: corta os primeiros 3 segundos, adiciona legenda dinâmica amarela e corta os silêncios."
                      className="bg-slate-900 border-slate-800 text-xs min-h-[90px] focus:border-cyan-500"
                    />

                    <Button
                      onClick={handlePlanFromText}
                      disabled={planning}
                      size="sm"
                      className="w-full bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs gap-1.5"
                    >
                      {planning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      Montar com IA
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {/* 2. Center Monitor: Preview Canvas & Safe Zones (6 cols on desktop) */}
            <div className="lg:col-span-6 bg-[#07090E] flex flex-col min-h-0 relative">
              {resultUrl && (
                <div className="mx-4 mt-3 p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-300 shadow-lg shrink-0 z-10">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                      <Check className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="font-semibold text-emerald-200 text-sm">Vídeo renderizado com sucesso!</p>
                      <p className="text-[11px] text-emerald-400/90">
                        {clips.length > 1 ? `Todos os ${clips.length} clipes foram unidos em um único arquivo MP4 pronto para download.` : "Seu vídeo editado está pronto para salvar ou publicar."}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      onClick={() => void handleDownloadResult()}
                      size="sm"
                      className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold gap-1.5 h-9 px-4 shadow"
                    >
                      <Download className="w-4 h-4" /> Baixar Vídeo MP4
                    </Button>
                    <a
                      href={resultUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-2 rounded-lg border border-emerald-500/40 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-500/20 text-xs font-medium"
                    >
                      Abrir link
                    </a>
                  </div>
                </div>
              )}
              <div className="flex-1 flex items-center justify-center p-4 relative overflow-hidden">
                {/* The Player Container matching the selected Aspect Ratio */}
                <div
                  ref={videoBoxRef}
                  className={`relative rounded-xl overflow-hidden bg-black shadow-2xl border border-slate-800 flex items-center justify-center ${aspectClass}`}
                >
                  <SequencePreview
                    clips={clips}
                    firstClipRange={{ start: trimStart, end: trimEnd }}
                    playing={playing}
                    onPlayingChange={setPlaying}
                    activeVideoRef={videoRef}
                    onFirstClipMetadata={handleLoadedMetadata}
                    onClipDurationMeasured={handleClipDuration}
                    onFirstClipTime={setCurrentTime}
                    overlay={
                      selectedChip?.type === "delogo" && !playing ? (
                        <div
                          className="absolute pointer-events-auto"
                          style={{
                            left: videoContentRect.x,
                            top: videoContentRect.y,
                            width: videoContentRect.width,
                            height: videoContentRect.height,
                          }}
                        >
                          <DelogoRegionPicker
                            region={{
                              x: Number(selectedChip.x ?? 0),
                              y: Number(selectedChip.y ?? 0),
                              width: Number(selectedChip.width) || Math.round(nativeSize.width * 0.25) || 100,
                              height: Number(selectedChip.height) || Math.round(nativeSize.height * 0.15) || 60,
                            }}
                            onChange={(r) =>
                              updateChip(selectedChip.id, {
                                x: String(r.x),
                                y: String(r.y),
                                width: String(r.width),
                                height: String(r.height),
                              })
                            }
                            displayedSize={{ width: videoContentRect.width, height: videoContentRect.height }}
                            nativeSize={nativeSize}
                          />
                        </div>
                      ) : undefined
                    }
                  />

                  {/* TikTok / Reels Safe Margins Overlay */}
                  {showSafeZone && aspectRatio === "9:16" && (
                    <div className="absolute inset-0 pointer-events-none z-10 border border-cyan-500/20">
                      {/* Top Bar Safe boundary */}
                      <div className="absolute top-0 inset-x-0 h-16 border-b border-dashed border-cyan-500/30 flex items-center justify-center">
                        <span className="text-[10px] text-cyan-400/60 font-mono">Margem Superior (Busca/Tabs)</span>
                      </div>

                      {/* Right engagement icons column */}
                      <div className="absolute top-20 right-0 bottom-24 w-12 border-l border-dashed border-cyan-500/30 flex flex-col items-center justify-center gap-3">
                        <div className="w-5 h-5 rounded-full border border-cyan-500/40 opacity-40" />
                        <div className="w-5 h-5 rounded-full border border-cyan-500/40 opacity-40" />
                        <div className="w-5 h-5 rounded-full border border-cyan-500/40 opacity-40" />
                        <div className="w-5 h-5 rounded-full border border-cyan-500/40 opacity-40" />
                      </div>

                      {/* Bottom caption & sound boundary */}
                      <div className="absolute bottom-0 inset-x-0 h-24 border-t border-dashed border-cyan-500/30 flex items-center justify-center bg-gradient-to-t from-black/40 to-transparent">
                        <span className="text-[10px] text-cyan-400/60 font-mono">Área da Legenda & Áudio</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Player Transport & Timecode Bar */}
              <div className="h-12 px-4 bg-[#0A0D15] border-t border-slate-800/80 flex items-center justify-between gap-4 shrink-0 select-none">
                {/* Timecode Digital display */}
                <div className="font-mono text-xs tabular-nums text-cyan-400 font-semibold tracking-wider flex items-center gap-1.5">
                  <span>{formatTimecode(currentTime)}</span>
                  <span className="text-slate-600">/</span>
                  <span className="text-slate-400">{formatTimecode(duration)}</span>
                </div>

                {/* Center playback transport controls */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => stepBackward(1)}
                    className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors text-xs font-mono"
                    title="Voltar 1 segundo"
                  >
                    -1s
                  </button>

                  <button
                    onClick={() => setPlaying((p) => !p)}
                    className="w-8 h-8 rounded-full bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center justify-center shadow-md transition-all active:scale-95"
                    title="Reproduzir / Pausar (Espaço)"
                  >
                    {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                  </button>

                  <button
                    onClick={() => stepForward(1)}
                    className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors text-xs font-mono"
                    title="Avançar 1 segundo"
                  >
                    +1s
                  </button>
                </div>

                {/* Right controls: Mute, Loop, Split */}
                <div className="flex items-center gap-1 text-slate-400">
                  <button
                    onClick={() => setMuted((m) => !m)}
                    className={`p-1.5 rounded hover:bg-slate-800 transition-colors ${muted ? "text-red-400" : "hover:text-slate-200"}`}
                    title={muted ? "Desmutar" : "Mutar"}
                  >
                    {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>

                  <button
                    onClick={handleSplitAtPlayhead}
                    className="p-1.5 rounded hover:bg-slate-800 hover:text-cyan-400 transition-colors"
                    title="Dividir clipe no ponto atual da agulha (Split)"
                  >
                    <Scissors className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* 3. Right Panel: Inspector & Publishing (3 cols on desktop) */}
            <div className="lg:col-span-3 border-l border-slate-800/80 bg-[#0A0D15] flex flex-col min-h-0">
              <div className="p-3 border-b border-slate-800/80 bg-[#0D111A] flex items-center justify-between shrink-0">
                <h3 className="text-xs font-semibold uppercase text-slate-300 tracking-wider">
                  {selectedChip
                    ? "Inspetor de Efeito"
                    : selectedClip
                    ? "Propriedades do Clipe"
                    : "Publicação & Saída"}
                </h3>
                {selectedChip && (
                  <button
                    onClick={() => removeChip(selectedChip.id)}
                    className="text-xs text-red-400 hover:text-red-300 flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" /> Excluir
                  </button>
                )}
                {selectedClip && !selectedChip && (
                  <button
                    onClick={() => {
                      if (clips.length <= 1) {
                        toast.error("O projeto precisa ter ao menos um clipe.");
                        return;
                      }
                      setClips((prev) => prev.filter((c) => c.id !== selectedClip.id));
                      setSelectedClipId(null);
                    }}
                    className="text-xs text-red-400 hover:text-red-300 flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" /> Excluir
                  </button>
                )}
              </div>

              <div className="flex-1 p-4 overflow-y-auto space-y-4">
                {/* Card de Vídeo Pronto e Download SEMPRE visível quando resultUrl existir */}
                {resultUrl && (
                  <div className="p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                        <Check className="w-4 h-4 text-emerald-400" /> Vídeo Pronto para Baixar
                      </span>
                      <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                        MP4
                      </span>
                    </div>

                    <video src={resultUrl} controls className="w-full rounded-lg border border-emerald-500/30 bg-black max-h-40" />

                    <div className="flex flex-col gap-2">
                      <Button
                        onClick={() => void handleDownloadResult()}
                        size="sm"
                        className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold gap-1.5 h-10 text-xs shadow-md shadow-emerald-500/25"
                      >
                        <Download className="w-4 h-4 text-slate-950" /> Baixar Vídeo MP4 Agora
                      </Button>
                      <a
                        href={resultUrl}
                        download={`${projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "video-editado"}.mp4`}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-center text-xs text-slate-300 hover:text-white hover:border-slate-600 transition-colors"
                      >
                        Abrir link direto do arquivo
                      </a>
                    </div>
                  </div>
                )}

                {selectedChip ? (
                  <OperationInspector draft={selectedChip} onChange={(patch) => updateChip(selectedChip.id, patch)} />
                ) : selectedClip ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <span className="text-xs font-semibold text-cyan-400 flex items-center gap-1.5 truncate max-w-[170px]">
                        {selectedClip.type === "video" ? <Film className="w-3.5 h-3.5 shrink-0" /> : <ImageIcon className="w-3.5 h-3.5 shrink-0" />}
                        {selectedClip.name}
                      </span>
                      <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                        {selectedClip.type}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-slate-400">Nome do Clipe</label>
                      <Input
                        value={selectedClip.name}
                        onChange={(e) =>
                          setClips((prev) =>
                            prev.map((c) => (c.id === selectedClip.id ? { ...c, name: e.target.value } : c)),
                          )
                        }
                        className="bg-slate-900 border-slate-800 text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-slate-400">Duração (segundos)</label>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          step="0.1"
                          min="0.5"
                          value={selectedClip.durationSec ?? 3}
                          onChange={(e) => {
                            const val = Math.max(0.2, Number(e.target.value));
                            setClips((prev) =>
                              prev.map((c) => (c.id === selectedClip.id ? { ...c, durationSec: val } : c)),
                            );
                          }}
                          className="bg-slate-900 border-slate-800 text-xs font-mono"
                        />
                        <span className="text-xs text-slate-500 font-mono">seg</span>
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Você também pode puxar as alças laterais amarelas do clipe na timeline.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-slate-400">Transição com o Próximo Clipe</label>
                      <select
                        value={selectedClip.transitionToNext || "cut"}
                        onChange={(e) =>
                          setClips((prev) =>
                            prev.map((c) =>
                              c.id === selectedClip.id
                                ? { ...c, transitionToNext: e.target.value as ClipTransition }
                                : c,
                            ),
                          )
                        }
                        className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 outline-none"
                      >
                        <option value="cut">Corte seco (padrão)</option>
                        <option value="fade">Fade (Dissolver suave)</option>
                        <option value="wipeleft">Wipe ← (Deslizar para esquerda)</option>
                        <option value="wiperight">Wipe → (Deslizar para direita)</option>
                      </select>
                    </div>

                    <div className="pt-2">
                      <Button
                        onClick={() => setSelectedClipId(null)}
                        variant="outline"
                        size="sm"
                        className="w-full border-slate-800 text-xs text-slate-400 hover:text-slate-200"
                      >
                        Concluir Ajuste do Clipe
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {!resultUrl && (
                      <div className="p-4 rounded-xl border border-dashed border-slate-800 text-center space-y-2">
                        <Clapperboard className="w-8 h-8 text-slate-600 mx-auto" />
                        <p className="text-xs text-slate-400">
                          Selecione um clipe ou efeito na timeline para editar parâmetros ou exporte para gerar o arquivo final.
                        </p>
                      </div>
                    )}

                    {/* Social Post & Scheduling */}
                    <div className="border-t border-slate-800/80 pt-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                          <Send className="w-3.5 h-3.5 text-cyan-400" /> Canais Conectados
                        </span>
                        <span className="text-[11px] text-slate-500">{accounts.length} disponíveis</span>
                      </div>

                      {accounts.length === 0 ? (
                        <p className="text-xs text-slate-500">Conecte suas redes na aba "Canais" para publicar.</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {accounts.map((acc) => {
                            const id = acc._id!;
                            const on = selected.has(id);
                            return (
                              <button
                                key={id}
                                onClick={() => toggleAccount(id)}
                                className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs transition-colors ${
                                  on
                                    ? "border-cyan-500 bg-cyan-500/10 text-cyan-300"
                                    : "border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200"
                                }`}
                              >
                                <PlatformIcon platform={acc.platform || ""} size={12} />
                                <span className="truncate max-w-[90px]">{acc.name || acc.username || acc.platform}</span>
                                {on && <Check className="w-3 h-3 text-cyan-400" />}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <Textarea
                        value={caption}
                        onChange={(e) => setCaption(e.target.value)}
                        placeholder="Escreva a legenda ou hashtags do post..."
                        className="bg-slate-900 border-slate-800 text-xs min-h-[60px] focus:border-cyan-500"
                      />

                      <div className="flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <Input
                          type="datetime-local"
                          value={scheduleAt}
                          onChange={(e) => setScheduleAt(e.target.value)}
                          className="bg-slate-900 border-slate-800 text-xs h-8 focus:border-cyan-500"
                        />
                      </div>

                      <Button
                        onClick={handlePublish}
                        disabled={publishing || !resultUrl || accounts.length === 0}
                        size="sm"
                        className="w-full bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-xs gap-1.5"
                      >
                        {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : scheduleAt ? <Clock className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                        {scheduleAt ? "Agendar Publicação" : "Publicar Agora"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Render progress bar banner if active */}
          {running && (
            <div className="px-4 py-2.5 bg-[#0C121E] border-b border-cyan-500/30 flex items-center justify-between gap-4 select-none shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-4 h-4 animate-spin text-cyan-400 shrink-0" />
                <span className="text-xs font-medium text-slate-200 truncate">{step}</span>
              </div>
              <div className="w-48 bg-slate-800 h-2 rounded-full overflow-hidden shrink-0">
                <div
                  className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all duration-300 rounded-full"
                  style={{ width: `${progress ?? 15}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── CapCut Bottom Deck: Multi-Track Timeline (Sempre Visível e Interativa) ── */}
      <div className="bg-[#0A0D15] p-3 border-t border-slate-800/90 shrink-0">
        <CapCutTimeline
          clips={clips}
          onClipsChange={setClips}
          selectedClipId={selectedClipId}
          onSelectClip={(id) => {
            setSelectedClipId(id);
            if (id) setSelectedChipId(null);
          }}
          chips={chips}
          onChipsChange={setChips}
          selectedChipId={selectedChipId}
          onSelectChip={(id) => {
            setSelectedChipId(id);
            if (id) setSelectedClipId(null);
          }}
          firstClipTrim={{ start: trimStart, end: trimEnd }}
          onFirstClipTrimChange={(s, e) => {
            setTrimStart(s);
            setTrimEnd(e);
          }}
          currentTime={currentTime}
          duration={duration}
          onSeek={handleSeek}
          onAddMediaClick={() => inputRef.current?.click()}
          onAddOperation={(type) => addChip(type)}
        />
      </div>

      {/* Media Library Picker Modal */}
      <MediaLibraryPicker
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        accept={["video"]}
        title="Escolher um vídeo da biblioteca"
        onPick={handlePickFromLibrary}
      />
    </div>
  );
}
