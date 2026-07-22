import { useState, useRef, useCallback, useEffect } from "react";
import { Download, FileText, Loader2, Send, Clock, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import PlatformIcon from "@/components/PlatformIcon";
import { fetchAccounts, createPost, type ZernioAccount } from "@/services/lateService";
import type { SubtitleEntry } from "./types";

interface VideoSubtitleActionsProps {
  videoFile: File | null;
  subtitles: SubtitleEntry[];
}

function toSRT(segments: SubtitleEntry[]): string {
  return segments
    .map((seg, i) => {
      const fmt = (s: number) => {
        const h = Math.floor(s / 3600).toString().padStart(2, "0");
        const m = Math.floor((s % 3600) / 60).toString().padStart(2, "0");
        const sec = Math.floor(s % 60).toString().padStart(2, "0");
        const ms = Math.round((s % 1) * 1000).toString().padStart(3, "0");
        return `${h}:${m}:${sec},${ms}`;
      };
      return `${i + 1}\n${fmt(seg.start)} --> ${fmt(seg.end)}\n${seg.text.trim()}\n`;
    })
    .join("\n");
}

export default function VideoSubtitleActions({ videoFile, subtitles }: VideoSubtitleActionsProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [processedBlob, setProcessedBlob] = useState<Blob | null>(null);
  const ffmpegRef = useRef<unknown>(null);

  // Publish/schedule state
  const [accounts, setAccounts] = useState<ZernioAccount[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [caption, setCaption] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    fetchAccounts().then(setAccounts).catch(() => setAccounts([]));
  }, []);

  const downloadWithSubtitles = useCallback(async () => {
    if (!videoFile || subtitles.length === 0) return;
    setIsProcessing(true);
    setProgress(0);
    try {
      const { FFmpeg } = await import("@ffmpeg/ffmpeg");
      const { fetchFile, toBlobURL } = await import("@ffmpeg/util");
      const ffmpeg = new FFmpeg();
      ffmpegRef.current = ffmpeg;
      ffmpeg.on("progress", ({ progress: p }) => setProgress(Math.min(Math.round(p * 100), 100)));
      const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm";
      await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
      });
      await ffmpeg.writeFile("input.mp4", await fetchFile(videoFile));
      await ffmpeg.writeFile("subtitles.srt", new TextEncoder().encode(toSRT(subtitles)));
      await ffmpeg.exec([
        "-i", "input.mp4",
        "-vf", "subtitles=subtitles.srt:force_style='FontSize=18,PrimaryColour=&HFFFFFF,OutlineColour=&H000000,Outline=2,Alignment=2,MarginV=20'",
        "-c:a", "copy",
        "-preset", "ultrafast",
        "output.mp4",
      ]);
      const data = await ffmpeg.readFile("output.mp4");
      const uint8 = data instanceof Uint8Array ? data : new TextEncoder().encode(data as string);
      const blob = new Blob([new Uint8Array(uint8)], { type: "video/mp4" });
      setProcessedBlob(blob);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "video-legendado.mp4";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("✅ Vídeo com legendas pronto! (também disponível para publicar abaixo)");
    } catch (error) {
      console.error("FFmpeg error:", error);
      const msg =
        error instanceof Error && (error.message.includes("SharedArrayBuffer") || error.message.includes("crossOriginIsolated"))
          ? "Seu navegador/celular não suporta queimar a legenda no vídeo aqui. Baixe o .SRT e use no editor, ou publique o vídeo original."
          : "Não foi possível processar o vídeo. Baixe o .SRT como alternativa.";
      toast.error(msg, { duration: 10000 });
    } finally {
      setIsProcessing(false);
      setProgress(0);
      ffmpegRef.current = null;
    }
  }, [videoFile, subtitles]);

  const downloadSRT = useCallback(() => {
    if (subtitles.length === 0) return;
    const blob = new Blob([toSRT(subtitles)], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "legendas.srt";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Arquivo SRT baixado!");
  }, [subtitles]);

  const toggleAccount = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePublish = async () => {
    if (!videoFile) {
      toast.error("Importe um vídeo primeiro");
      return;
    }
    if (selected.size === 0) {
      toast.error("Selecione ao menos uma conta");
      return;
    }
    const fileToPublish = processedBlob
      ? new File([processedBlob], "video-legendado.mp4", { type: "video/mp4" })
      : videoFile;

    setPublishing(true);
    try {
      await createPost({
        content: caption,
        platforms: [],
        accounts,
        selectedAccountIds: [...selected],
        mediaFile: fileToPublish,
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

  const disabled = subtitles.length === 0;

  return (
    <div className="space-y-4">
      <p className="text-sm font-semibold text-foreground">Ações do vídeo</p>

      {isProcessing && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Aplicando legendas...</span>
            <span>{progress}%</span>
          </div>
          <Progress value={progress} className="h-2" />
        </div>
      )}

      <Button onClick={downloadWithSubtitles} disabled={disabled || isProcessing} className="w-full h-12 gap-2 bg-primary text-primary-foreground hover:bg-primary/90">
        {isProcessing ? (
          <><Loader2 className="w-5 h-5 animate-spin" /> Aplicando legendas...</>
        ) : (
          <><Download className="w-5 h-5" /> ⬇️ Baixar Vídeo com Legendas</>
        )}
      </Button>

      <Button onClick={downloadSRT} disabled={disabled || isProcessing} variant="ghost" className="w-full h-9 gap-2 text-sm text-muted-foreground">
        <FileText className="w-4 h-4" /> 📄 Baixar apenas o arquivo .SRT
      </Button>

      {/* ── Publish / Schedule ── */}
      <div className="border-t pt-4 space-y-3" style={{ borderColor: "var(--border-subtle)" }}>
        <p className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Send className="w-4 h-4 text-primary" /> Publicar ou Agendar
        </p>
        {processedBlob ? (
          <p className="text-xs text-green-500">✓ Publicará o vídeo com a legenda queimada.</p>
        ) : (
          <p className="text-xs text-muted-foreground">Publicará o vídeo importado. (Gere "Baixar Vídeo com Legendas" antes para publicar com a legenda embutida.)</p>
        )}

        {accounts.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nenhuma conta conectada. Conecte suas redes em "Contas".</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {accounts.map((acc) => {
              const id = (acc._id || acc.id)!;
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

        <Textarea
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Legenda/descrição do post (opcional)"
          className="min-h-[70px] text-sm bg-accent/20 border-border"
        />

        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-muted-foreground shrink-0" />
          <Input
            type="datetime-local"
            value={scheduleAt}
            onChange={(e) => setScheduleAt(e.target.value)}
            className="text-sm bg-accent/20 border-border"
          />
        </div>
        <p className="text-[11px] text-muted-foreground -mt-1">Deixe a data vazia para publicar agora.</p>

        <Button onClick={handlePublish} disabled={publishing || !videoFile || accounts.length === 0} className="w-full gap-2">
          {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : scheduleAt ? <Clock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
          {scheduleAt ? "Agendar vídeo" : "Publicar agora"}
        </Button>
      </div>
    </div>
  );
}
