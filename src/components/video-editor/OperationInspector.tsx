import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { OPERATION_META, CATEGORY_ACCENT } from "./operationChips";
import { n, type OpDraft } from "./opDraft";
import { useIdioma } from "@/contexts/IdiomaContext";

const WATERMARK_POSITIONS = ["north", "south", "east", "west", "center", "northeast", "northwest", "southeast", "southwest"];
const TRANSITIONS = ["cut", "fade", "wipeleft", "wiperight"];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-[11px] font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

function NumberSlider({ label, value, onChange, min, max, step, defaultValue }: {
  label: string;
  value: string | undefined;
  onChange: (v: string) => void;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
}) {
  const { t } = useIdioma();
  const current = n(value) ?? undefined;
  return (
    <Field label={`${label}${current === undefined ? ` (${t("editor.padrao")}: ${defaultValue})` : `: ${current}`}`}>
      <Slider
        value={[current ?? defaultValue]}
        min={min}
        max={max}
        step={step}
        onValueChange={([v]) => onChange(String(v))}
      />
    </Field>
  );
}

/** Contextual panel showing only the selected operation's fields — replaces Phase 1's "every card always expanded" list. */
export function OperationInspector({ draft, onChange }: { draft: OpDraft; onChange: (patch: Partial<OpDraft>) => void }) {
  const { t } = useIdioma();
  const meta = OPERATION_META[draft.type];
  const Icon = meta.icon;
  const accent = CATEGORY_ACCENT[meta.category];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 pb-3" style={{ borderBottom: "1px solid var(--border-subtle)" }}>
        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: `${accent}22` }}>
          <Icon className="w-4 h-4" style={{ color: accent }} />
        </div>
        <h4 className="font-semibold text-foreground">{meta.label}</h4>
      </div>

      {draft.type === "trim" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("editor.inicioS")}><Input value={draft.start || ""} onChange={(e) => onChange({ start: e.target.value })} className="bg-background" /></Field>
          <Field label={t("editor.fimS")}><Input value={draft.end || ""} onChange={(e) => onChange({ end: e.target.value })} className="bg-background" /></Field>
        </div>
      )}

      {draft.type === "burn_captions" && (
        <div className="space-y-3">
          <p className="text-[11px] text-muted-foreground">{t("editor.falaTranscrita")}</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("editor.tamanhoFonte")}><Input placeholder="44" value={draft.fontSize || ""} onChange={(e) => onChange({ fontSize: e.target.value })} className="bg-background" /></Field>
            <Field label={t("editor.palavrasPorVez")}><Input placeholder="3" value={draft.maxWords || ""} onChange={(e) => onChange({ maxWords: e.target.value })} className="bg-background" /></Field>
            <Field label={t("editor.corBase")}><Input placeholder="#FFFFFF" value={draft.color || ""} onChange={(e) => onChange({ color: e.target.value })} className="bg-background" /></Field>
            <Field label={t("editor.corDestaque")}><Input placeholder="#FFD60A" value={draft.highlightColor || ""} onChange={(e) => onChange({ highlightColor: e.target.value })} className="bg-background" /></Field>
          </div>
        </div>
      )}

      {draft.type === "watermark" && (
        <div className="space-y-3">
          <Field label={t("editor.urlImagem")}><Input value={draft.imageUrl || ""} onChange={(e) => onChange({ imageUrl: e.target.value })} className="bg-background" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("editor.posicao")}>
              <Select value={draft.position || "southeast"} onValueChange={(v) => onChange({ position: v })}>
                <SelectTrigger className="bg-background"><SelectValue /></SelectTrigger>
                <SelectContent>{WATERMARK_POSITIONS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <NumberSlider label={t("editor.opacidade")} value={draft.opacity} onChange={(v) => onChange({ opacity: v })} min={0} max={1} step={0.05} defaultValue={1} />
          </div>
        </div>
      )}

      {draft.type === "delogo" && (
        <div className="space-y-3">
          <p className="text-[11px] text-muted-foreground">{t("editor.delogoAjuda")}</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="X"><Input value={draft.x || "0"} onChange={(e) => onChange({ x: e.target.value })} className="bg-background" /></Field>
            <Field label="Y"><Input value={draft.y || "0"} onChange={(e) => onChange({ y: e.target.value })} className="bg-background" /></Field>
            <Field label={t("editor.largura")}><Input value={draft.width || "0"} onChange={(e) => onChange({ width: e.target.value })} className="bg-background" /></Field>
            <Field label={t("editor.altura")}><Input value={draft.height || "0"} onChange={(e) => onChange({ height: e.target.value })} className="bg-background" /></Field>
          </div>
        </div>
      )}

      {draft.type === "chromakey" && (
        <div className="space-y-3">
          <p className="text-[11px] text-muted-foreground">{t("editor.chromakeyAjuda")}</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("editor.corARemover")}><Input placeholder="0x00FF00" value={draft.keyColor || ""} onChange={(e) => onChange({ keyColor: e.target.value })} className="bg-background" /></Field>
            <Field label={t("editor.corDeFundo")}><Input placeholder="black" value={draft.backgroundColor || ""} onChange={(e) => onChange({ backgroundColor: e.target.value })} className="bg-background" /></Field>
          </div>
          <NumberSlider label={t("editor.similaridade")} value={draft.similarity} onChange={(v) => onChange({ similarity: v })} min={0} max={1} step={0.05} defaultValue={0.3} />
          <NumberSlider label={t("editor.suavizacaoBorda")} value={draft.blend} onChange={(v) => onChange({ blend: v })} min={0} max={1} step={0.05} defaultValue={0.1} />
        </div>
      )}

      {draft.type === "silence_trim" && (
        <div className="space-y-3">
          <p className="text-[11px] text-muted-foreground">{t("editor.silencioAjuda")}</p>
          <NumberSlider label={t("editor.sensibilidadeDb")} value={draft.thresholdDb} onChange={(v) => onChange({ thresholdDb: v })} min={-60} max={-10} step={1} defaultValue={-30} />
          <NumberSlider label={t("editor.duracaoMinimaSilencio")} value={draft.minSilenceDurationSec} onChange={(v) => onChange({ minSilenceDurationSec: v })} min={0.1} max={3} step={0.1} defaultValue={0.5} />
          <NumberSlider label={t("editor.margemFala")} value={draft.paddingSec} onChange={(v) => onChange({ paddingSec: v })} min={0} max={1} step={0.05} defaultValue={0.15} />
        </div>
      )}

      {draft.type === "concat_transition" && (
        <div className="space-y-3">
          <Field label={t("editor.urlProximoClipe")}><Input value={draft.nextClipUrl || ""} onChange={(e) => onChange({ nextClipUrl: e.target.value })} className="bg-background" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("editor.transicao")}>
              <Select value={draft.transition || "cut"} onValueChange={(v) => onChange({ transition: v })}>
                <SelectTrigger className="bg-background"><SelectValue /></SelectTrigger>
                <SelectContent>{TRANSITIONS.map((transicao) => <SelectItem key={transicao} value={transicao}>{transicao}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label={t("editor.duracaoS")}>
              <Input value={draft.durationSec || ""} onChange={(e) => onChange({ durationSec: e.target.value })} className="bg-background" disabled={draft.transition === "cut"} />
            </Field>
          </div>
        </div>
      )}

      {draft.type === "audio_track" && (
        <div className="space-y-3">
          <Field label={t("editor.urlAudio")}><Input value={draft.audioUrl || ""} onChange={(e) => onChange({ audioUrl: e.target.value })} className="bg-background" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("editor.modo")}>
              <Select value={draft.mode || "mix"} onValueChange={(v) => onChange({ mode: v })}>
                <SelectTrigger className="bg-background"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="mix">{t("editor.misturar")}</SelectItem>
                  <SelectItem value="replace">{t("editor.substituir")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <NumberSlider label={t("editor.volume")} value={draft.volume} onChange={(v) => onChange({ volume: v })} min={0} max={2} step={0.1} defaultValue={1} />
          </div>
        </div>
      )}

      {draft.type === "raw_filter" && (
        <Field label={t("editor.argumentosFfmpeg")}>
          <Textarea
            placeholder={"-vf\nhue=s=0"}
            value={draft.rawArgs || ""}
            onChange={(e) => onChange({ rawArgs: e.target.value })}
            className="bg-background min-h-[80px] font-mono text-xs"
          />
        </Field>
      )}
    </div>
  );
}
