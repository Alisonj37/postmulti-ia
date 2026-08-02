import { useState, useRef, useEffect } from "react";
import {
  Clapperboard,
  Upload,
  Loader2,
  Wand2,
  Send,
  Clock,
  Check,
  Plus,
  Trash2,
  Scissors,
  Subtitles,
  ImagePlus,
  SplitSquareHorizontal,
  Music,
  Code2,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import PlatformIcon from "@/components/PlatformIcon";
import { fetchAccounts, createPost, type ZernioAccount } from "@/services/lateService";
import { apiFetch } from "@/lib/apiClient";
import { invokeEdgeFunction } from "@/services/edgeFunctionDebug";
import { uploadFile, toDirectUrl } from "@/services/cloudinaryService";

const ACCEPTED = ".mp4,.mov,.avi,.webm,.mkv";

type OperationType = "trim" | "burn_captions" | "watermark" | "concat_transition" | "audio_track" | "raw_filter";

interface OpDraft {
  id: string;
  type: OperationType;
  start?: string;
  end?: string;
  fontSize?: string;
  color?: string;
  highlightColor?: string;
  maxWords?: string;
  imageUrl?: string;
  position?: string;
  opacity?: string;
  nextClipUrl?: string;
  transition?: string;
  durationSec?: string;
  audioUrl?: string;
  mode?: string;
  volume?: string;
  rawArgs?: string;
}

const OPERATION_LABELS: Record<OperationType, { label: string; icon: typeof Scissors }> = {
  trim: { label: "Cortar trecho", icon: Scissors },
  burn_captions: { label: "Legenda com karaokê", icon: Subtitles },
  watermark: { label: "Marca d'água", icon: ImagePlus },
  concat_transition: { label: "Juntar clipe (transição)", icon: SplitSquareHorizontal },
  audio_track: { label: "Faixa de áudio", icon: Music },
  raw_filter: { label: "Filtro ffmpeg avançado", icon: Code2 },
};

function newDraft(type: OperationType): OpDraft {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, type };
}

function n(v: string | undefined): number | undefined {
  if (v === undefined || v.trim() === "") return undefined;
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Converts the form drafts into the wire format edit_video/video-edit-run expect. */
function buildOperationsPayload(drafts: OpDraft[]): Record<string, unknown>[] {
  return drafts.map((d) => {
    switch (d.type) {
      case "trim":
        return { type: "trim", start: n(d.start) ?? 0, end: n(d.end) ?? 0 };
      case "burn_captions": {
        const style: Record<string, unknown> = {};
        if (n(d.fontSize) !== undefined) style.fontSize = n(d.fontSize);
        if (d.color) style.color = d.color;
        if (d.highlightColor) style.highlightColor = d.highlightColor;
        if (n(d.maxWords) !== undefined) style.maxWords = n(d.maxWords);
        return Object.keys(style).length > 0 ? { type: "burn_captions", style } : { type: "burn_captions" };
      }
      case "watermark":
        return { type: "watermark", imageUrl: d.imageUrl || "", position: d.position || "southeast", opacity: n(d.opacity) ?? 1 };
      case "concat_transition":
        return {
          type: "concat_transition",
          nextClipUrl: d.nextClipUrl || "",
          transition: d.transition || "cut",
          ...(n(d.durationSec) !== undefined ? { durationSec: n(d.durationSec) } : {}),
        };
      case "audio_track":
        return { type: "audio_track", audioUrl: d.audioUrl || "", mode: d.mode || "mix", volume: n(d.volume) ?? 1 };
      case "raw_filter":
        return { type: "raw_filter", ffmpegArgs: (d.rawArgs || "").split("\n").map((s) => s.trim()).filter(Boolean) };
      default:
        return { type: d.type };
    }
  });
}

export default function VideoEditorPro() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [importing, setImporting] = useState(false);

  const [drafts, setDrafts] = useState<OpDraft[]>([]);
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

  const handleUpload = async (file: File) => {
    setImporting(true);
    try {
      const uploaded = await uploadFile(file);
      setVideoFile(file);
      setVideoUrl(uploaded.originalUrl);
      toast.success("Vídeo importado!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar vídeo", { duration: 9000 });
    } finally {
      setImporting(false);
    }
  };

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error("Cole o link do vídeo");
      return;
    }
    // A direct link is already a usable public URL — no need to round-trip
    // through Cloudinary the way a local file upload does.
    setVideoUrl(toDirectUrl(url));
    setVideoFile(null);
    toast.success("Link pronto!");
  };

  const addOperation = (type: OperationType) => setDrafts((prev) => [...prev, newDraft(type)]);
  const removeOperation = (id: string) => setDrafts((prev) => prev.filter((d) => d.id !== id));
  const updateOperation = (id: string, patch: Partial<OpDraft>) =>
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));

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
      const parsed: OpDraft[] = data.operations.map((op) => {
        const d = newDraft(op.type as OperationType);
        const style = (op.style as Record<string, unknown>) || {};
        return {
          ...d,
          start: op.start !== undefined ? String(op.start) : undefined,
          end: op.end !== undefined ? String(op.end) : undefined,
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
        };
      });
      setDrafts((prev) => [...prev, ...parsed]);
      if (data.notes) toast.message("A IA deixou um aviso", { description: data.notes, duration: 12000 });
      toast.success(`${parsed.length} operação(ões) adicionada(s) — revise antes de rodar.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao interpretar o pedido", { duration: 9000 });
    } finally {
      setPlanning(false);
    }
  };

  const pollStatus = async (jobId: string) => {
    const maxAttempts = 200; // ~10min at 3s intervals — real ffmpeg jobs can run long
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
          throw new Error(data.error || "A edição falhou");
        }
        setStep(data.step || (data.status === "processing" ? "Processando..." : "Na fila..."));
        setProgress(Math.min(10 + Math.round((i / maxAttempts) * 85), 95));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao acompanhar a edição", { duration: 9000 });
        return;
      }
    }
    toast.error("A edição está demorando demais — tente novamente mais tarde.");
  };

  const handleRun = async () => {
    if (!videoUrl) {
      toast.error("Importe um vídeo primeiro (upload ou link)");
      return;
    }
    if (drafts.length === 0) {
      toast.error("Adicione ao menos uma operação (corte, legenda, marca d'água...)");
      return;
    }
    setRunning(true);
    setResultUrl(null);
    setProgress(0);
    setStep("Iniciando...");
    try {
      const operations = buildOperationsPayload(drafts);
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

  return (
    <div className="p-6 space-y-6 max-w-6xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Clapperboard className="w-6 h-6 text-primary" />
          Editor de Vídeo Profissional
        </h1>
        <p className="text-muted-foreground text-sm">
          Corte, legenda com karaokê real, marca d'água, transições e áudio — via ffmpeg de verdade. Monte a lista de operações manualmente ou descreva o que você quer e deixe a IA montar pra você.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: import + operations */}
        <div className="space-y-6">
          <div className="glass rounded-xl p-5 space-y-4">
            <h3 className="text-lg font-semibold text-foreground">1. Importar vídeo</h3>
            <div className="flex flex-col gap-3">
              <Button onClick={() => inputRef.current?.click()} disabled={importing} className="gap-2">
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {videoFile ? videoFile.name : "Upload do dispositivo"}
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
              {videoUrl && <p className="text-xs text-muted-foreground truncate">🎬 {videoUrl}</p>}
            </div>
          </div>

          <div className="glass rounded-xl p-5 space-y-3">
            <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" /> 2. Descreva a edição (opcional)
            </h3>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex: corta os 3 primeiros segundos e coloca legenda com karaokê"
              className="min-h-[70px] text-sm bg-accent/20 border-border"
            />
            <Button onClick={handlePlanFromText} disabled={planning} variant="outline" className="w-full gap-2">
              {planning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Montar operações com IA
            </Button>
          </div>

          <div className="glass rounded-xl p-5 space-y-3">
            <h3 className="text-lg font-semibold text-foreground">3. Operações</h3>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(OPERATION_LABELS) as OperationType[]).map((type) => {
                const { label, icon: Icon } = OPERATION_LABELS[type];
                return (
                  <Button key={type} size="sm" variant="outline" className="gap-1.5" onClick={() => addOperation(type)}>
                    <Plus className="w-3.5 h-3.5" />
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </Button>
                );
              })}
            </div>

            {drafts.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2">Nenhuma operação ainda — adicione acima ou descreva o que quer no campo de texto.</p>
            ) : (
              <div className="space-y-3">
                {drafts.map((d, i) => (
                  <OperationCard key={d.id} index={i} draft={d} onChange={(patch) => updateOperation(d.id, patch)} onRemove={() => removeOperation(d.id)} />
                ))}
              </div>
            )}

            <Button onClick={handleRun} disabled={running || !videoUrl || drafts.length === 0} className="w-full gap-2 mt-2">
              {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
              {running ? step || "Processando..." : "Rodar edição"}
            </Button>
          </div>
        </div>

        {/* Right: result + publish */}
        <div className="glass rounded-xl p-5 space-y-4">
          <h3 className="font-semibold text-foreground">Resultado</h3>
          {!resultUrl ? (
            <div className="aspect-video rounded-lg bg-accent/20 border border-dashed border-border flex flex-col items-center justify-center text-muted-foreground">
              <Clapperboard className="w-12 h-12 mb-2 opacity-40" />
              <p className="text-sm">{running ? step || "Processando..." : "Rode uma edição para ver aqui"}</p>
              {running && progress !== undefined && (
                <div className="w-2/3 h-1.5 bg-accent/40 rounded-full mt-3 overflow-hidden">
                  <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${progress}%` }} />
                </div>
              )}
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
  );
}

function OperationCard({
  index,
  draft,
  onChange,
  onRemove,
}: {
  index: number;
  draft: OpDraft;
  onChange: (patch: Partial<OpDraft>) => void;
  onRemove: () => void;
}) {
  const { label, icon: Icon } = OPERATION_LABELS[draft.type];
  return (
    <div className="rounded-lg border border-border p-3 space-y-2 bg-accent/10">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-foreground flex items-center gap-2">
          <Icon className="w-4 h-4 text-primary" />
          {index + 1}. {label}
        </span>
        <Button size="icon" variant="ghost" className="h-6 w-6" onClick={onRemove}>
          <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
        </Button>
      </div>

      {draft.type === "trim" && (
        <div className="grid grid-cols-2 gap-2">
          <Input placeholder="Início (s)" value={draft.start || ""} onChange={(e) => onChange({ start: e.target.value })} className="text-sm bg-background" />
          <Input placeholder="Fim (s)" value={draft.end || ""} onChange={(e) => onChange({ end: e.target.value })} className="text-sm bg-background" />
        </div>
      )}

      {draft.type === "burn_captions" && (
        <div className="space-y-2">
          <p className="text-[11px] text-muted-foreground">A fala é transcrita automaticamente — não precisa colar texto.</p>
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="Tamanho da fonte (44)" value={draft.fontSize || ""} onChange={(e) => onChange({ fontSize: e.target.value })} className="text-sm bg-background" />
            <Input placeholder="Palavras por vez (3)" value={draft.maxWords || ""} onChange={(e) => onChange({ maxWords: e.target.value })} className="text-sm bg-background" />
            <Input placeholder="Cor base (#FFFFFF)" value={draft.color || ""} onChange={(e) => onChange({ color: e.target.value })} className="text-sm bg-background" />
            <Input placeholder="Cor de destaque (#FFD60A)" value={draft.highlightColor || ""} onChange={(e) => onChange({ highlightColor: e.target.value })} className="text-sm bg-background" />
          </div>
        </div>
      )}

      {draft.type === "watermark" && (
        <div className="space-y-2">
          <Input placeholder="URL da imagem" value={draft.imageUrl || ""} onChange={(e) => onChange({ imageUrl: e.target.value })} className="text-sm bg-background" />
          <div className="grid grid-cols-2 gap-2">
            <Select value={draft.position || "southeast"} onValueChange={(v) => onChange({ position: v })}>
              <SelectTrigger className="text-sm bg-background"><SelectValue placeholder="Posição" /></SelectTrigger>
              <SelectContent>
                {["north", "south", "east", "west", "center", "northeast", "northwest", "southeast", "southwest"].map((p) => (
                  <SelectItem key={p} value={p}>{p}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input placeholder="Opacidade (0-1)" value={draft.opacity || ""} onChange={(e) => onChange({ opacity: e.target.value })} className="text-sm bg-background" />
          </div>
        </div>
      )}

      {draft.type === "concat_transition" && (
        <div className="space-y-2">
          <Input placeholder="URL do próximo clipe" value={draft.nextClipUrl || ""} onChange={(e) => onChange({ nextClipUrl: e.target.value })} className="text-sm bg-background" />
          <div className="grid grid-cols-2 gap-2">
            <Select value={draft.transition || "cut"} onValueChange={(v) => onChange({ transition: v })}>
              <SelectTrigger className="text-sm bg-background"><SelectValue placeholder="Transição" /></SelectTrigger>
              <SelectContent>
                {["cut", "fade", "wipeleft", "wiperight"].map((t) => (
                  <SelectItem key={t} value={t}>{t}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input placeholder="Duração (s)" value={draft.durationSec || ""} onChange={(e) => onChange({ durationSec: e.target.value })} className="text-sm bg-background" disabled={draft.transition === "cut"} />
          </div>
        </div>
      )}

      {draft.type === "audio_track" && (
        <div className="space-y-2">
          <Input placeholder="URL do áudio" value={draft.audioUrl || ""} onChange={(e) => onChange({ audioUrl: e.target.value })} className="text-sm bg-background" />
          <div className="grid grid-cols-2 gap-2">
            <Select value={draft.mode || "mix"} onValueChange={(v) => onChange({ mode: v })}>
              <SelectTrigger className="text-sm bg-background"><SelectValue placeholder="Modo" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="mix">Misturar</SelectItem>
                <SelectItem value="replace">Substituir</SelectItem>
              </SelectContent>
            </Select>
            <Input placeholder="Volume (0-1)" value={draft.volume || ""} onChange={(e) => onChange({ volume: e.target.value })} className="text-sm bg-background" />
          </div>
        </div>
      )}

      {draft.type === "raw_filter" && (
        <Textarea
          placeholder={"Argumentos de ffmpeg, um por linha. Ex:\n-vf\nhue=s=0"}
          value={draft.rawArgs || ""}
          onChange={(e) => onChange({ rawArgs: e.target.value })}
          className="text-sm bg-background min-h-[60px] font-mono"
        />
      )}
    </div>
  );
}
