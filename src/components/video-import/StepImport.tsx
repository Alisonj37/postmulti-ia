import { useRef, useState } from "react";
import { Upload, Cloud, Link2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";

interface StepImportProps {
  videoFile: File | null;
  videoPreviewUrl: string | null;
  onFileSelect: (file: File, url: string) => void;
}

const ACCEPTED = ".mp4,.mov,.avi,.webm,.mkv";
const MAX_SIZE = 2 * 1024 * 1024 * 1024; // 2GB

export default function StepImport({ videoFile, videoPreviewUrl, onFileSelect }: StepImportProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [importing, setImporting] = useState(false);

  const handleFile = (file: File) => {
    if (file.size > MAX_SIZE) {
      toast.error("Arquivo muito grande. Máximo 2GB.");
      return;
    }
    const url = URL.createObjectURL(file);
    onFileSelect(file, url);
    toast.success(`Vídeo "${file.name}" importado!`);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  };

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error("Cole o link do vídeo");
      return;
    }
    setImporting(true);
    try {
      const res = await apiFetch(`/api/fetch-video?url=${encodeURIComponent(url)}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `Erro ${res.status}` }));
        throw new Error(err.error || `Erro ${res.status}`);
      }
      const blob = await res.blob();
      const name = url.split("/").pop()?.split("?")[0] || "video.mp4";
      const file = new File([blob], name.endsWith(".mp4") || name.includes(".") ? name : `${name}.mp4`, { type: blob.type || "video/mp4" });
      handleFile(file);
      setLinkUrl("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar link", { duration: 9000 });
    } finally {
      setImporting(false);
    }
  };

  const handleGoogleDrive = () => {
    toast.info("Importação do Google Drive será integrada em breve!");
  };

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold text-foreground">1. Importar Vídeo</h3>

      {!videoPreviewUrl ? (
        <div className="flex flex-col items-center gap-4 p-8 border-2 border-dashed border-border rounded-xl bg-accent/10">
          <Upload className="w-12 h-12 text-muted-foreground opacity-50" />
          <p className="text-sm text-muted-foreground">MP4, MOV, AVI — até 2GB</p>
          <div className="flex gap-3">
            <Button onClick={() => inputRef.current?.click()} className="gap-2">
              <Upload className="w-4 h-4" />
              Upload do Dispositivo
            </Button>
            <Button variant="outline" onClick={handleGoogleDrive} className="gap-2 border-border">
              <Cloud className="w-4 h-4" />
              Google Drive
            </Button>
          </div>
          <input ref={inputRef} type="file" accept={ACCEPTED} className="hidden" onChange={handleInputChange} />

          <div className="w-full flex items-center gap-2 pt-2">
            <div className="h-px flex-1 bg-border" />
            <span className="text-[11px] text-muted-foreground">ou importe por link</span>
            <div className="h-px flex-1 bg-border" />
          </div>
          <div className="w-full flex gap-2">
            <Input
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleImportLink()}
              placeholder="Cole o link direto do vídeo (.mp4)"
              className="text-sm bg-accent/20 border-border"
            />
            <Button onClick={handleImportLink} disabled={importing} variant="outline" className="gap-2 shrink-0">
              {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
              Importar
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground text-center">
            Link direto do arquivo (.mp4). Links de página do Instagram/TikTok/YouTube não são suportados.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="aspect-video rounded-lg overflow-hidden border border-border bg-black">
            <video src={videoPreviewUrl} controls className="w-full h-full object-contain" />
          </div>
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground truncate max-w-[200px]">
              📁 {videoFile?.name}
            </p>
            <Button variant="ghost" size="sm" onClick={() => inputRef.current?.click()} className="text-primary text-xs">
              Trocar vídeo
            </Button>
            <input ref={inputRef} type="file" accept={ACCEPTED} className="hidden" onChange={handleInputChange} />
          </div>
        </div>
      )}
    </div>
  );
}
