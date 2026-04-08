import { Label } from "@/components/ui/label";
import {
  SUBTITLE_TRANSITIONS,
  SUBTITLE_STYLES,
  SUBTITLE_POSITIONS,
  type SubtitleTransition,
  type SubtitleStyle,
  type SubtitlePosition,
} from "./types";

interface StepSubtitleTransitionsProps {
  subTransition: SubtitleTransition;
  subStyle: SubtitleStyle;
  subPosition: SubtitlePosition;
  onSubTransition: (v: SubtitleTransition) => void;
  onSubStyle: (v: SubtitleStyle) => void;
  onSubPosition: (v: SubtitlePosition) => void;
}

export default function StepSubtitleTransitions({
  subTransition, subStyle, subPosition,
  onSubTransition, onSubStyle, onSubPosition,
}: StepSubtitleTransitionsProps) {
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold text-foreground">4. Transições das Legendas</h3>

      <div className="space-y-2">
        <Label className="text-sm font-medium">Animação da legenda</Label>
        <div className="grid grid-cols-2 gap-2">
          {SUBTITLE_TRANSITIONS.map((t) => (
            <button
              key={t.value}
              onClick={() => onSubTransition(t.value)}
              className={`flex items-center gap-2 p-3 rounded-lg border transition-all text-left ${
                subTransition === t.value
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
              }`}
            >
              <span className="text-lg">{t.icon}</span>
              <div>
                <p className="text-sm font-medium">{t.label}</p>
                <p className="text-[10px] opacity-70">{t.desc}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-sm font-medium">Estilo visual</Label>
        <div className="grid grid-cols-2 gap-2">
          {SUBTITLE_STYLES.map((s) => (
            <button
              key={s.value}
              onClick={() => onSubStyle(s.value)}
              className={`p-3 rounded-lg border transition-all text-center ${
                subStyle === s.value
                  ? "border-primary bg-primary/10"
                  : "border-border bg-accent/20 hover:border-primary/50"
              }`}
            >
              <span className={`text-sm ${s.preview}`}>{s.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-sm font-medium">Posição</Label>
        <div className="grid grid-cols-3 gap-2">
          {SUBTITLE_POSITIONS.map((p) => (
            <button
              key={p.value}
              onClick={() => onSubPosition(p.value)}
              className={`p-2 rounded-lg border text-sm font-medium transition-all ${
                subPosition === p.value
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
