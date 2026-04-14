import { useState, useRef, useCallback } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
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

export default function VideoSubtitleActions({
  videoFile,
  subtitles,
}: VideoSubtitleActionsProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const ffmpegRef = useRef<any>(null);

  const downloadWithSubtitles = useCallback(async () => {
    if (!videoFile || subtitles.length === 0) return;

    setIsProcessing(true);
    setProgress(0);

    try {
      const { FFmpeg } = await import("@ffmpeg/ffmpeg");
      const { fetchFile, toBlobURL } = await import("@ffmpeg/util");

      const ffmpeg = new FFmpeg();
      ffmpegRef.current = ffmpeg;

      ffmpeg.on("progress", ({ progress: p }) => {
        setProgress(Math.min(Math.round(p * 100), 100));
      });

      const baseURL = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm";
      await ffmpeg.load({
        coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
      });

      await ffmpeg.writeFile("input.mp4", await fetchFile(videoFile));

      const srtContent = toSRT(subtitles);
      const encoder = new TextEncoder();
      await ffmpeg.writeFile("subtitles.srt", encoder.encode(srtContent));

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
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "video-legendado.mp4";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast.success("✅ Vídeo com legendas baixado com sucesso!");
    } catch (error) {
      console.error("FFmpeg error:", error);
      const msg =
        error instanceof Error && error.message.includes("SharedArrayBuffer")
          ? "Seu navegador não suporta o processamento de vídeo. Tente no Chrome ou Edge."
          : "Não foi possível carregar o processador de vídeo. Verifique sua conexão e tente novamente.";
      toast.error(msg);
    } finally {
      setIsProcessing(false);
      setProgress(0);
      ffmpegRef.current = null;
    }
  }, [videoFile, subtitles]);

  const downloadSRT = useCallback(() => {
    if (subtitles.length === 0) return;
    const srtContent = toSRT(subtitles);
    const blob = new Blob([srtContent], { type: "text/plain" });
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

  const disabled = subtitles.length === 0;

  return (
    <div className="space-y-3">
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

      <Button
        onClick={downloadWithSubtitles}
        disabled={disabled || isProcessing}
        className="w-full h-12 gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
      >
        {isProcessing ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" />
            Aplicando legendas... (pode demorar alguns segundos)
          </>
        ) : (
          <>
            <Download className="w-5 h-5" />
            ⬇️ Baixar Vídeo com Legendas
          </>
        )}
      </Button>

      <Button
        onClick={downloadSRT}
        disabled={disabled || isProcessing}
        variant="ghost"
        className="w-full h-9 gap-2 text-sm text-muted-foreground"
      >
        <FileText className="w-4 h-4" />
        📄 Baixar apenas o arquivo .SRT
      </Button>
    </div>
  );
}
