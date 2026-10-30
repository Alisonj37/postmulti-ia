import { useRef, useState } from "react";
import { useIdioma } from "@/contexts/IdiomaContext";
import { DEFAULT_MOTION_DESIGN, MOTION_PRESETS, TEXT_ANIMATIONS, normalizeMotionDesign, type MotionDesign, type MotionProfile } from "../../cf-shared/motionDesign";
import { MOTION_STYLE_COMMANDS, type MotionStyleCommand } from "../../cf-shared/motionStyleCatalog";
import { MOVIMENTOS_DE_CAMERA } from "../../cf-shared/movimentoDeCamera";
import { listMotionProfiles, saveMotionProfile, deleteMotionProfile, generateMotionDesign } from "@/services/motionDesignService";

const control = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const button = "rounded-md border border-input px-3 py-2 text-sm hover:bg-accent disabled:opacity-50";

export default function MotionDesignerPanel({ value, onChange }: { value: MotionDesign | null; onChange: (design: MotionDesign | null) => void }) {
  const { idioma, t } = useIdioma();
  const en = idioma === "en";
  const label = (pt: string, english: string) => en ? english : pt;
  const [profiles, setProfiles] = useState<MotionProfile[]>([]);
  const [selected, setSelected] = useState("");
  const [prompt, setPrompt] = useState("");
  const [provider, setProvider] = useState<"openai" | "openrouter">("openai");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [activeStyleCmd, setActiveStyleCmd] = useState<MotionStyleCommand | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const design = value || DEFAULT_MOTION_DESIGN;
  const patch = (update: Partial<MotionDesign>) => onChange({ ...design, ...update });

  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage("");
    try { await action(); }
    catch (error) { setMessage(error instanceof Error ? error.message : label("Não foi possível concluir.", "Could not complete the action.")); }
    finally { setBusy(false); }
  }

  function applyCatalogStyle(styleCmd: MotionStyleCommand) {
    setActiveStyleCmd(styleCmd);
    setSelected("");
    onChange(
      normalizeMotionDesign({
        ...DEFAULT_MOTION_DESIGN,
        name: `${styleCmd.name} (${styleCmd.labelPt})`,
        background: styleCmd.palette.background,
        primary: styleCmd.palette.primary,
        accent: styleCmd.palette.accent,
        text: styleCmd.palette.text,
        font: (styleCmd.presetDesign.font as MotionDesign["font"]) || "sans",
        pace: styleCmd.textReveal === "letters" ? "dynamic" : "balanced",
      }),
    );
    setPrompt(`${styleCmd.command} — ${styleCmd.promptDirective}`);
  }

  return <details className="rounded-xl border border-primary/25 bg-primary/5">
    <summary className="cursor-pointer p-4 font-semibold">Motion Designer <span className="text-xs font-normal text-muted-foreground">— {value ? design.name : label("personalize seu vídeo", "customize your video")}</span></summary>
    <div className="space-y-3 px-4 pb-4">
      <p className="text-xs text-muted-foreground">{label("O estilo atualiza a prévia e fica salvo com o projeto. Você também pode guardar estilos para usar em outros vídeos.", "The style updates the preview and is saved with the project. You can also save styles for other videos.")}</p>
      <fieldset disabled={busy} className="space-y-3 disabled:opacity-60">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? { ...DEFAULT_MOTION_DESIGN } : null)} />{label("Usar estilo personalizado", "Use custom style")}</label>
        <div className="flex flex-wrap gap-2">{MOTION_PRESETS.map((preset) => <button key={preset.id} type="button" className={button} onClick={() => { onChange({ ...preset.design }); setSelected(""); setActiveStyleCmd(null); }}>{en ? preset.labelEn : preset.label}</button>)}</div>
        <div className="space-y-1.5 pt-1">
          <span className="text-xs font-semibold block">{label("🎨 28 Comandos & Estilos de Motion (20 Styles + 8 Extras Pro):", "🎨 28 Motion Style Commands (20 Styles + 8 Pro Extras):")}</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {MOTION_STYLE_COMMANDS.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => applyCatalogStyle(sc)}
                style={{ backgroundColor: sc.pillBg, color: sc.pillText }}
                className="rounded-lg px-2 py-1.5 text-xs font-extrabold tracking-tight shadow-sm hover:opacity-95 transition-opacity truncate"
                title={`${sc.name} (${sc.command}): ${sc.whatItDoes}`}
              >
                {sc.name}
              </button>
            ))}
          </div>
          {activeStyleCmd && (
            <div className="rounded-lg border border-primary/30 bg-background/80 p-2.5 text-xs space-y-1">
              <div className="font-bold">{activeStyleCmd.name} — {activeStyleCmd.labelPt} <span className="font-mono text-primary">({activeStyleCmd.command})</span></div>
              <p className="text-muted-foreground"><strong>Para que serve:</strong> {activeStyleCmd.whatItDoes}</p>
              <p className="text-muted-foreground"><strong>Como usar:</strong> {activeStyleCmd.howToUse}</p>
            </div>
          )}
        </div>
        {value && <>
          <label className="block space-y-1 text-sm"><span>{label("Nome do estilo", "Style name")}</span><input className={control} maxLength={80} value={design.name} onChange={(e) => patch({ name: e.target.value })} /></label>
          <div className="grid grid-cols-2 gap-3">{([
            ["background", "Fundo", "Background"], ["primary", "Cor principal", "Primary color"], ["accent", "Cor de apoio", "Accent color"], ["text", "Texto", "Text"],
          ] as const).map(([key, pt, english]) => <label key={key} className="space-y-1 text-xs"><span>{label(pt, english)}</span><input aria-label={label(pt, english)} className="h-9 w-full cursor-pointer rounded border border-input" type="color" value={design[key]} onChange={(e) => patch({ [key]: e.target.value })} /></label>)}</div>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs"><span>{label("Tipografia", "Typography")}</span><select className={control} value={design.font} onChange={(e) => patch({ font: e.target.value as MotionDesign["font"] })}><option value="sans">Sans serif</option><option value="serif">Serif</option><option value="mono">Mono</option></select></label>
            <label className="space-y-1 text-xs"><span>{label("Entrada do texto", "Text entrance")}</span><select className={control} value={design.textAnimation} onChange={(e) => patch({ textAnimation: e.target.value as MotionDesign["textAnimation"] })}>{TEXT_ANIMATIONS.map((id) => <option key={id} value={id}>{({ fadeIn: label("Aparecer", "Fade in"), slideUp: label("Subir", "Slide up"), slideLeft: label("Esquerda", "Slide left"), slideRight: label("Direita", "Slide right"), scaleIn: label("Escala suave", "Scale in") })[id]}</option>)}</select></label>
            <label className="space-y-1 text-xs"><span>{label("Movimento de câmera", "Camera movement")}</span><select className={control} value={design.camera} onChange={(e) => patch({ camera: e.target.value as MotionDesign["camera"] })}>{MOVIMENTOS_DE_CAMERA.map((item) => <option key={item.id} value={item.id}>{t(item.nome as Parameters<typeof t>[0])}</option>)}</select></label>
            <label className="space-y-1 text-xs"><span>{label("Transição", "Transition")}</span><select className={control} value={design.transition} onChange={(e) => patch({ transition: e.target.value as MotionDesign["transition"] })}>{["fade", "crossfade", "slide", "zoom"].map((id) => <option key={id} value={id}>{id}</option>)}</select></label>
            <label className="space-y-1 text-xs"><span>{label("Ritmo do texto", "Text pacing")}</span><select className={control} value={design.pace} onChange={(e) => patch({ pace: e.target.value as MotionDesign["pace"] })}><option value="calm">{label("Calmo", "Calm")}</option><option value="balanced">{label("Equilibrado", "Balanced")}</option><option value="dynamic">{label("Dinâmico", "Dynamic")}</option></select></label>
            <label className="space-y-1 text-xs"><span>{label("Tamanho do título", "Title size")} ({Math.round(design.titleScale * 100)}%)</span><input className="w-full" type="range" min={0.75} max={1.25} step={0.05} value={design.titleScale} onChange={(e) => patch({ titleScale: Number(e.target.value) })} /></label>
          </div>
          <label className="block space-y-1 text-xs"><span>{label("Intensidade da câmera", "Camera intensity")} ({design.intensity}%)</span><input className="w-full" type="range" min={0} max={100} value={design.intensity} onChange={(e) => patch({ intensity: Number(e.target.value) })} /></label>
          <label className="block space-y-1 text-sm"><span>{label("Descreva o estilo desejado", "Describe your style")}</span><textarea className={control} rows={3} maxLength={2000} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={label("Ex.: anúncio tecnológico, fundo escuro, azul e roxo, títulos fortes e movimentos suaves.", "E.g. technology ad, dark background, blue and purple, bold titles and smooth motion.")} /></label>
          <label className="block space-y-1 text-xs"><span>{label("IA para criar o estilo", "AI style provider")}</span><select className={control} value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)}><option value="openai">OpenAI</option><option value="openrouter">OpenRouter</option></select></label>
          <p className="text-xs text-muted-foreground">{label("Ajustes manuais não usam IA. Criar por prompt usa a chave e os créditos do provedor escolhido.", "Manual adjustments do not use AI. Prompt generation uses your selected provider's key and credits.")}</p>
          <div className="flex flex-wrap gap-2">
            <button className={button} type="button" disabled={!prompt.trim()} onClick={() => void run(async () => { const original = value; const result = await generateMotionDesign(prompt, design, provider); if (latest.current !== original) throw new Error(label("O projeto mudou durante a geração. Gere o estilo novamente.", "The project changed during generation. Generate the style again.")); onChange(normalizeMotionDesign(result.design)); setSelected(""); setMessage(label("Estilo aplicado à prévia.", "Style applied to preview.")); })}>{label("Criar estilo com IA", "Generate style with AI")}</button>
            <button className={button} type="button" onClick={() => void run(async () => { const { profile } = await saveMotionProfile(design); setProfiles((items) => [profile, ...items.filter((p) => p.id !== profile.id)]); setSelected(profile.id); setMessage(label("Novo estilo salvo na sua conta.", "New style saved to your account.")); })}>{label("Salvar novo estilo", "Save new style")}</button>
          </div>
        </>}
        <div className="flex flex-wrap gap-2"><button className={button} type="button" onClick={() => void run(async () => { const result = await listMotionProfiles(); setProfiles(result.profiles); setMessage(result.profiles.length ? "" : label("Você ainda não tem estilos salvos.", "You have no saved styles yet.")); })}>{label("Carregar meus estilos", "Load my styles")}</button>
          {selected && <button className={button} type="button" onClick={() => void run(async () => { await deleteMotionProfile(selected); setProfiles((items) => items.filter((p) => p.id !== selected)); setSelected(""); setMessage(label("Estilo removido. O vídeo atual mantém sua aparência.", "Style removed. The current video keeps its appearance.")); })}>{label("Excluir estilo selecionado", "Delete selected style")}</button>}
        </div>
        {profiles.length > 0 && <label className="block space-y-1 text-sm"><span>{label("Meus estilos", "My styles")}</span><select className={control} value={selected} onChange={(e) => { const profile = profiles.find((p) => p.id === e.target.value); setSelected(e.target.value); if (profile) onChange(normalizeMotionDesign(profile.design)); }}><option value="">{label("Selecione um estilo", "Select a style")}</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.design.name}</option>)}</select></label>}
      </fieldset>
      {busy && <p role="status" className="text-xs">{label("Processando…", "Processing…")}</p>}
      {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
    </div>
  </details>;
}
