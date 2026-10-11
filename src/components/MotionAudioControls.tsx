import { useIdioma } from "@/contexts/IdiomaContext";
import { VOZES_NARRACAO } from "@/services/hyperframesService";

export default function MotionAudioControls({ text, voice, url, musicUrl, seconds, duration, busy, disabled, onTextChange, onVoiceChange, onUrlChange, onMusicChange, onGenerate }: {
  text: string; voice: string; url: string; musicUrl: string; seconds: number; duration: number;
  busy: boolean; disabled: boolean;
  onTextChange: (value: string) => void; onVoiceChange: (value: string) => void;
  onUrlChange: (value: string) => void; onMusicChange: (value: string) => void;
  onGenerate: () => void;
}) {
  const { idioma } = useIdioma();
  const label = (pt: string, en: string) => idioma === "en" ? en : pt;
  const control = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
  return <details className="rounded-md border border-input p-3">
    <summary className="cursor-pointer text-sm font-medium">{label("Voz e música do motion", "Motion voice and music")}</summary>
    <fieldset disabled={disabled || busy} className="mt-3 space-y-3 disabled:opacity-60">
      <label className="block space-y-1 text-xs"><span>{label("Texto da narração", "Narration script")}</span><textarea className={control} rows={4} maxLength={4000} value={text} onChange={(e) => onTextChange(e.target.value)} /></label>
      <label className="block space-y-1 text-xs"><span>{label("Voz em português", "Portuguese voice")}</span><select className={control} value={voice} onChange={(e) => onVoiceChange(e.target.value)}>{VOZES_NARRACAO.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <button type="button" className={control} disabled={!text.trim() || text.length > 4000} onClick={onGenerate}>{busy ? label("Gerando voz…", "Generating voice…") : label("Gerar voz para o motion", "Generate motion voice")}</button>
      <p className="text-xs text-muted-foreground">{label(`A voz será ajustada para ${duration}s. O roteiro pode ser encurtado para caber.`, `Voice will fit ${duration}s. The script may be shortened to fit.`)}</p>
      <label className="block space-y-1 text-xs"><span>{label("Áudio pronto (URL HTTPS)", "Existing audio (HTTPS URL)")}</span><input type="url" className={control} value={url} onChange={(e) => onUrlChange(e.target.value)} placeholder="https://…/voz.mp3" /></label>
      {url && <audio aria-label={label("Ouvir narração", "Listen to narration")} controls src={url} preload="none" className="w-full" />}
      {seconds > duration + 0.05 && <p role="status" className="text-xs text-amber-500">{label("A voz é maior que o motion. Gere novamente para encaixar na duração escolhida.", "Voice is longer than the motion. Generate it again to fit the selected duration.")}</p>}
      <label className="block space-y-1 text-xs"><span>{label("Música de fundo (URL HTTPS)", "Background music (HTTPS URL)")}</span><input type="url" className={control} value={musicUrl} onChange={(e) => onMusicChange(e.target.value)} placeholder="https://…/musica.mp3" /></label>
      {(url || musicUrl) && <p className="text-xs text-muted-foreground">{label("O áudio será incluído ao salvar e renderizar, inclusive em um motion já criado. Apague a URL para remover a faixa.", "Audio is included when saving and rendering, including existing motion. Clear the URL to remove a track.")}</p>}
    </fieldset>
  </details>;
}
