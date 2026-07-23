import { useState } from "react";
import { Sparkles, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { invokeEdgeFunction } from "@/services/edgeFunctionDebug";
import type { SubtitleEntry } from "./types";

interface StepSubtitlesProps {
  videoFile: File | null;
  subtitles: SubtitleEntry[];
  onSubtitlesChange: (subs: SubtitleEntry[]) => void;
  detectedLanguage: string | null;
  onDetectedLanguage: (lang: string) => void;
}

export default function StepSubtitles({ videoFile, subtitles, onSubtitlesChange, detectedLanguage, onDetectedLanguage }: StepSubtitlesProps) {
  const [generating, setGenerating] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);

  const handleGenerate = async () => {
    if (!videoFile) {
      toast.error("Importe um vídeo primeiro");
      return;
    }

    const { getApiKey } = await import("@/services/apiKeyService");
    const openaiKey = await getApiKey("openai", "VITE_OPENAI_API_KEY");
    if (!openaiKey) {
      toast.error("Configure sua chave OpenAI em Configurações");
      return;
    }

    setGenerating(true);
    try {
      // Convert file to base64
      const buffer = await videoFile.arrayBuffer();
      const base64 = btoa(
        new Uint8Array(buffer).reduce((data, byte) => data + String.fromCharCode(byte), "")
      );

      const { data, error } = await invokeEdgeFunction("whisper-transcribe", {
          audioBase64: base64,
          fileName: videoFile.name,
          openaiApiKey: openaiKey,
      });

      if (error || !data?.segments) {
        throw new Error(data?.error || "Falha na transcrição");
      }

      const subs: SubtitleEntry[] = (data.segments as { start: number; end: number; text: string }[]).map((seg, i) => ({
        id: `sub-${i}`,
        start: seg.start,
        end: seg.end,
        text: seg.text.trim(),
      }));

      onSubtitlesChange(subs);
      if (data.language) onDetectedLanguage(data.language);
      toast.success(`${subs.length} legendas geradas!`);
    } catch (err) {
      console.error("Whisper error:", err);
      toast.error(err instanceof Error ? err.message : "Erro ao gerar legendas");
    } finally {
      setGenerating(false);
    }
  };

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  const updateSubtitle = (idx: number, text: string) => {
    const updated = [...subtitles];
    updated[idx] = { ...updated[idx], text };
    onSubtitlesChange(updated);
  };

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold text-foreground">2. Legendas com IA</h3>

      <Button
        onClick={handleGenerate}
        disabled={generating || !videoFile}
        className="w-full gap-2"
      >
        {generating ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Transcrevendo com Whisper...
          </>
        ) : (
          <>
            <Sparkles className="w-4 h-4" />
            Gerar Legendas com IA
          </>
        )}
      </Button>

      {detectedLanguage && (
        <p className="text-xs text-muted-foreground">
          🌐 Idioma detectado: <span className="text-foreground font-medium">{detectedLanguage}</span>
        </p>
      )}

      {subtitles.length > 0 && (
        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
          <Label className="text-sm font-medium text-foreground">Legendas editáveis ({subtitles.length})</Label>
          {subtitles.map((sub, idx) => (
            <div key={sub.id} className="flex gap-2 items-start p-2 rounded-lg border border-border bg-accent/10 text-sm">
              <span className="text-xs text-muted-foreground whitespace-nowrap mt-1">
                {formatTime(sub.start)}–{formatTime(sub.end)}
              </span>
              {editingIdx === idx ? (
                <Textarea
                  value={sub.text}
                  onChange={(e) => updateSubtitle(idx, e.target.value)}
                  onBlur={() => setEditingIdx(null)}
                  autoFocus
                  className="flex-1 min-h-[40px] text-sm bg-accent/30 border-border"
                />
              ) : (
                <p
                  className="flex-1 cursor-pointer hover:text-primary transition-colors"
                  onClick={() => setEditingIdx(idx)}
                >
                  {sub.text}
                  <Pencil className="w-3 h-3 inline ml-1 opacity-40" />
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
