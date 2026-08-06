import { useEffect, useState, type RefObject, type ReactNode } from "react";
import { Play, Pause, AlertTriangle } from "lucide-react";
import { formatTimecode } from "./timelineMath";

export function ScrubberPreview({
  videoUrl,
  videoRef,
  playing,
  onTogglePlay,
  currentTime,
  duration,
  onLoadedMetadata,
  onTimeUpdate,
  overlay,
}: {
  videoUrl: string;
  videoRef: RefObject<HTMLVideoElement>;
  playing: boolean;
  onTogglePlay: () => void;
  currentTime: number;
  duration: number;
  onLoadedMetadata: (duration: number, width: number, height: number) => void;
  onTimeUpdate: (t: number) => void;
  overlay?: ReactNode;
}) {
  // Sem isto, um vídeo que o navegador não consegue tocar (link do Drive que
  // devolve HTML em vez do arquivo, bloqueio de CORS, servidor sem suporte a
  // requisição Range, codec não suportado) simplesmente ficava PRETO, sem
  // nenhuma mensagem — o usuário não tinha como saber o que deu errado.
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => setLoadError(null), [videoUrl]);

  return (
    <div className="relative w-full rounded-xl overflow-hidden bg-black" style={{ boxShadow: "var(--shadow-glow)" }}>
      <video
        ref={videoRef}
        src={videoUrl}
        className="w-full aspect-video object-contain bg-black cursor-pointer"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setLoadError(null);
          onLoadedMetadata(v.duration, v.videoWidth, v.videoHeight);
        }}
        onError={() =>
          setLoadError(
            "O navegador não conseguiu abrir este vídeo. Se o link for do Google Drive, confirme que o compartilhamento está como \"qualquer pessoa com o link\" — e prefira importar pelo botão de upload, que passa o arquivo pelo servidor.",
          )
        }
        onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
        onClick={onTogglePlay}
        playsInline
      />
      {loadError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center" style={{ background: "rgba(8,11,18,0.92)" }}>
          <AlertTriangle className="w-8 h-8" style={{ color: "var(--accent-warning)" }} />
          <p className="text-xs text-muted-foreground max-w-sm">{loadError}</p>
        </div>
      )}
      {overlay}
      <button
        onClick={onTogglePlay}
        className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:brightness-125"
        style={{ background: "rgba(8,11,18,0.65)", border: "1px solid var(--border-subtle)" }}
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        {formatTimecode(currentTime)} / {formatTimecode(duration)}
      </button>
    </div>
  );
}
