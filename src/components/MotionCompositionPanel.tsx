import { useRef, useState } from "react";
import { useIdioma } from "@/contexts/IdiomaContext";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import { generateMotionComposition, type GeneratedMotion } from "@/services/motionDesignService";
import { validateMotionPreview } from "@/lib/motionCompositionPreview";
import { MAX_MOTION_PROMPT, type MotionAsset, type MotionComposition, type MotionCompositionRequest } from "../../cf-shared/motionComposition";
import { FORMATOS, type AspectRatio } from "../../cf-shared/hyperframes";

export interface MotionPromptDraft {
  prompt: string;
  provider: "openai" | "openrouter";
  model: string;
  assets: MotionAsset[];
  aspectRatio?: AspectRatio;
  durationSeconds?: number;
}
const control = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const button = "rounded-md border border-input px-3 py-2 text-sm hover:bg-accent disabled:opacity-50";
const examples = [
  ["Apresentação de app", "App presentation", "Crie uma apresentação de app: linhas brancas onduladas se encontram e revelam a marca; depois mostre uma interface ilustrativa com cards animados. Termine com a chamada para conhecer o aplicativo."],
  ["Showreel de motion", "Motion showreel", "Crie um showreel de motion: fundo claro, bola laranja seguindo uma trajetória curva, ecos de círculos, formas geométricas que se transformam e tipografia cinética. Use movimentos coordenados e composição minimalista."],
  ["Lançamento de app", "App launch", "Crie um lançamento de app: mockup de celular com perspectiva, luz verde no fundo escuro, cards da interface surgindo em sequência e textos explicando três benefícios. Termine com a marca e um CTA."],
  ["Produto em destaque", "Product spotlight", "Crie um anúncio de produto: fundo amarelo e preto, palavras grandes entrando uma por vez, produto em destaque, transições que conectam as cenas e uma chamada final marcante."],
  ["Minha apresentação", "My introduction", "Crie uma apresentação pessoal: fundo escuro, linha azul que se expande, meu nome aparece com tipografia cinética e cards revelam minhas especialidades. Termine com meu contato."],
] as const;

export default function MotionCompositionPanel({ input, current, draft, onDraftChange, onApply, onUndo, canUndo, disabled, revision }: {
  input: Omit<MotionCompositionRequest, "prompt" | "assets" | "current">;
  current: MotionComposition | null;
  draft: MotionPromptDraft;
  onDraftChange: (draft: MotionPromptDraft) => void;
  onApply: (result: GeneratedMotion) => void;
  onUndo: () => void;
  canUndo: boolean;
  disabled: boolean;
  revision: string;
}) {
  const { idioma } = useIdioma();
  const en = idioma === "en";
  const label = (pt: string, english: string) => en ? english : pt;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [library, setLibrary] = useState(false);
  const latest = useRef(revision);
  latest.current = revision;
  const running = useRef(false);
  const aspectRatio = draft.aspectRatio || input.aspectRatio;
  const durationSeconds = draft.durationSeconds || input.durationSeconds;
  const patch = (value: Partial<MotionPromptDraft>) => onDraftChange({ ...draft, ...value });

  async function generate(refine: boolean) {
    if (running.current || disabled || !draft.prompt.trim()) return;
    running.current = true; setBusy(true); setMessage(label("Criando cenas e animações…", "Creating scenes and animations…"));
    const original = revision;
    try {
      const result = await generateMotionComposition({ ...input, aspectRatio, durationSeconds, prompt: draft.prompt, assets: draft.assets, ...(refine && current ? { current } : {}) }, draft.provider, draft.model);
      if (latest.current !== original) throw new Error(label("O projeto mudou durante a geração. Gere novamente para aplicar ao projeto atual.", "The project changed during generation. Generate again for the current project."));
      setMessage(label("Validando a animação na prévia…", "Validating the animation in preview…"));
      await validateMotionPreview(result.html, result.durationSeconds);
      if (latest.current !== original) throw new Error(label("O projeto mudou durante a validação. Gere novamente.", "The project changed during validation. Generate again."));
      onApply(result);
      setMessage(label("Motion aplicado. Confira a prévia e renderize quando estiver pronto.", "Motion applied. Review the preview and render when ready."));
    } catch (error) { setMessage(error instanceof Error ? error.message : label("Não foi possível criar o motion.", "Could not create the motion.")); }
    finally { running.current = false; setBusy(false); }
  }

  return <section className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4" aria-label={label("Motion completo por prompt", "Full motion from a prompt")}>
    <div><h2 className="font-semibold">{label("Motion Designer — criar por prompt", "Motion Designer — create from a prompt")}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{label("Crie cenas, formas, mockups e animações próprias. Use imagens da biblioteca para mostrar seu app ou produto real.", "Create original scenes, shapes, mockups and animations. Use library images to show your actual app or product.")}</p></div>
    <fieldset disabled={busy || disabled} className="space-y-3 disabled:opacity-60">
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1 text-xs"><span>{label("Formato do motion", "Motion format")}</span><select className={control} value={aspectRatio} onChange={(e) => patch({ aspectRatio: e.target.value as AspectRatio })}>{(Object.keys(FORMATOS) as AspectRatio[]).map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}</select></label>
        <label className="space-y-1 text-xs"><span>{label("Duração do motion (s)", "Motion duration (s)")}</span><input className={control} type="number" min={2} max={60} value={durationSeconds} onChange={(e) => patch({ durationSeconds: Math.min(60, Math.max(2, Number(e.target.value) || 10)) })} /></label>
      </div>
      <div className="flex flex-wrap gap-2">{examples.map(([pt, english, prompt]) => <button type="button" key={pt} className={button} onClick={() => patch({ prompt })}>{label(pt, english)}</button>)}</div>
      <label className="block space-y-1 text-sm"><span>{label(current ? "Descreva a criação ou o ajuste desejado" : "Descreva seu vídeo", current ? "Describe your creation or requested change" : "Describe your video")}</span>
        <textarea className={control} rows={5} maxLength={MAX_MOTION_PROMPT} value={draft.prompt} onChange={(e) => patch({ prompt: e.target.value })} placeholder={label("Anúncio do PostMulti IA. Fundo escuro, linhas formando a marca, celular com cards animados e CTA: conheça o aplicativo.", "PostMulti IA ad. Dark background, lines forming the brand, phone with animated cards and a final call to action.")} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1 text-xs"><span>{label("Provedor de IA", "AI provider")}</span><select className={control} value={draft.provider} onChange={(e) => patch({ provider: e.target.value as MotionPromptDraft["provider"] })}><option value="openai">OpenAI</option><option value="openrouter">OpenRouter</option></select></label>
        <label className="space-y-1 text-xs"><span>{label("Modelo (opcional)", "Model (optional)")}</span><input className={control} value={draft.model} maxLength={100} onChange={(e) => patch({ model: e.target.value })} placeholder={label("Padrão da IA", "Default AI model")} /></label>
      </div>
      <p className="text-xs text-muted-foreground">{label("Usa a chave e os créditos do provedor escolhido. Cada criação ou ajuste faz uma geração de IA. Um modelo informado usa o preço desse modelo; deixe vazio para o padrão econômico.", "Uses your selected provider's key and credits. Each creation or change generates with AI. A specified model uses its own pricing; leave blank for the economical default.")}</p>
      <button type="button" className={button} disabled={draft.assets.length >= 12} onClick={() => setLibrary(true)}>{label("Adicionar referência da biblioteca", "Add a library reference")}</button>
      {draft.assets.map((asset, index) => <div key={`${asset.url}-${index}`} className="flex items-center gap-2 text-xs"><span className="min-w-0 flex-1 truncate">{asset.name} · {asset.kind}</span><button type="button" className={button} aria-label={label(`Remover ${asset.name}`, `Remove ${asset.name}`)} onClick={() => patch({ assets: draft.assets.filter((_, i) => i !== index) })}>×</button></div>)}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={!draft.prompt.trim()} onClick={() => void generate(false)}>{label("Criar motion completo", "Create full motion")}</button>
        {current && <button type="button" className={button} disabled={!draft.prompt.trim()} onClick={() => void generate(true)}>{label("Ajustar motion atual", "Refine current motion")}</button>}
        {canUndo && <button type="button" className={button} onClick={onUndo}>{label("Voltar à composição anterior", "Restore previous composition")}</button>}
      </div>
    </fieldset>
    {message && <p role="status" aria-live="polite" className="text-xs text-muted-foreground">{message}</p>}
    <MediaLibraryPicker open={library && !busy && !disabled} onOpenChange={setLibrary} accept={["image", "video"]} title={label("Referências para o motion", "Motion references")} onPick={(url, kind) => {
      if (kind !== "image" && kind !== "video") return;
      if (draft.assets.length >= 12 || draft.assets.some((asset) => asset.url === url)) return;
      patch({ assets: [...draft.assets, { url, kind, name: label(`Referência ${draft.assets.length + 1}`, `Reference ${draft.assets.length + 1}`) }] });
      setLibrary(false);
    }} />
  </section>;
}
