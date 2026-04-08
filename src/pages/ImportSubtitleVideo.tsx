import { useState } from "react";
import { Subtitles } from "lucide-react";
import StepImport from "@/components/video-import/StepImport";
import StepSubtitles from "@/components/video-import/StepSubtitles";
import StepVideoTransitions from "@/components/video-import/StepVideoTransitions";
import StepSubtitleTransitions from "@/components/video-import/StepSubtitleTransitions";
import SubtitlePreviewOverlay from "@/components/video-import/SubtitlePreviewOverlay";
import VideoActions from "@/components/VideoActions";
import type {
  SubtitleEntry,
  VideoTransition,
  TransitionIntensity,
  SubtitleTransition,
  SubtitleStyle,
  SubtitlePosition,
} from "@/components/video-import/types";

export default function ImportSubtitleVideo() {
  // Step 1
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);

  // Step 2
  const [subtitles, setSubtitles] = useState<SubtitleEntry[]>([]);
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);

  // Step 3
  const [transition, setTransition] = useState<VideoTransition>("fade");
  const [intensity, setIntensity] = useState<TransitionIntensity>("normal");
  const [autoApply, setAutoApply] = useState(true);

  // Step 4
  const [subTransition, setSubTransition] = useState<SubtitleTransition>("pop");
  const [subStyle, setSubStyle] = useState<SubtitleStyle>("white-classic");
  const [subPosition, setSubPosition] = useState<SubtitlePosition>("bottom");

  const handleFileSelect = (file: File, url: string) => {
    setVideoFile(file);
    setVideoPreviewUrl(url);
    setSubtitles([]);
    setDetectedLanguage(null);
  };

  const currentSubText = subtitles.length > 0 ? subtitles[0].text : "";

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Subtitles className="w-6 h-6 text-primary" />
          Importar e Legendar Vídeo
        </h1>
        <p className="text-muted-foreground text-sm">
          Importe, legende, adicione transições e publique — tudo num só lugar
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Steps */}
        <div className="space-y-6">
          <div className="glass rounded-xl p-5">
            <StepImport
              videoFile={videoFile}
              videoPreviewUrl={videoPreviewUrl}
              onFileSelect={handleFileSelect}
            />
          </div>

          {videoPreviewUrl && (
            <div className="glass rounded-xl p-5">
              <StepSubtitles
                videoFile={videoFile}
                subtitles={subtitles}
                onSubtitlesChange={setSubtitles}
                detectedLanguage={detectedLanguage}
                onDetectedLanguage={setDetectedLanguage}
              />
            </div>
          )}

          {subtitles.length > 0 && (
            <>
              <div className="glass rounded-xl p-5">
                <StepVideoTransitions
                  transition={transition}
                  intensity={intensity}
                  autoApply={autoApply}
                  onTransition={setTransition}
                  onIntensity={setIntensity}
                  onAutoApply={setAutoApply}
                />
              </div>
              <div className="glass rounded-xl p-5">
                <StepSubtitleTransitions
                  subTransition={subTransition}
                  subStyle={subStyle}
                  subPosition={subPosition}
                  onSubTransition={setSubTransition}
                  onSubStyle={setSubStyle}
                  onSubPosition={setSubPosition}
                />
              </div>
            </>
          )}
        </div>

        {/* Right: Preview + Actions */}
        <div className="space-y-4">
          <div className="glass rounded-xl p-5 space-y-4">
            <h3 className="font-semibold text-foreground">Preview</h3>

            {!videoPreviewUrl ? (
              <div className="aspect-video rounded-lg bg-accent/20 border border-dashed border-border flex flex-col items-center justify-center text-muted-foreground">
                <Subtitles className="w-12 h-12 mb-2 opacity-40" />
                <p className="text-sm">Importe um vídeo para começar</p>
              </div>
            ) : (
              <div className="relative aspect-video rounded-lg overflow-hidden border border-border bg-black">
                <video src={videoPreviewUrl} controls className="w-full h-full object-contain" />
                {subtitles.length > 0 && (
                  <SubtitlePreviewOverlay
                    text={currentSubText}
                    style={subStyle}
                    position={subPosition}
                    transition={subTransition}
                  />
                )}
              </div>
            )}

            {/* Step 5: Actions */}
            {videoPreviewUrl && subtitles.length > 0 && (
              <VideoActions videoUrl={videoPreviewUrl} />
            )}
          </div>

          {/* Info */}
          {!videoPreviewUrl && (
            <div className="glass rounded-xl p-4">
              <h4 className="text-sm font-medium text-foreground mb-2">✨ O que você pode fazer:</h4>
              <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
                <li>Importar vídeo do dispositivo ou Google Drive</li>
                <li>Gerar legendas automáticas com IA (Whisper)</li>
                <li>Adicionar transições entre cenas do vídeo</li>
                <li>Animar legendas sincronizadas palavra por palavra</li>
                <li>Baixar, publicar ou agendar o vídeo final</li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
