import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  VIDEO_TRANSITIONS,
  TRANSITION_INTENSITIES,
  type VideoTransition,
  type TransitionIntensity,
} from "./types";

interface StepVideoTransitionsProps {
  transition: VideoTransition;
  intensity: TransitionIntensity;
  autoApply: boolean;
  onTransition: (t: VideoTransition) => void;
  onIntensity: (i: TransitionIntensity) => void;
  onAutoApply: (v: boolean) => void;
}

export default function StepVideoTransitions({
  transition, intensity, autoApply,
  onTransition, onIntensity, onAutoApply,
}: StepVideoTransitionsProps) {
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold text-foreground">3. Transições do Vídeo</h3>

      <div className="space-y-2">
        <Label className="text-sm font-medium">Tipo de transição</Label>
        <div className="grid grid-cols-2 gap-2">
          {VIDEO_TRANSITIONS.map((t) => (
            <button
              key={t.value}
              onClick={() => onTransition(t.value)}
              className={`flex items-center gap-2 p-3 rounded-lg border transition-all text-left ${
                transition === t.value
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
        <Label className="text-sm font-medium">Intensidade</Label>
        <div className="grid grid-cols-3 gap-2">
          {TRANSITION_INTENSITIES.map((i) => (
            <button
              key={i.value}
              onClick={() => onIntensity(i.value)}
              className={`p-2 rounded-lg border text-sm font-medium transition-all ${
                intensity === i.value
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
              }`}
            >
              {i.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-accent/10">
        <div>
          <p className="text-sm font-medium text-foreground">Aplicar em todos os cortes</p>
          <p className="text-xs text-muted-foreground">Automático em todas as transições</p>
        </div>
        <Switch checked={autoApply} onCheckedChange={onAutoApply} />
      </div>
    </div>
  );
}
