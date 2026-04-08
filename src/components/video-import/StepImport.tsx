import { useRef } from "react";
import { Upload, Cloud, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface StepImportProps {
  videoFile: File | null;
  videoPreviewUrl: string | null;
  onFileSelect: (file: File, url: string) => void;
}

const ACCEPTED = ".mp4,.mov,.avi,.webm,.mkv";
const MAX_SIZE = 2 * 1024 * 1024 * 1024; // 2GB

export default function StepImport({ videoFile, videoPreviewUrl, onFileSelect }: StepImportProps) {
  const inputRef = useRef<HTMLInputElement>(null);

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
