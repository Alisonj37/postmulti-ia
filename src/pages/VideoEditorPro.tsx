import { useState, useRef, useEffect, useMemo } from "react";
import { Clapperboard, Upload, Loader2, Wand2, Send, Clock, Check, Sparkles, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import PlatformIcon from "@/components/PlatformIcon";
import { fetchAccounts, createPost, type ZernioAccount } from "@/services/lateService";
import { apiFetch } from "@/lib/apiClient";
import { invokeEdgeFunction } from "@/services/edgeFunctionDebug";
import { uploadFile, toDirectUrl } from "@/services/cloudinaryService";
import { Timeline, type TimelineChip } from "@/components/video-editor/Timeline";
import { SequencePreview } from "@/components/video-editor/SequencePreview";
import { OperationInspector } from "@/components/video-editor/OperationInspector";
import { DelogoRegionPicker } from "@/components/video-editor/DelogoRegionPicker";
import { ClipStrip } from "@/components/video-editor/ClipStrip";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import { newDraft, buildOperationsPayload, type OpDraft } from "@/components/video-editor/opDraft";
import { buildClipJoinOperations, type ClipItem } from "@/components/video-editor/ClipItem";
import type { OperationType } from "@/components/video-editor/operationChips";
import { computeContainRect } from "@/components/video-editor/timelineMath";

const ACCEPTED = ".mp4,.mov,.avi,.webm,.mkv";
const TRIM_EPSILON = 0.05;

/** Etapas persistidas no job — o que a UI mostra enquanto processa, e onde falhou quando falha. */
const STAGE_LABEL: Record<string, string> = {
  queued: "Na fila...",
  downloading: "Baixando o vídeo...",
  transcribing: "Transcrevendo a fala (legenda automática)...",
  rendering: "Renderizando com ffmpeg...",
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
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const videoBoxRef = useRef<HTMLDivElement>(null);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);

  const [duration, setDuration] = useState(0);
  const [nativeSize, setNativeSize] = useState({ width: 0, height: 0 });
  const [displayedBoxSize, setDisplayedBoxSize] = useState({ width: 0, height: 0 });
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);

  const [clips, setClips] = useState<ClipItem[]>([]);
  const [chips, setChips] = useState<OpDraft[]>([]);
  const [selectedChipId, setSelectedChipId] = useState<string | null>(null);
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

  // Re-measure the video's rendered box whenever the window resizes, so the
  // delogo overlay keeps tracking the real (possibly letterboxed) content area.
  useEffect(() => {
    const measure = () => {
      const el = videoBoxRef.current;
      if (el) setDisplayedBoxSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [videoUrl]);

  const handleUpload = async (file: File) => {
    setImporting(true);
    try {
      const uploaded = await uploadFile(file);
      setVideoFile(file);
      setVideoUrl(uploaded.originalUrl);
      resetTimelineState();
      setClips([{ id: `${Date.now()}`, url: uploaded.originalUrl, type: "video", name: file.name }]);
      toast.success("Vídeo importado!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar vídeo", { duration: 9000 });
    } finally {
      setImporting(false);
    }
  };

  // Vindo da biblioteca o arquivo já está hospedado — reenviá-lo ao CDN só
  // gastaria tempo e uma cópia a mais para chegar na mesma URL.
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
    // Antes, o link ia CRU para o <video> do preview. Com Google Drive isso
    // resulta em tela preta: o Drive devolve uma página HTML de confirmação
    // em vez do arquivo, não manda Content-Type de vídeo, não atende
    // requisição Range e é bloqueado por CORS — o <video> falha em silêncio.
    // Passar pelo /api/fetch-video (que já sabe seguir a confirmação do
    // Drive) e reenviar para o CDN devolve uma URL que realmente toca, e é o
    // mesmo caminho que o pool de clipes já usa.
    setImporting(true);
    try {
      const res = await apiFetch(`/api/fetch-video?url=${encodeURIComponent(toDirectUrl(url))}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `Erro ${res.status}` }));
        throw new Error(err.error || `Erro ${res.status}`);
      }
      const blob = await res.blob();
      if (!blob.type.startsWith("video/") && blob.size < 1024) {
        throw new Error("O link não devolveu um arquivo de vídeo. Confirme que ele aponta direto para o arquivo e que o compartilhamento é público.");
      }
      const name = url.split("/").pop()?.split("?")[0] || "video.mp4";
      const uploaded = await uploadFile(new File([blob], name, { type: blob.type || "video/mp4" }));
      setVideoUrl(uploaded.originalUrl);
      setVideoFile(null);
      resetTimelineState();
      setClips([{ id: `${Date.now()}`, url: uploaded.originalUrl, type: "video", name }]);
      toast.success("Vídeo importado do link!");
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
    setClips((prev) => (prev.length > 0 && prev[0].durationSec === undefined ? [{ ...prev[0], durationSec: loadedDuration }, ...prev.slice(1)] : prev));
    const el = videoBoxRef.current;
    if (el) setDisplayedBoxSize({ width: el.clientWidth, height: el.clientHeight });
  };

  // A duração real de um clipe pode chegar depois dele já estar na fila (o
  // navegador só sabe quando lê o arquivo). Guardá-la aqui é o que mantém a
  // régua da sequência honesta enquanto a prévia toca.
  const handleClipDuration = (clipId: string, durationSec: number) =>
    setClips((prev) => prev.map((c) => (c.id === clipId && c.durationSec !== durationSec ? { ...c, durationSec } : c)));

  const handleSeek = (t: number) => {
    setCurrentTime(t);
    if (videoRef.current) videoRef.current.currentTime = t;
  };

  const addChip = (type: OperationType) => {
    const draft = newDraft(type);
    setChips((prev) => [...prev, draft]);
    setSelectedChipId(draft.id);
  };
  const removeChip = (id: string) => {
    setChips((prev) => prev.filter((c) => c.id !== id));
    setSelectedChipId((cur) => (cur === id ? null : cur));
  };
  const updateChip = (id: string, patch: Partial<OpDraft>) => setChips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const reorderChips = (from: number, to: number) =>
    setChips((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });

  const selectedChip = chips.find((c) => c.id === selectedChipId) ?? null;
  const videoContentRect = useMemo(() => computeContainRect(displayedBoxSize, nativeSize), [displayedBoxSize, nativeSize]);

  const handlePlanFromText = async () => {
    if (!description.trim()) {
      toast.error("Descreva a edição que você quer");
      return;
    }
    setPlanning(true);
    try {
      const { data, error } = await invokeEdgeFunction<{ operations?: Record<string, unknown>[]; notes?: string; error?: string }>(
        "video-edit-plan",
        { description },
      );
      if (error || !data?.operations) throw new Error(data?.error || "Não consegui montar as operações");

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
          opacity: op.opacity !== undefined ? String(op.opacity) : undefined,
          nextClipUrl: typeof op.nextClipUrl === "string" ? op.nextClipUrl : undefined,
          transition: typeof op.transition === "string" ? op.transition : undefined,
          durationSec: op.durationSec !== undefined ? String(op.durationSec) : undefined,
          audioUrl: typeof op.audioUrl === "string" ? op.audioUrl : undefined,
          mode: typeof op.mode === "string" ? op.mode : undefined,
          volume: op.volume !== undefined ? String(op.volume) : undefined,
          rawArgs: Array.isArray(op.ffmpegArgs) ? (op.ffmpegArgs as string[]).join("\n") : undefined,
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

      if (data.notes) toast.message("A IA deixou um aviso", { description: data.notes, duration: 12000 });
      toast.success(`${addedChips} operação(ões) adicionada(s) — revise antes de rodar.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao interpretar o pedido", { duration: 9000 });
    } finally {
      setPlanning(false);
    }
  };

  const pollStatus = async (jobId: string) => {
    const maxAttempts = 200; // ~10min at 3s intervals — real ffmpeg jobs can run long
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
          toast.success("Edição pronta! ✨");
          return;
        }
        if (data.status === "error") {
          // A etapa vem do job, então o erro diz ONDE quebrou em vez de só
          // "falhou" — e o return encerra o polling (antes, um job travado
          // deixava a tela girando até o limite de tentativas).
          throw new Error(data.failedStage ? `${STAGE_LABEL[data.failedStage] ?? data.failedStage}: ${data.error || "falhou"}` : data.error || "A edição falhou");
        }
        // O tempo decorrido é o que diferencia "está trabalhando" de "travou".
        // Sem ele, a barra girando não diz nada — foi exatamente a reclamação.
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
    toast.error(
      "A edição passou de 10 minutos e parei de acompanhar. Junte menos clipes de uma vez, ou use clipes mais curtos.",
      { duration: 14000 },
    );
  };

  const handleRun = async () => {
    if (!videoUrl) {
      toast.error("Importe um vídeo primeiro (upload ou link)");
      return;
    }
    if (clips.length > 0 && clips[0].type !== "video") {
      toast.error("O primeiro clipe precisa ser um vídeo — arraste um vídeo pra primeira posição na lista de clipes.");
      return;
    }
    const trimmed = trimStart > TRIM_EPSILON || trimEnd < duration - TRIM_EPSILON;
    const joinOps = buildClipJoinOperations(clips);
    if (chips.length === 0 && !trimmed && joinOps.length === 0) {
      toast.error("Adicione ao menos uma operação (corte, legenda, marca d'água, outro clipe...)");
      return;
    }
    setRunning(true);
    setResultUrl(null);
    setProgress(0);
    setStep("Iniciando...");
    try {
      const operations: Record<string, unknown>[] = [];
      if (trimmed) operations.push({ type: "trim", start: trimStart, end: trimEnd });
      operations.push(...joinOps);
      operations.push(...buildOperationsPayload(chips));

      const { data, error } = await invokeEdgeFunction<{ jobId?: string; error?: string }>("video-edit-run", { videoUrl, operations });
      if (error || !data?.jobId) throw new Error(data?.error || "Não consegui iniciar a edição");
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
      toast.error("Rode a edição primeiro");
      return;
    }
    if (selected.size === 0) {
      toast.error("Selecione ao menos uma conta");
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
      toast.success(scheduleAt ? "Vídeo agendado! 🗓️" : "Vídeo publicado! 🚀");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao publicar");
    } finally {
      setPublishing(false);
    }
  };

  const stepProgress = parseStepProgress(step);

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Clapperboard className="w-6 h-6 text-primary" />
          Editor de Vídeo Profissional
        </h1>
        <p className="text-muted-foreground text-sm">
          Arraste vários vídeos e imagens: eles já entram emendados na prévia, sem apertar nada. Corte, legenda com karaokê, marca d'água, remoção de logo, chroma key, corte de silêncio, transições e áudio entram por cima — e o arquivo final sai no botão de exportar.
        </p>
      </div>

      {!videoUrl ? (
        <div className="glass rounded-xl p-8 space-y-4 max-w-xl mx-auto text-center">
          <Clapperboard className="w-10 h-10 mx-auto text-primary opacity-70" />
          <h3 className="text-lg font-semibold text-foreground">Importar vídeo</h3>
          <div className="flex flex-wrap gap-2 justify-center">
            <Button onClick={() => inputRef.current?.click()} disabled={importing} className="gap-2">
              {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {videoFile ? videoFile.name : "Upload do dispositivo"}
            </Button>
            <Button onClick={() => setLibraryOpen(true)} disabled={importing} variant="outline" className="gap-2">
              <Images className="w-4 h-4" />
              Da biblioteca
            </Button>
          </div>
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
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-border" />
            <span className="text-[11px] text-muted-foreground">ou por link</span>
            <div className="h-px flex-1 bg-border" />
          </div>
          <div className="flex gap-2">
            <Input
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleImportLink()}
              placeholder="Link direto (.mp4) ou do Google Drive"
              className="text-sm bg-accent/20 border-border"
            />
            <Button onClick={handleImportLink} variant="outline" className="gap-2 shrink-0">
              <Upload className="w-4 h-4" />
              Usar link
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Preview, centered on top */}
          <div className="max-w-2xl mx-auto">
            <div ref={videoBoxRef} className="relative">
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
                    <div className="absolute" style={{ left: videoContentRect.x, top: videoContentRect.y, width: videoContentRect.width, height: videoContentRect.height }}>
                      <DelogoRegionPicker
                        region={{
                          x: Number(selectedChip.x ?? 0),
                          y: Number(selectedChip.y ?? 0),
                          width: Number(selectedChip.width) || Math.round(nativeSize.width * 0.25) || 100,
                          height: Number(selectedChip.height) || Math.round(nativeSize.height * 0.15) || 60,
                        }}
                        onChange={(r) => updateChip(selectedChip.id, { x: String(r.x), y: String(r.y), width: String(r.width), height: String(r.height) })}
                        displayedSize={{ width: videoContentRect.width, height: videoContentRect.height }}
                        nativeSize={nativeSize}
                      />
                    </div>
                  ) : undefined
                }
              />
            </div>
          </div>

          {/* Clip pool — join more videos/images, CapCut-style */}
          <div className="glass rounded-xl p-5">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-foreground">Clipes da sequência</h3>
              <p className="text-[11px] text-muted-foreground">
                Adicionou, já está junto — a prévia acima toca tudo emendado. Arraste para reordenar; o botão entre dois clipes escolhe a transição.
              </p>
            </div>
            <ClipStrip clips={clips} onChange={setClips} />
          </div>

          {/* Timeline, full width */}
          <div className="glass rounded-xl p-5">
            <Timeline
              videoUrl={videoUrl}
              duration={duration}
              trimStart={trimStart}
              trimEnd={trimEnd}
              onTrimChange={(s, e) => {
                setTrimStart(s);
                setTrimEnd(e);
              }}
              currentTime={currentTime}
              onSeek={handleSeek}
              chips={chips.map((c): TimelineChip => ({ id: c.id, type: c.type }))}
              selectedChipId={selectedChipId}
              onSelectChip={setSelectedChipId}
              onReorderChips={reorderChips}
              onRemoveChip={removeChip}
              onAddChip={addChip}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Left: AI text field + inspector */}
            <div className="space-y-6">
              <div className="glass rounded-xl p-5 space-y-3">
                <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-primary" /> Descreva a edição (opcional)
                </h3>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ex: corta os 3 primeiros segundos, remove o fundo verde e corta os silêncios"
                  className="min-h-[70px] text-sm bg-accent/20 border-border"
                />
                <Button onClick={handlePlanFromText} disabled={planning} variant="outline" className="w-full gap-2">
                  {planning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  Montar operações com IA
                </Button>
              </div>

              <div className="glass rounded-xl p-5">
                {selectedChip ? (
                  <OperationInspector draft={selectedChip} onChange={(patch) => updateChip(selectedChip.id, patch)} />
                ) : (
                  <p className="text-sm text-muted-foreground py-6 text-center">
                    Selecione uma operação na timeline acima para editar seus parâmetros.
                  </p>
                )}
              </div>

              <Button onClick={handleRun} disabled={running || !videoUrl} className="w-full gap-2">
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                {running ? step || "Exportando..." : "Exportar vídeo final"}
              </Button>
              {running && (
                <div className="space-y-1">
                  {stepProgress ? (
                    <div className="flex gap-1">
                      {Array.from({ length: stepProgress.total }).map((_, i) => (
                        <div
                          key={i}
                          className="h-1.5 flex-1 rounded-full overflow-hidden"
                          style={{ background: "var(--bg-elevated)" }}
                        >
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{ width: i < stepProgress.index ? "100%" : "0%", background: "var(--gradient-accent)" }}
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--bg-elevated)" }}>
                      <div className="h-full rounded-full transition-all" style={{ width: `${progress ?? 0}%`, background: "var(--gradient-accent)" }} />
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground">{step}</p>
                </div>
              )}
            </div>

            {/* Right: result + publish */}
            <div className="glass rounded-xl p-5 space-y-4">
              <h3 className="font-semibold text-foreground">Resultado</h3>
              {!resultUrl ? (
                <div className="aspect-video rounded-lg bg-accent/20 border border-dashed border-border flex flex-col items-center justify-center text-muted-foreground">
                  <Clapperboard className="w-12 h-12 mb-2 opacity-40" />
                  <p className="text-sm px-6 text-center">{running ? step || "Processando..." : "A prévia acima já mostra a sequência pronta. Exporte para gerar o arquivo e publicar."}</p>
                </div>
              ) : (
                <video src={resultUrl} controls className="w-full rounded-lg border border-border bg-black" />
              )}

              <div className="border-t pt-4 space-y-3" style={{ borderColor: "var(--border-subtle)" }}>
                <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <Send className="w-4 h-4 text-primary" /> Publicar ou Agendar
                </p>
                {accounts.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Nenhuma conta conectada. Conecte em "Canais".</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {accounts.map((acc) => {
                      const id = acc._id!;
                      const on = selected.has(id);
                      return (
                        <button
                          key={id}
                          onClick={() => toggleAccount(id)}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
                        >
                          <PlatformIcon platform={acc.platform || ""} size={14} />
                          {acc.name || acc.username || acc.platform}
                          {on && <Check className="w-3 h-3 text-primary" />}
                        </button>
                      );
                    })}
                  </div>
                )}
                <Textarea value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Legenda/descrição (opcional)" className="min-h-[70px] text-sm bg-accent/20 border-border" />
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-muted-foreground shrink-0" />
                  <Input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className="text-sm bg-accent/20 border-border" />
                </div>
                <p className="text-[11px] text-muted-foreground -mt-1">Deixe a data vazia para publicar agora.</p>
                <Button onClick={handlePublish} disabled={publishing || !resultUrl || accounts.length === 0} className="w-full gap-2">
                  {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : scheduleAt ? <Clock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                  {scheduleAt ? "Agendar" : "Publicar agora"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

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
