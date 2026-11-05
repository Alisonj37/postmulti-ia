import { useIdioma } from "@/contexts/IdiomaContext";
import {
  VOZES_NARRACAO,
  CLIMAS_MUSICA,
  PROVEDORES_NARRACAO,
  MODELOS_GEMINI_TTS,
  type GeminiTtsModel,
} from "@/services/hyperframesService";
import type { MotionCaptionStyle } from "../../cf-shared/motionComposition";

export default function MotionAudioControls({
  text,
  voice,
  url,
  musicUrl,
  seconds,
  duration,
  busy,
  disabled,
  onTextChange,
  onVoiceChange,
  onUrlChange,
  onMusicChange,
  onGenerate,
  timedCaptionsCount = 0,
  captionStyle = "capcut",
  onCaptionStyleChange,
  musicMood = "calm",
  onMusicMoodChange,
  onFindMusic,
  findingMusic = false,
  musicCredit = "",
  enabled = true,
  onEnabledChange,
  status,
  ttsProvider = "gemini",
  onTtsProviderChange,
  geminiTtsModel = "gemini-3.8-flash-lite-tts",
  onGeminiTtsModelChange,
}: {
  text: string;
  voice: string;
  url: string;
  musicUrl: string;
  seconds: number;
  duration: number;
  busy: boolean;
  disabled: boolean;
  onTextChange: (value: string) => void;
  onVoiceChange: (value: string) => void;
  onUrlChange: (value: string) => void;
  onMusicChange: (value: string) => void;
  onGenerate: () => void;
  timedCaptionsCount?: number;
  captionStyle?: MotionCaptionStyle;
  onCaptionStyleChange?: (style: MotionCaptionStyle) => void;
  musicMood?: string;
  onMusicMoodChange?: (mood: string) => void;
  onFindMusic?: () => void;
  findingMusic?: boolean;
  musicCredit?: string;
  enabled?: boolean;
  onEnabledChange?: (enabled: boolean) => void;
  status?: string;
  ttsProvider?: "gemini" | "openai";
  onTtsProviderChange?: (provider: "gemini" | "openai") => void;
  geminiTtsModel?: GeminiTtsModel;
  onGeminiTtsModelChange?: (model: GeminiTtsModel) => void;
}) {
  const { idioma } = useIdioma();
  const label = (pt: string, en: string) => (idioma === "en" ? en : pt);
  const control = "w-full rounded-md border border-slate-700/80 bg-[#070A12] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none";

  const captionStyles: { id: MotionCaptionStyle; pt: string; en: string }[] = [
    { id: "capcut", pt: "Destaque Amarelo (CapCut)", en: "Yellow Highlight (CapCut)" },
    { id: "cinema", pt: "Tarja Cinema Escura", en: "Dark Cinema Box" },
    { id: "neon", pt: "Neon Ciano Moderno", en: "Modern Cyan Neon" },
    { id: "minimal", pt: "Minimalista Claro", en: "Clean Light Minimal" },
    { id: "none", pt: "Ocultar legenda sobreposta", en: "Hide caption overlay" },
  ];

  return (
    <details className="rounded-xl border border-cyan-500/25 bg-[#0B101D]/90 p-3.5" open>
      <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center justify-between">
        <span>{label("Voz, Legenda Sincronizada e Música do Motion", "Motion Voice, Synced Captions & Music")}</span>
        <span className="text-[10px] font-mono font-normal text-slate-400">
          {url ? label("Voz ativa", "Voice ready") : label("Sem voz", "No voice")}
          {timedCaptionsCount > 0 ? ` · ${timedCaptionsCount} leg.` : ""}
        </span>
      </summary>
      {onEnabledChange && <label className="mt-3 flex items-center gap-2 text-xs text-slate-300">
        <input type="checkbox" checked={enabled} disabled={disabled} onChange={(e) => onEnabledChange(e.target.checked)} />
        {label("Incluir narração e legendas", "Include narration and captions")}
      </label>}
      <p className="mt-2 text-xs text-slate-400">
        {label(
          "Prioridade principal: Google Gemini 3.8 TTS (vozes Kore, Charon, Zephyr, Puck, Fenrir), com OpenAI TTS disponível como opção.",
          "Primary priority: Google Gemini 3.8 TTS (voices Kore, Charon, Zephyr, Puck, Fenrir), with OpenAI TTS available as an option.",
        )}
      </p>
      {status && <p role="status" className="mt-2 text-xs text-cyan-200">{status}</p>}
      <fieldset disabled={disabled || busy || findingMusic} className="mt-3 space-y-3 disabled:opacity-60">
        <fieldset disabled={!enabled} className="space-y-3 disabled:opacity-60">
        {onTtsProviderChange && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block space-y-1 text-xs text-slate-300">
              <span>{label("Motor de Voz (TTS)", "Voice Engine (TTS)")}</span>
              <select
                className={control}
                value={ttsProvider}
                onChange={(e) => onTtsProviderChange(e.target.value as "gemini" | "openai")}
              >
                {PROVEDORES_NARRACAO.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            {ttsProvider === "gemini" && onGeminiTtsModelChange && (
              <label className="block space-y-1 text-xs text-slate-300">
                <span>{label("Modelo Gemini 3.8 TTS", "Gemini 3.8 TTS Model")}</span>
                <select
                  className={control}
                  value={geminiTtsModel}
                  onChange={(e) => onGeminiTtsModelChange(e.target.value as GeminiTtsModel)}
                >
                  {MODELOS_GEMINI_TTS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        <label className="block space-y-1 text-xs text-slate-300">
          <span className="font-medium">{label("Texto da narração e legendas", "Narration & captions script")}</span>
          <textarea
            className={control}
            rows={3}
            maxLength={4000}
            value={text}
            onChange={(e) => onTextChange(e.target.value)}
            placeholder={label(
              "Digite o que a voz deve narrar. As legendas sincronizadas serão geradas automaticamente a partir deste texto...",
              "Type what the voice should narrate. Synchronized captions will be generated automatically...",
            )}
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="block space-y-1 text-xs text-slate-300">
            <span>{label("Voz em português", "Portuguese voice")}</span>
            <select className={control} value={voice} onChange={(e) => onVoiceChange(e.target.value)}>
              {VOZES_NARRACAO.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          {onCaptionStyleChange && (
            <label className="block space-y-1 text-xs text-slate-300">
              <span>{label("Estilo da legenda automática", "Auto-caption style")}</span>
              <select
                className={control}
                value={captionStyle}
                onChange={(e) => onCaptionStyleChange(e.target.value as MotionCaptionStyle)}
              >
                {captionStyles.map((item) => (
                  <option key={item.id} value={item.id}>
                    {label(item.pt, item.en)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <button
          type="button"
          className="w-full rounded-lg border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-3 py-2 text-xs font-semibold text-cyan-200 transition-colors disabled:opacity-40"
          disabled={!text.trim() || text.length > 4000}
          onClick={onGenerate}
        >
          {busy
            ? label("Gerando voz e legendas…", "Generating voice & captions…")
            : label("Gerar voz para o motion", "Generate motion voice")}
        </button>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>
            {label(
              `A voz e as legendas serão sincronizadas para ${duration}s.`,
              `Voice and captions will be synced to ${duration}s.`,
            )}
          </span>
          {timedCaptionsCount > 0 && captionStyle !== "none" && (
            <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
              {label(
                `✓ ${timedCaptionsCount} legendas sincronizadas no vídeo`,
                `✓ ${timedCaptionsCount} synced captions on video`,
              )}
            </span>
          )}
        </div>

        <label className="block space-y-1 text-xs text-slate-300">
          <span>{label("Áudio pronto (URL HTTPS)", "Existing audio (HTTPS URL)")}</span>
          <input
            type="url"
            className={control}
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="https://…/voz.mp3"
          />
        </label>

        {url && (
          <audio
            aria-label={label("Ouvir narração", "Listen to narration")}
            controls
            src={url}
            preload="none"
            className="w-full h-8"
          />
        )}

        {seconds > duration + 0.05 && (
          <p role="status" className="text-xs text-amber-400">
            {label(
              "A voz é maior que o motion. Gere novamente para encaixar na duração escolhida.",
              "Voice is longer than the motion. Generate it again to fit the selected duration.",
            )}
          </p>
        )}

        </fieldset>
        <div className="border-t border-slate-800/80 pt-2.5 space-y-2">
          <label className="block space-y-1 text-xs text-slate-300">
            <span>{label("Música de fundo (URL HTTPS)", "Background music (HTTPS URL)")}</span>
            <input
              type="url"
              className={control}
              value={musicUrl}
              onChange={(e) => onMusicChange(e.target.value)}
              placeholder="https://…/musica.mp3"
            />
          </label>

          {onFindMusic && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-1">
                {CLIMAS_MUSICA.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onMusicMoodChange?.(c.id)}
                    className={`px-2 py-1 rounded text-[11px] border transition-colors ${
                      musicMood === c.id
                        ? "bg-cyan-500/20 text-cyan-200 border-cyan-500/50 font-semibold"
                        : "bg-[#070A12] text-slate-400 border-slate-800 hover:text-slate-200"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onFindMusic}
                className="w-full rounded-lg border border-slate-700 bg-[#111827] hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors"
              >
                {findingMusic
                  ? label("Buscando trilha gratuita…", "Searching free music…")
                  : label("Buscar trilha sonora gratuita (1 clique)", "Find free soundtrack (1 click)")}
              </button>
              {musicCredit && <p className="text-[10px] text-slate-400 truncate">{musicCredit}</p>}
            </div>
          )}
        </div>

        {(url || musicUrl) && (
          <p className="text-[11px] text-emerald-400">
            {label(
              "O áudio pronto entra na prévia e na exportação. As legendas automáticas acompanham a voz gerada neste painel.",
              "Ready audio is included in preview and export. Automatic captions accompany voice generated in this panel.",
            )}
          </p>
        )}
      </fieldset>
    </details>
  );
}

