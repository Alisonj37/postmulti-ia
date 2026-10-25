import { useState, useRef, useEffect } from "react";
import { Repeat2, Upload, Loader2, Wand2, Send, Clock, Check, FlipHorizontal2, ZoomIn, Gauge, Palette, Subtitles, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import PlatformIcon from "@/components/PlatformIcon";
import { fetchAccounts, createPost, type ZernioAccount } from "@/services/lateService";
import { apiFetch } from "@/lib/apiClient";
import { invokeEdgeFunction } from "@/services/edgeFunctionDebug";
import {
  uploadFile,
  uploadSubtitles,
  buildRemixUrl,
  getCloudinaryConfig,
  toDirectUrl,
  DEFAULT_REMIX,
  type RemixOptions,
} from "@/services/cloudinaryService";

const ACCEPTED = ".mp4,.mov,.avi,.webm,.mkv";

interface WhisperSegment {
  start: number;
  end: number;
  text: string;
}

function srtTime(s: number): string {
  const h = Math.floor(s / 3600).toString().padStart(2, "0");
  const m = Math.floor((s % 3600) / 60).toString().padStart(2, "0");
  const sec = Math.floor(s % 60).toString().padStart(2, "0");
  const ms = Math.round((s % 1) * 1000).toString().padStart(3, "0");
  return `${h}:${m}:${sec},${ms}`;
}

function segmentsToSRT(segments: WhisperSegment[]): string {
  return segments
    .map((seg, i) => `${i + 1}\n${srtTime(seg.start)} --> ${srtTime(seg.end)}\n${seg.text.trim()}\n`)
    .join("\n");
}

export default function RemixVideo() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [importingLink, setImportingLink] = useState(false);
  const [options, setOptions] = useState<RemixOptions>({ ...DEFAULT_REMIX });
  const [burnSubtitles, setBurnSubtitles] = useState(false);
  const [remixing, setRemixing] = useState(false);
  const [remixStep, setRemixStep] = useState("");
  const [remixedUrl, setRemixedUrl] = useState<string | null>(null);
  const [configured, setConfigured] = useState(true);

  const [accounts, setAccounts] = useState<ZernioAccount[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [caption, setCaption] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    getCloudinaryConfig().then((c) => setConfigured(!!c));
    fetchAccounts().then(setAccounts).catch(() => setAccounts([]));
  }, []);

  const toggle = (k: keyof RemixOptions) => setOptions((o) => ({ ...o, [k]: !o[k] }));

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error("Cole o link do vídeo");
      return;
    }
    setImportingLink(true);
    try {
      const res = await apiFetch(`/api/fetch-video?url=${encodeURIComponent(toDirectUrl(url))}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `Erro ${res.status}` }));
        throw new Error(err.error || `Erro ${res.status}`);
      }
      const blob = await res.blob();
      const name = url.split("/").pop()?.split("?")[0] || "video.mp4";
      const file = new File([blob], name.includes(".") ? name : `${name}.mp4`, { type: blob.type || "video/mp4" });
      setVideoFile(file);
      toast.success("Vídeo importado!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar link", { duration: 9000 });
    } finally {
      setImportingLink(false);
    }
  };

  const handleRemix = async () => {
    if (!videoFile) {
      toast.error("Importe um vídeo primeiro (upload ou link)");
      return;
    }
    setRemixing(true);
    setRemixedUrl(null);
    try {
      setRemixStep("Enviando vídeo para o Cloudinary...");
      const uploaded = await uploadFile(videoFile);

      let subtitlesPublicId: string | undefined;
      if (burnSubtitles) {
        // Extract just the audio track via Cloudinary (requesting the video
        // asset with a .mp3 extension) instead of converting the whole video
        // to base64 in the browser — that was slow/unreliable on mobile and
        // could send an unsupported container to Whisper. The server fetches
        // this URL directly.
        setRemixStep("Extraindo áudio para transcrição...");
        const audioUrl = `https://res.cloudinary.com/${uploaded.cloudName}/video/upload/${uploaded.publicId}.mp3`;

        setRemixStep("Transcrevendo o áudio com IA (Whisper)...");
        const { data, error } = await invokeEdgeFunction<{ segments?: WhisperSegment[]; error?: string }>(
          "whisper-transcribe",
          { audioUrl }
        );
        if (error || !data?.segments?.length) {
          throw new Error(data?.error || "Não foi possível gerar a legenda automática");
        }
        setRemixStep("Enviando legenda para o Cloudinary...");
        const srt = segmentsToSRT(data.segments);
        const subs = await uploadSubtitles(srt);
        subtitlesPublicId = subs.publicId;
      }

      setRemixStep("Processando o vídeo remixado...");
      const url = buildRemixUrl(uploaded.cloudName, uploaded.publicId, options, subtitlesPublicId);
      await fetch(url, { method: "GET" }).catch(() => {});
      setRemixedUrl(url);
      toast.success("Vídeo remixado pronto! Revise e publique abaixo. ✨");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao remixar", { duration: 9000 });
    } finally {
      setRemixing(false);
      setRemixStep("");
    }
  };

  const toggleAccount = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleDownloadRemix = async () => {
    if (!remixedUrl) return;
    toast.loading("Iniciando download do vídeo...", { id: "download-remix" });
    try {
      const res = await fetch(remixedUrl);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "video-remixado.mp4";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Download concluído!", { id: "download-remix" });
    } catch {
      const a = document.createElement("a");
      a.href = remixedUrl;
      a.target = "_blank";
      a.rel = "noreferrer";
      a.download = "video-remixado.mp4";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast.success("Download iniciado!", { id: "download-remix" });
    }
  };

  const handlePublish = async () => {
    if (!remixedUrl) {
      toast.error("Remixe o vídeo primeiro");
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
        mediaUrl: remixedUrl,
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

  const optionList: { key: keyof RemixOptions; label: string; icon: typeof FlipHorizontal2 }[] = [
    { key: "mirror", label: "Espelhar (flip horizontal)", icon: FlipHorizontal2 },
    { key: "zoom", label: "Zoom/corte leve", icon: ZoomIn },
    { key: "speed", label: "Acelerar levemente", icon: Gauge },
    { key: "color", label: "Ajustar brilho/cor", icon: Palette },
  ];

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Repeat2 className="w-6 h-6 text-primary" />
          Republicar Vídeo (Remix)
        </h1>
        <p className="text-muted-foreground text-sm">
          Reaproveite um vídeo pronto: aplica pequenas mudanças (espelhar, zoom, velocidade, cor) para reduzir a detecção de conteúdo duplicado, e publica.
        </p>
      </div>

      {!configured && (
        <div className="glass rounded-xl p-4 border border-amber-500/30">
          <p className="text-sm text-amber-400">
            ⚠️ Configure o <strong>Cloudinary</strong> (Cloud name + Upload preset) em <strong>Configurações</strong> para usar o remix.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: import + options */}
        <div className="space-y-6">
          <div className="glass rounded-xl p-5 space-y-4">
            <h3 className="text-lg font-semibold text-foreground">1. Importar vídeo</h3>
            <div className="flex flex-col gap-3">
              <Button onClick={() => inputRef.current?.click()} className="gap-2">
                <Upload className="w-4 h-4" /> {videoFile ? videoFile.name : "Upload do dispositivo"}
              </Button>
              <input ref={inputRef} type="file" accept={ACCEPTED} className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) { setVideoFile(f); setLinkUrl(""); } }} />
              <div className="flex items-center gap-2">
                <div className="h-px flex-1 bg-border" /><span className="text-[11px] text-muted-foreground">ou por link</span><div className="h-px flex-1 bg-border" />
              </div>
              <div className="flex gap-2">
                <Input
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleImportLink()}
                  placeholder="Link direto (.mp4) ou do Google Drive"
                  className="text-sm bg-accent/20 border-border"
                />
                <Button onClick={handleImportLink} disabled={importingLink} variant="outline" className="gap-2 shrink-0">
                  {importingLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  Importar
                </Button>
              </div>
              {videoFile && <p className="text-xs text-muted-foreground">📁 {videoFile.name}</p>}
            </div>
          </div>

          <div className="glass rounded-xl p-5 space-y-3">
            <h3 className="text-lg font-semibold text-foreground">2. O que mudar</h3>
            {optionList.map(({ key, label, icon: Icon }) => (
              <div key={key} className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-sm text-foreground">
                  <Icon className="w-4 h-4 text-muted-foreground" /> {label}
                </span>
                <Switch checked={options[key]} onCheckedChange={() => toggle(key)} />
              </div>
            ))}
            <div className="flex items-center justify-between border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
              <span className="flex items-center gap-2 text-sm text-foreground">
                <Subtitles className="w-4 h-4 text-muted-foreground" /> Gerar e queimar legenda automática
              </span>
              <Switch checked={burnSubtitles} onCheckedChange={setBurnSubtitles} />
            </div>
            {burnSubtitles && (
              <p className="text-[11px] text-muted-foreground">
                Transcreve o áudio com IA (usa sua chave OpenAI) e queima a legenda no vídeo pelo servidor do Cloudinary — funciona em qualquer aparelho.
              </p>
            )}
            <Button onClick={handleRemix} disabled={remixing || !configured || !videoFile} className="w-full gap-2 mt-2">
              {remixing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
              {remixing ? remixStep || "Processando..." : "Remixar vídeo"}
            </Button>
          </div>
        </div>

        {/* Right: preview + publish */}
        <div className="glass rounded-xl p-5 space-y-4">
          <h3 className="font-semibold text-foreground">Resultado</h3>
          {!remixedUrl ? (
            <div className="aspect-video rounded-lg bg-accent/20 border border-dashed border-border flex flex-col items-center justify-center text-muted-foreground">
              <Repeat2 className="w-12 h-12 mb-2 opacity-40" />
              <p className="text-sm">Remixe um vídeo para ver aqui</p>
            </div>
          ) : (
            <div className="space-y-3">
              <video src={remixedUrl} controls className="w-full rounded-lg border border-border bg-black" />
              <Button
                onClick={() => void handleDownloadRemix()}
                className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold gap-2"
              >
                <Download className="w-4 h-4 text-slate-950" /> Baixar Vídeo (MP4)
              </Button>
            </div>
          )}

          <div className="border-t pt-4 space-y-3" style={{ borderColor: "var(--border-subtle)" }}>
            <p className="text-sm font-semibold text-foreground flex items-center gap-2"><Send className="w-4 h-4 text-primary" /> Publicar ou Agendar</p>
            {accounts.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nenhuma conta conectada. Conecte em "Canais".</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {accounts.map((acc) => {
                  const id = (acc._id)!;
                  const on = selected.has(id);
                  return (
                    <button key={id} onClick={() => toggleAccount(id)}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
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
            <Button onClick={handlePublish} disabled={publishing || !remixedUrl || accounts.length === 0} className="w-full gap-2">
              {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : scheduleAt ? <Clock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              {scheduleAt ? "Agendar" : "Publicar agora"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
