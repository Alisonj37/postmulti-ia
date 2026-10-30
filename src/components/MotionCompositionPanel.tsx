import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useIdioma } from "@/contexts/IdiomaContext";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import MotionPresetsSidebar from "@/components/MotionPresetsSidebar";
import { generateMotionComposition, type GeneratedMotion } from "@/services/motionDesignService";
import { validateMotionPreview } from "@/lib/motionCompositionPreview";
import { enviarEmPartes, SemArmazenamentoDoApp } from "@/lib/envioEmPartes";
import { uploadMedia } from "@/services/cloudinaryService";
import { rememberMedia } from "@/services/mediaLibraryService";
import {
  MAX_MOTION_PROMPT,
  buildMotionComposition,
  type MotionAsset,
  type MotionComposition,
  type MotionCompositionRequest,
} from "../../cf-shared/motionComposition";
import { normalizeMotionVisual, type MotionVisualOptions } from "../../cf-shared/motionOptions";
import { FORMATOS, type AspectRatio } from "../../cf-shared/hyperframes";
import {
  OPENMONTAGE_PIPELINES,
  evaluateVideoQualityGate,
  type OpenMontagePipelineDef,
  type OpenMontagePipelineId,
} from "../../cf-shared/openMontagePipelines";
import {
  MOTION_STYLE_COMMANDS,
  buildStyledMotionComposition,
  type MotionStyleCommand,
} from "../../cf-shared/motionStyleCatalog";

export interface MotionPromptDraft {
  prompt: string;
  provider: "openai" | "openrouter";
  model: string;
  assets: MotionAsset[];
  aspectRatio?: AspectRatio;
  durationSeconds?: number;
  visual?: MotionVisualOptions;
  pipelineId?: OpenMontagePipelineId;
}

const control =
  "w-full min-w-0 rounded-md border border-slate-700/80 bg-[#070A12] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none";
const button =
  "rounded-md border border-slate-700/80 bg-[#0D1322] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:border-slate-600 disabled:opacity-50 transition-colors";

const DURATION_PRESETS = [5, 10, 15, 20, 30, 45, 60] as const;
const SCENE_COUNT_PRESETS = [1, 2, 3, 4, 5, 6, 8, 10, 12] as const;

const examples = [
  [
    "Minha Foto + Apresentação",
    "My Photo + Intro",
    "Crie uma apresentação pessoal realista e imponente: na Cena 1 mostre minha foto enviada em moldura elegante com brilho sutil à esquerda e meu nome com tipografia cinética à direita; na Cena 2 troque a posição colocando minha foto em destaque circular no topo e 3 cards de vidro revelando minhas especialidades; termine na Cena 3 com chamada de contato.",
  ],
  [
    "Vídeo Pronto + Motion",
    "Ready Video + Motion",
    "Crie uma composição realista combinando meu vídeo pronto enviado com gráficos animados por cima: inicie com o vídeo em destaque e títulos grandes sincronizados; na metade do vídeo desloque o vídeo para um quadro em perspectiva 3D na direita enquanto entram 3 indicadores animados na esquerda; feche com CTA forte.",
  ],
  [
    "Apresentação de app",
    "App presentation",
    "Crie uma apresentação de app: linhas brancas onduladas se encontram e revelam a marca; depois mostre uma interface ilustrativa com cards animados. Termine com a chamada para conhecer o aplicativo.",
  ],
  [
    "Lançamento de app",
    "App launch",
    "Crie um lançamento de app: mockup de celular com perspectiva, luz verde no fundo escuro, cards da interface surgindo em sequência e textos explicando três benefícios. Termine com a marca e um CTA.",
  ],
  [
    "Produto em destaque",
    "Product spotlight",
    "Crie um anúncio de produto realista: apresente a foto/vídeo do produto com sombra profunda e iluminação de estúdio, palavras grandes entrando uma por vez, badges de benefícios flutuando ao redor, transições que trocam o ângulo entre cenas e uma chamada final marcante.",
  ],
  [
    "Showreel de motion",
    "Motion showreel",
    "Crie um showreel de motion: fundo claro, bola laranja seguindo uma trajetória curva, ecos de círculos, formas geométricas que se transformam e tipografia cinética. Use movimentos coordenados e composição minimalista.",
  ],
] as const;

const directorDirectives = [
  [
    "Minha Foto em Destaque + Cards",
    "My Photo Spotlight + Cards",
    "Posicione minha foto real em destaque com moldura arredondada, sombra realista e luz de contorno de um lado, enquanto cards de vidro (glassmorphism) entram em sequência do lado oposto com títulos fortes.",
  ],
  [
    "Vídeo Pronto + Gráficos Sobrepostos",
    "Ready Video + Graphic Overlays",
    "Use o vídeo enviado rodando em destaque sincronizado e desenhe elementos de motion graphics (badges animados, linhas conectoras e títulos cinéticos) sobrepostos nas zonas seguras sem cobrir o centro.",
  ],
  [
    "Trocar Posições (Inverter Lados)",
    "Swap Positions (Flip Sides)",
    "Troque as posições dos elementos principais entre as cenas: o que estava na esquerda passa para a direita (ou topo para base) com transição suave e reequilíbrio visual da tipografia.",
  ],
  [
    "Split Screen (50/50 Dinâmico)",
    "Dynamic Split Screen",
    "Divida a composição em Split Screen profissional: metade da tela com a foto/vídeo real em enquadramento cover e a outra metade com tipografia cinética, numeração e barras de destaque.",
  ],
  [
    "Mockup 3D em Perspectiva",
    "3D Perspective Mockup",
    "Coloque a foto ou vídeo enviado dentro de um mockup realista em perspectiva 3D (animando rotationY e rotationX suavemente) cercado por selos flutuantes.",
  ],
  [
    "Alternar Mídias por Cena",
    "Alternate Media per Scene",
    "Distribua as fotos e vídeos enviados na ordem exata da lista, um para cada cena, alternando a posição (esquerda, centro, direita) a cada mudança de cena.",
  ],
] as const;

const assetRolePresets = [
  "Referência",
  "Cena 1 - Minha Foto Principal",
  "Cena 1 - Vídeo Principal",
  "Cena 2 - Destaque Direita",
  "Cena 2 - Destaque Esquerda",
  "Cena 3 - Fechamento / CTA",
  "Mockup 3D Central",
  "Vídeo de Fundo (Tela Cheia)",
  "Split Screen Esquerda",
  "Split Screen Direita",
] as const;

export default function MotionCompositionPanel({
  input,
  current,
  draft,
  onDraftChange,
  onApply,
  onUndo,
  canUndo,
  disabled,
  revision,
  audioControls,
  onRenderVideo,
  renderingVideo,
}: {
  input: Omit<MotionCompositionRequest, "prompt" | "assets" | "current">;
  current: MotionComposition | null;
  draft: MotionPromptDraft;
  onDraftChange: (draft: MotionPromptDraft) => void;
  onApply: (result: GeneratedMotion) => void;
  onUndo: () => void;
  canUndo: boolean;
  disabled: boolean;
  revision: string;
  audioControls?: ReactNode;
  onRenderVideo?: () => void;
  renderingVideo?: boolean;
}) {
  const { idioma } = useIdioma();
  const en = idioma === "en";
  const label = (pt: string, english: string) => (en ? english : pt);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [customAssetUrl, setCustomAssetUrl] = useState("");
  const [customAssetKind, setCustomAssetKind] = useState<"image" | "video">("image");
  const [message, setMessage] = useState("");
  const [library, setLibrary] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const latest = useRef(revision);
  latest.current = revision;
  const running = useRef(false);
  const aspectRatio = draft.aspectRatio || input.aspectRatio;
  const durationSeconds = draft.durationSeconds || input.durationSeconds;
  const visual = normalizeMotionVisual(draft.visual);
  const [durationText, setDurationText] = useState(() => String(durationSeconds));
  const [sceneCountText, setSceneCountText] = useState(() => String(visual.sceneCount));

  useEffect(() => {
    setDurationText(String(durationSeconds));
  }, [durationSeconds]);

  useEffect(() => {
    setSceneCountText(String(visual.sceneCount));
  }, [visual.sceneCount]);

  const patchVisual = (value: Partial<MotionVisualOptions>) => patch({ visual: { ...visual, ...value } });
  const patch = (value: Partial<MotionPromptDraft>) => onDraftChange({ ...draft, ...value });

  function selectDuration(nextDuration: number) {
    const clamped = Math.min(60, Math.max(2, Math.round(nextDuration)));
    setDurationText(String(clamped));
    patch({ durationSeconds: clamped });
  }

  function selectSceneCount(nextScenes: number) {
    const clamped = Math.min(12, Math.max(1, Math.round(nextScenes)));
    setSceneCountText(String(clamped));
    patchVisual({ sceneCount: clamped });
  }

  function appendDirective(directive: string) {
    const trimmed = draft.prompt.trim();
    const nextPrompt = trimmed ? `${trimmed}\n- ${directive}` : directive;
    patch({ prompt: nextPrompt.slice(0, MAX_MOTION_PROMPT) });
  }

  function moveAsset(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= draft.assets.length) return;
    const next = [...draft.assets];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    patch({ assets: next });
  }

  function updateAssetName(index: number, name: string) {
    const next = draft.assets.map((item, i) => (i === index ? { ...item, name: name.slice(0, 100) } : item));
    patch({ assets: next });
  }

  function addCustomUrlAsset() {
    const clean = customAssetUrl.trim();
    if (!clean.startsWith("https://")) {
      setMessage(label("Informe uma URL começando com https:// para a foto ou vídeo.", "Enter an https:// URL for the photo or video."));
      return;
    }
    if (draft.assets.length >= 12 || draft.assets.some((a) => a.url === clean)) return;
    const inferredKind: "image" | "video" = /\.(mp4|webm|mov)(?:$|[?#])/i.test(clean) ? "video" : customAssetKind;
    patch({
      assets: [
        ...draft.assets,
        {
          url: clean,
          kind: inferredKind,
          name: label(`Referência ${draft.assets.length + 1}`, `Reference ${draft.assets.length + 1}`),
        },
      ],
    });
    setCustomAssetUrl("");
    setMessage(label("Mídia adicionada à lista do motion.", "Media added to motion list."));
  }

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length || draft.assets.length >= 12) return;
    setUploading(true);
    setMessage(label("Enviando sua foto/vídeo…", "Uploading your photo/video…"));
    try {
      const nextAssets = [...draft.assets];
      for (const file of files.slice(0, 12 - nextAssets.length)) {
        const isVideo = file.type.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(file.name);
        const kind: "image" | "video" = isVideo ? "video" : "image";
        let uploadedUrl = "";
        try {
          uploadedUrl = await enviarEmPartes(file);
        } catch (err) {
          if (err instanceof SemArmazenamentoDoApp) {
            const cloud = await uploadMedia(file);
            uploadedUrl = cloud.originalUrl;
          } else {
            throw err;
          }
        }
        if (uploadedUrl && !nextAssets.some((a) => a.url === uploadedUrl)) {
          const cleanFileName = file.name.replace(/\.[^.]+$/, "").slice(0, 60);
          nextAssets.push({
            url: uploadedUrl,
            kind,
            name: cleanFileName || label(`Referência ${nextAssets.length + 1}`, `Reference ${nextAssets.length + 1}`),
          });
          rememberMedia([{ url: uploadedUrl, kind, title: cleanFileName || file.name, source: "upload" }]);
        }
      }
      patch({ assets: nextAssets });
      setMessage(
        label(
          "Foto/vídeo enviado e pronto! Defina a posição abaixo ou clique em Criar motion completo.",
          "Photo/video uploaded and ready! Set its position below or click Create full motion.",
        ),
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : label("Não foi possível enviar o arquivo.", "Could not upload the file."),
      );
    } finally {
      setUploading(false);
    }
  }

  async function generate(refine: boolean) {
    if (running.current || disabled || !draft.prompt.trim()) return;
    const parsedDur = Math.round(Number(durationText));
    const effectiveDuration =
      durationText.trim() !== "" && Number.isFinite(parsedDur)
        ? Math.min(60, Math.max(2, parsedDur))
        : durationSeconds;
    const parsedScenes = Math.round(Number(sceneCountText));
    const effectiveSceneCount =
      sceneCountText.trim() !== "" && Number.isFinite(parsedScenes)
        ? Math.min(12, Math.max(1, parsedScenes))
        : visual.sceneCount;
    const effectiveVisual: MotionVisualOptions = {
      ...visual,
      sceneCount: effectiveSceneCount,
    };
    setDurationText(String(effectiveDuration));
    setSceneCountText(String(effectiveSceneCount));

    running.current = true;
    setBusy(true);
    setMessage(label("Criando cenas e animações…", "Creating scenes and animations…"));
    const original = revision;
    try {
      const result = await generateMotionComposition(
        {
          ...input,
          aspectRatio,
          durationSeconds: effectiveDuration,
          visual: effectiveVisual,
          prompt: draft.prompt,
          assets: draft.assets,
          ...(refine && current ? { current } : {}),
        },
        draft.provider,
        draft.model,
      );
      if (latest.current !== original)
        throw new Error(
          label(
            "O projeto mudou durante a geração. Gere novamente para aplicar ao projeto atual.",
            "The project changed during generation. Generate again for the current project.",
          ),
        );
      setMessage(label("Validando a animação na prévia…", "Validating the animation in preview…"));
      await validateMotionPreview(result.html, result.durationSeconds);
      if (latest.current !== original)
        throw new Error(
          label(
            "O projeto mudou durante a validação. Gere novamente.",
            "The project changed during validation. Generate again.",
          ),
        );
      onApply(result);
      setMessage(
        label(
          "Motion aplicado. Confira a prévia e renderize quando estiver pronto.",
          "Motion applied. Review the preview and render when ready.",
        ),
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : label("Não foi possível criar o motion.", "Could not create the motion."),
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const [pipelineTopic, setPipelineTopic] = useState("");
  const [selectedStyleCmd, setSelectedStyleCmd] = useState<MotionStyleCommand>(MOTION_STYLE_COMMANDS[0]);
  const [styleCategoryFilter, setStyleCategoryFilter] = useState<"all" | "20-styles" | "pro-extra">("all");
  const activePipeline: OpenMontagePipelineDef | null =
    OPENMONTAGE_PIPELINES.find((p) => p.id === draft.pipelineId) || null;

  const filteredStyleCommands = MOTION_STYLE_COMMANDS.filter((item) =>
    styleCategoryFilter === "all" ? true : item.category === styleCategoryFilter,
  );

  function applyStyleCommandToPrompt(styleCmd: MotionStyleCommand) {
    setSelectedStyleCmd(styleCmd);
    const nextVisual: MotionVisualOptions = {
      ...visual,
      background: styleCmd.palette.background,
      text: styleCmd.palette.text,
      primary: styleCmd.palette.primary,
      accent: styleCmd.palette.accent,
      textReveal: styleCmd.textReveal,
      treatment: styleCmd.treatment,
    };
    const cleanedExisting = draft.prompt
      .replace(/\[ESTILO MOTION:[^\]]*\]\s*/gi, "")
      .trim();
    const baseText =
      cleanedExisting ||
      pipelineTopic.trim() ||
      `${styleCmd.name} — ${styleCmd.labelPt}: destaque sua marca com movimento profissional`;
    const nextPrompt = `${styleCmd.command} [ESTILO MOTION: ${styleCmd.name} (${styleCmd.labelPt})]\n${baseText}\n- ${styleCmd.promptDirective}`;

    onDraftChange({
      ...draft,
      visual: nextVisual,
      prompt: nextPrompt.slice(0, MAX_MOTION_PROMPT),
    });
    setMessage(
      label(
        `Estilo "${styleCmd.name}" (${styleCmd.command}) aplicado com paleta e diretrizes! Clique em "Criar motion completo" ou "Gerar Cena Instantânea".`,
        `Style "${styleCmd.name}" (${styleCmd.command}) applied with palette and directives!`,
      ),
    );
  }

  function applyInstantStylePreview(styleCmd: MotionStyleCommand) {
    setSelectedStyleCmd(styleCmd);
    const nextVisual: MotionVisualOptions = {
      ...visual,
      background: styleCmd.palette.background,
      text: styleCmd.palette.text,
      primary: styleCmd.palette.primary,
      accent: styleCmd.palette.accent,
      textReveal: styleCmd.textReveal,
      treatment: styleCmd.treatment,
    };
    const effectivePrompt =
      draft.prompt.trim() ||
      pipelineTopic.trim() ||
      `${styleCmd.command} ${styleCmd.name} — ${styleCmd.labelPt}`;

    const req: MotionCompositionRequest = {
      ...input,
      aspectRatio,
      durationSeconds,
      visual: nextVisual,
      prompt: effectivePrompt,
      assets: draft.assets,
    };
    const comp = buildStyledMotionComposition(styleCmd, req);
    const html = buildMotionComposition(comp, req);

    onDraftChange({
      ...draft,
      visual: nextVisual,
      prompt: effectivePrompt.includes(styleCmd.command)
        ? effectivePrompt
        : `${styleCmd.command} ${effectivePrompt}`.slice(0, MAX_MOTION_PROMPT),
    });
    onApply({
      composition: comp,
      html,
      aspectRatio,
      durationSeconds,
    });
    setMessage(
      label(
        `Prévia instantânea do estilo "${styleCmd.name}" (${styleCmd.command}) gerada! Confira no player ao lado.`,
        `Instant preview for "${styleCmd.name}" (${styleCmd.command}) generated!`,
      ),
    );
  }

  const qualityReport = evaluateVideoQualityGate({
    aspectRatio,
    durationSeconds,
    sceneCount: visual.sceneCount,
    hasNarration: Boolean(input.narrationUrl),
    hasMusic: Boolean(input.musicUrl),
    captionCount: input.narrationUrl ? Math.max(1, visual.sceneCount) : 0,
    targetPlatform: activePipeline?.platform,
  });

  function applyOpenMontagePipeline(pipe: OpenMontagePipelineDef) {
    setDurationText(String(pipe.durationSeconds));
    setSceneCountText(String(pipe.sceneCount));
    const generatedPrompt = pipe.buildMotionPrompt(pipelineTopic);
    onDraftChange({
      ...draft,
      pipelineId: pipe.id,
      aspectRatio: pipe.aspectRatio,
      durationSeconds: pipe.durationSeconds,
      visual: { ...pipe.visual },
      prompt: generatedPrompt.slice(0, MAX_MOTION_PROMPT),
    });
    setMessage(
      label(
        `Pipeline "${pipe.name}" aplicado (${pipe.aspectRatio} · ${pipe.durationSeconds}s · ${pipe.sceneCount} cenas). Clique em "Criar motion completo"!`,
        `Pipeline "${pipe.name}" applied (${pipe.aspectRatio} · ${pipe.durationSeconds}s · ${pipe.sceneCount} scenes). Click "Create full motion"!`,
      ),
    );
  }

  return (
    <section
      className="min-w-0 overflow-hidden space-y-3.5 rounded-xl border border-cyan-500/30 bg-gradient-to-b from-cyan-950/20 via-[#0B101D] to-[#080C16] p-3.5 sm:p-4 shadow-lg"
      aria-label={label("Motion completo por prompt", "Full motion from a prompt")}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-cyan-400" />
            <h2 className="font-bold text-sm text-slate-100">
              {label("Motion Designer Graphic — criar por prompt", "Motion Designer Graphic — create from a prompt")}
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {label(
              "Monte vídeos realistas com sua própria foto, vídeos prontos, troca de posições, mockups 3D, voz neural e legendas sincronizadas.",
              "Build realistic videos with your own photo, ready-made videos, position swapping, 3D mockups, neural voice and synced captions.",
            )}
          </p>
        </div>
        {current && (
          <span className="shrink-0 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
            {label("Motion ativo", "Active motion")}
          </span>
        )}
      </div>

      <fieldset disabled={busy || uploading || disabled} className="min-w-0 space-y-3.5 disabled:opacity-60">
        {/* Seção 0: Pipelines de Produção Agêntica (Estilo OpenMontage) */}
        <div className="rounded-xl border border-cyan-500/30 bg-[#070B14]/90 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-cyan-300 block">
                {label(
                  "🎬 Pipelines de Produção Agêntica (Playbooks Multi-Cenas)",
                  "🎬 Agentic Production Pipelines (Multi-Scene Playbooks)",
                )}
              </span>
              <span className="text-[11px] text-slate-400">
                {label(
                  "Escolha a rede social e o objetivo: configura proporção, duração, cores, número de cenas e roteiro estruturado em 1 clique.",
                  "Pick platform & goal: sets aspect ratio, duration, colors, scene count and structured script in 1 click.",
                )}
              </span>
            </div>
            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-mono font-semibold text-emerald-300">
              Quality Gate: {qualityReport.score}%
            </span>
          </div>

          <input
            type="text"
            value={pipelineTopic}
            onChange={(e) => setPipelineTopic(e.target.value)}
            placeholder={label(
              "Opcional: digite o tema antes de clicar no Pipeline (ex.: Automação de Vendas B2B)...",
              "Optional: enter topic before clicking a Pipeline (e.g. B2B Sales Automation)...",
            )}
            className={control}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
            {OPENMONTAGE_PIPELINES.map((pipe) => {
              const isSelected = draft.pipelineId === pipe.id;
              return (
                <button
                  key={pipe.id}
                  type="button"
                  onClick={() => applyOpenMontagePipeline(pipe)}
                  className={`rounded-lg border p-2 text-left transition-all flex flex-col justify-between gap-1 ${
                    isSelected
                      ? "border-cyan-400 bg-cyan-500/20 text-cyan-100 shadow-sm"
                      : "border-slate-800 bg-[#0C1220] text-slate-300 hover:border-cyan-500/40 hover:text-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-bold truncate">{pipe.shortName}</span>
                    <span className="rounded bg-slate-900/90 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300 shrink-0">
                      {pipe.badge}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 line-clamp-2 leading-snug">{pipe.description}</p>
                </button>
              );
            })}
          </div>

          {activePipeline && (
            <div className="rounded-lg border border-slate-800 bg-[#0A0F1C] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-cyan-300">
                  Etapas do Pipeline: {activePipeline.name}
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {activePipeline.aspectRatio} · {activePipeline.durationSeconds}s
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {activePipeline.stages.map((st) => (
                  <div
                    key={st.stage}
                    className="rounded border border-slate-800/80 bg-[#070A12] px-2 py-1 text-[10px] text-slate-300"
                  >
                    <span className="font-bold text-cyan-400">
                      Cena {st.stage} ({st.timeRangeLabel}):
                    </span>{" "}
                    <span className="font-medium text-slate-200">{st.name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Quality Gate Checklist */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {qualityReport.checks.map((chk) => (
              <span
                key={chk.id}
                title={chk.detail}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                  chk.passed
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                }`}
              >
                <span>{chk.passed ? "✓" : "•"}</span>
                <span>{chk.label}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Seção 0.5: Catálogo de 28 Comandos & Estilos de Motion (20 Styles + 8 Extras Pro) */}
        <div className="rounded-xl border border-indigo-500/35 bg-[#070B16]/95 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-indigo-300 block">
                {label(
                  "🎨 28 Comandos & Estilos de Motion Design (20 Styles + 8 Extras Pro)",
                  "🎨 28 Motion Design Style Commands (20 Styles + 8 Pro Extras)",
                )}
              </span>
              <span className="text-[11px] text-slate-400">
                {label(
                  "Clique em qualquer estilo (ou digite o comando /estilo no prompt) para ver para que serve, como usar e aplicar na hora.",
                  "Click any style (or type /style in the prompt) to see what it does, how to use it, and apply immediately.",
                )}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {(
                [
                  ["all", "Todos (28)"],
                  ["20-styles", "20 Styles da Imagem"],
                  ["pro-extra", "+8 Extras Pro"],
                ] as const
              ).map(([catKey, catLabel]) => (
                <button
                  key={catKey}
                  type="button"
                  onClick={() => setStyleCategoryFilter(catKey)}
                  className={`rounded-md px-2 py-1 text-[10px] font-bold transition-colors ${
                    styleCategoryFilter === catKey
                      ? "bg-indigo-500 text-white"
                      : "border border-slate-800 bg-[#0D1322] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {catLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Grade de Pílulas idêntica à referência visual dos 20 estilos + 8 extras */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {filteredStyleCommands.map((styleCmd) => {
              const isSelected = selectedStyleCmd.id === styleCmd.id;
              return (
                <button
                  key={styleCmd.id}
                  type="button"
                  onClick={() => applyStyleCommandToPrompt(styleCmd)}
                  style={{
                    backgroundColor: styleCmd.pillBg,
                    color: styleCmd.pillText,
                  }}
                  className={`rounded-xl px-2.5 py-2 text-center font-extrabold text-xs tracking-tight shadow-sm transition-transform hover:scale-[1.02] flex flex-col items-center justify-center gap-0.5 ${
                    isSelected ? "ring-2 ring-cyan-400 ring-offset-2 ring-offset-[#070B16]" : ""
                  }`}
                >
                  <span className="truncate w-full">{styleCmd.name}</span>
                  <span className="text-[9px] font-mono opacity-85 truncate w-full">
                    {styleCmd.command}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Guia Interativo do Estilo Selecionado: Para que serve + Como usar + Ações Rápidas */}
          {selectedStyleCmd && (
            <div className="rounded-lg border border-indigo-500/30 bg-[#0B1120] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    style={{
                      backgroundColor: selectedStyleCmd.pillBg,
                      color: selectedStyleCmd.pillText,
                    }}
                    className="rounded-md px-2 py-0.5 text-[11px] font-extrabold"
                  >
                    #{selectedStyleCmd.number} {selectedStyleCmd.name}
                  </span>
                  <span className="text-xs font-bold text-slate-100">
                    {selectedStyleCmd.labelPt}
                  </span>
                </div>
                <span className="rounded bg-indigo-500/20 border border-indigo-500/40 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-300">
                  Comando: {selectedStyleCmd.command}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="rounded border border-slate-800 bg-[#070A12] p-2">
                  <span className="font-bold text-cyan-300 block mb-0.5">
                    🎯 Para que serve:
                  </span>
                  <p className="text-slate-300 leading-relaxed">{selectedStyleCmd.whatItDoes}</p>
                </div>
                <div className="rounded border border-slate-800 bg-[#070A12] p-2">
                  <span className="font-bold text-emerald-300 block mb-0.5">
                    🚀 Como usar:
                  </span>
                  <p className="text-slate-300 leading-relaxed">{selectedStyleCmd.howToUse}</p>
                  <p className="mt-1 text-[10px] text-indigo-300 font-semibold">
                    Ideal para: {selectedStyleCmd.bestFor}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => applyStyleCommandToPrompt(selectedStyleCmd)}
                  className="rounded-lg border border-indigo-500/50 bg-indigo-500/20 hover:bg-indigo-500/30 px-3 py-1.5 text-xs font-bold text-indigo-200 transition-colors"
                >
                  ⚡ Aplicar {selectedStyleCmd.command} + Cores no Prompt
                </button>
                <button
                  type="button"
                  onClick={() => applyInstantStylePreview(selectedStyleCmd)}
                  className="rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-500 hover:from-indigo-400 hover:to-cyan-400 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-sm transition-all"
                >
                  🎬 Gerar Cena Instantânea em {selectedStyleCmd.name}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1 text-xs text-slate-300">
            <span>{label("Formato do motion", "Motion format")}</span>
            <select
              className={control}
              value={aspectRatio}
              onChange={(e) => patch({ aspectRatio: e.target.value as AspectRatio })}
            >
              {(Object.keys(FORMATOS) as AspectRatio[]).map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ratio}
                </option>
              ))}
            </select>
          </label>
          <div className="space-y-1.5 text-xs text-slate-300">
            <label htmlFor="motion-duration-input" className="flex items-center justify-between">
              <span>{label("Duração do motion (s)", "Motion duration (s)")}</span>
              <span className="font-mono text-[11px] text-cyan-400">{durationSeconds}s</span>
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={label("Diminuir duração", "Decrease duration")}
                disabled={durationSeconds <= 2}
                onClick={() => selectDuration(durationSeconds - 1)}
                className="h-8 w-8 shrink-0 rounded-md border border-slate-700/80 bg-[#0D1322] text-sm font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
              >
                −
              </button>
              <input
                id="motion-duration-input"
                aria-label={label("Duração do motion (s)", "Motion duration (s)")}
                className={`${control} text-center font-mono`}
                type="number"
                inputMode="numeric"
                min={2}
                max={60}
                placeholder="2–60"
                value={durationText}
                onChange={(e) => {
                  const raw = e.target.value;
                  setDurationText(raw);
                  if (raw.trim() === "") return;
                  const parsed = Math.round(Number(raw));
                  if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 60) {
                    patch({ durationSeconds: parsed });
                  }
                }}
                onBlur={() => {
                  const parsed = Math.round(Number(durationText));
                  const clamped =
                    durationText.trim() !== "" && Number.isFinite(parsed)
                      ? Math.min(60, Math.max(2, parsed))
                      : durationSeconds;
                  setDurationText(String(clamped));
                  if (clamped !== durationSeconds) {
                    patch({ durationSeconds: clamped });
                  }
                }}
              />
              <button
                type="button"
                aria-label={label("Aumentar duração", "Increase duration")}
                disabled={durationSeconds >= 60}
                onClick={() => selectDuration(durationSeconds + 1)}
                className="h-8 w-8 shrink-0 rounded-md border border-slate-700/80 bg-[#0D1322] text-sm font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
              >
                +
              </button>
            </div>
            <div className="flex flex-wrap gap-1 pt-0.5">
              {DURATION_PRESETS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => selectDuration(sec)}
                  className={`rounded px-2 py-0.5 text-[10px] font-mono font-semibold transition-colors ${
                    durationSeconds === sec
                      ? "border border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
                      : "border border-slate-800 bg-[#0D1322] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Seção 1: Fotos Pessoais & Vídeos Prontos com Controle de Posição */}
        <div className="rounded-xl border border-slate-800/90 bg-[#070A12]/90 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-slate-200">
                {label("1. Suas Fotos e Vídeos Prontos", "1. Your Photos & Ready Videos")}
              </p>
              <p className="text-[11px] text-slate-400">
                {label(
                  "Envie foto sua ou vídeo pronto e defina a ordem/posição de cada um na cena.",
                  "Upload your photo or ready video and set the scene order/position for each.",
                )}
              </p>
            </div>
            <span className="text-[11px] font-mono text-cyan-400 shrink-0">{draft.assets.length}/12</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            multiple
            className="hidden"
            onChange={(e) => void handleFileUpload(e)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-3 py-2 text-xs font-semibold text-cyan-200 transition-colors disabled:opacity-40"
              disabled={draft.assets.length >= 12}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading
                ? label("Enviando arquivo…", "Uploading file…")
                : label("Enviar minha foto ou vídeo", "Upload my photo or video")}
            </button>
            <button
              type="button"
              className={button}
              disabled={draft.assets.length >= 12}
              onClick={() => setLibrary(true)}
            >
              {label("Adicionar foto ou vídeo da biblioteca", "Add a library photo or video")}
            </button>
          </div>

          <div className="flex gap-1.5">
            <select
              aria-label={label("Tipo da URL", "URL media kind")}
              className="rounded-md border border-slate-700/80 bg-[#0D1322] px-2 py-1.5 text-xs text-slate-200"
              value={customAssetKind}
              onChange={(e) => setCustomAssetKind(e.target.value as "image" | "video")}
            >
              <option value="image">{label("Foto", "Photo")}</option>
              <option value="video">{label("Vídeo", "Video")}</option>
            </select>
            <input
              type="url"
              value={customAssetUrl}
              onChange={(e) => setCustomAssetUrl(e.target.value)}
              placeholder={label("Ou cole URL https:// de foto ou vídeo pronto…", "Or paste https:// photo/video URL…")}
              className={control}
            />
            <button
              type="button"
              className={button}
              disabled={!customAssetUrl.trim() || draft.assets.length >= 12}
              onClick={addCustomUrlAsset}
            >
              {label("Incluir", "Add")}
            </button>
          </div>

          {draft.assets.length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-medium text-cyan-300">
                {label(
                  "Ordem e Posição na Composição (use ↑ ↓ para trocar posições):",
                  "Order & Position in Composition (use ↑ ↓ to swap positions):",
                )}
              </p>
              {draft.assets.map((asset, index) => (
                <div
                  key={`${asset.url}-${index}`}
                  className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0B111E] p-2 text-xs"
                >
                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded border border-slate-700 bg-black flex items-center justify-center">
                    {asset.kind === "video" ? (
                      <video src={asset.url} className="h-full w-full object-cover" muted preload="metadata" />
                    ) : (
                      <img src={asset.url} alt="" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-mono font-bold text-cyan-300">
                        #{index + 1}
                      </span>
                      <span className="truncate font-medium text-slate-200">
                        {asset.name} · {asset.kind}
                      </span>
                    </div>
                    <div className="flex gap-1.5">
                      <select
                        aria-label={label(`Posição de ${asset.name}`, `Position for ${asset.name}`)}
                        className="rounded border border-slate-700 bg-[#070A12] px-1.5 py-1 text-[11px] text-slate-300"
                        value=""
                        onChange={(e) => {
                          if (e.target.value) updateAssetName(index, e.target.value);
                        }}
                      >
                        <option value="">{label("Definir posição/cena…", "Set scene/position…")}</option>
                        {assetRolePresets.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        aria-label={label(`Nome ou posição ${index + 1}`, `Name or position ${index + 1}`)}
                        value={asset.name}
                        onChange={(e) => updateAssetName(index, e.target.value)}
                        className="min-w-0 flex-1 rounded border border-slate-700/80 bg-[#070A12] px-2 py-1 text-[11px] text-slate-200"
                        placeholder={label("Ex.: Cena 1 - Minha Foto na Esquerda", "E.g. Scene 1 - My Photo on Left")}
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        className="rounded border border-slate-700 bg-[#0D1322] px-1.5 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                        disabled={index === 0}
                        title={label("Subir posição", "Move up")}
                        onClick={() => moveAsset(index, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="rounded border border-slate-700 bg-[#0D1322] px-1.5 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                        disabled={index === draft.assets.length - 1}
                        title={label("Descer posição", "Move down")}
                        onClick={() => moveAsset(index, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="rounded border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-xs font-bold text-red-300 hover:bg-red-500/20"
                        aria-label={label(`Remover ${asset.name}`, `Remove ${asset.name}`)}
                        onClick={() => patch({ assets: draft.assets.filter((_, i) => i !== index) })}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Seção 2: Cores, Cenas e Estilo Visual Realista */}
        <details className="rounded-xl border border-slate-800/90 bg-[#070A12]/80 p-3">
          <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center justify-between">
            <span>{label("2. Cores, cenas e movimento", "2. Colors, scenes and motion")}</span>
            <span className="font-mono text-[10px] text-cyan-400">
              {visual.sceneCount} {visual.sceneCount === 1 ? label("cena", "scene") : label("cenas", "scenes")}
            </span>
          </summary>
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(
                [
                  ["background", "Fundo", "Background"],
                  ["text", "Texto", "Text"],
                  ["primary", "Cor principal", "Primary color"],
                  ["accent", "Cor de apoio", "Accent color"],
                ] as const
              ).map(([key, pt, english]) => (
                <label key={key} className="space-y-1 text-xs text-slate-300">
                  <span>{label(pt, english)}</span>
                  <input
                    aria-label={label(pt, english)}
                    className="h-8 w-full cursor-pointer rounded border border-slate-700 bg-transparent"
                    type="color"
                    value={visual[key]}
                    onChange={(e) => patchVisual({ [key]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={button}
                onClick={() =>
                  patchVisual({ background: "#070b14", text: "#f8fafc", primary: "#06b6d4", accent: "#f59e0b" })
                }
              >
                {label("Cinema Escuro", "Dark Cinema")}
              </button>
              <button
                type="button"
                className={button}
                onClick={() =>
                  patchVisual({ background: "#f8fafc", text: "#0f172a", primary: "#2563eb", accent: "#f97316" })
                }
              >
                {label("Fundo claro", "Light background")}
              </button>
              <button
                type="button"
                className={button}
                onClick={() =>
                  patchVisual({ background: "#fef3c7", text: "#422006", primary: "#c2410c", accent: "#0f766e" })
                }
              >
                {label("Fundo colorido", "Colorful background")}
              </button>
              <button
                type="button"
                className={button}
                onClick={() =>
                  patchVisual({ background: "#0c0a09", text: "#fafaf9", primary: "#eab308", accent: "#a855f7" })
                }
              >
                {label("Luxo Dourado", "Gold Luxury")}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5 text-xs text-slate-300">
                <label htmlFor="motion-scene-count-input" className="flex items-center justify-between">
                  <span>{label("Quantidade de cenas", "Number of scenes")}</span>
                  <span className="font-mono text-[11px] text-cyan-400">
                    {visual.sceneCount} {visual.sceneCount === 1 ? label("cena", "scene") : label("cenas", "scenes")}
                  </span>
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={label("Diminuir quantidade de cenas", "Decrease number of scenes")}
                    disabled={visual.sceneCount <= 1}
                    onClick={() => selectSceneCount(visual.sceneCount - 1)}
                    className="h-8 w-8 shrink-0 rounded-md border border-slate-700/80 bg-[#0D1322] text-sm font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                  >
                    −
                  </button>
                  <input
                    id="motion-scene-count-input"
                    aria-label={label("Quantidade de cenas", "Number of scenes")}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={12}
                    placeholder="1–12"
                    className={`${control} text-center font-mono`}
                    value={sceneCountText}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setSceneCountText(raw);
                      if (raw.trim() === "") return;
                      const parsed = Math.round(Number(raw));
                      if (Number.isFinite(parsed) && parsed >= 1) {
                        patchVisual({ sceneCount: Math.max(1, Math.min(12, parsed)) });
                      }
                    }}
                    onBlur={() => {
                      const parsed = Math.round(Number(sceneCountText));
                      const clamped =
                        sceneCountText.trim() !== "" && Number.isFinite(parsed)
                          ? Math.max(1, Math.min(12, parsed))
                          : visual.sceneCount;
                      setSceneCountText(String(clamped));
                      if (clamped !== visual.sceneCount) {
                        patchVisual({ sceneCount: clamped });
                      }
                    }}
                  />
                  <button
                    type="button"
                    aria-label={label("Aumentar quantidade de cenas", "Increase number of scenes")}
                    disabled={visual.sceneCount >= 12}
                    onClick={() => selectSceneCount(visual.sceneCount + 1)}
                    className="h-8 w-8 shrink-0 rounded-md border border-slate-700/80 bg-[#0D1322] text-sm font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                  >
                    +
                  </button>
                </div>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {SCENE_COUNT_PRESETS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => selectSceneCount(count)}
                      className={`rounded px-2 py-0.5 text-[10px] font-mono font-semibold transition-colors ${
                        visual.sceneCount === count
                          ? "border border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
                          : "border border-slate-800 bg-[#0D1322] text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>
              <label className="space-y-1 text-xs text-slate-300">
                <span>{label("Animar texto", "Animate text")}</span>
                <select
                  className={control}
                  value={visual.textReveal}
                  onChange={(e) => patchVisual({ textReveal: e.target.value as MotionVisualOptions["textReveal"] })}
                >
                  <option value="words">{label("Por palavra", "By word")}</option>
                  <option value="letters">{label("Por letra", "By letter")}</option>
                  <option value="block">{label("Título inteiro", "Whole title")}</option>
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs text-slate-300">
              <span>{label("Estilo visual", "Visual treatment")}</span>
              <select
                className={control}
                value={visual.treatment}
                onChange={(e) => patchVisual({ treatment: e.target.value as MotionVisualOptions["treatment"] })}
              >
                <option value="realistic">
                  {label("Realista — fotos, vídeos e mockups", "Realistic — photos, videos and mockups")}
                </option>
                <option value="graphic">
                  {label("Gráfico — formas e tipografia", "Graphic — shapes and typography")}
                </option>
              </select>
            </label>
          </div>
        </details>

        {/* Seção 3: Diretor de Posição & Layout + Modelos Prontos */}
        <details className="rounded-xl border border-slate-800/90 bg-[#070A12]/80 p-3">
          <summary className="cursor-pointer text-xs font-bold text-slate-200">
            {label("3. Modelos Prontos & Diretor de Posições", "3. Ready Templates & Position Director")}
          </summary>
          <div className="mt-3 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {examples.map(([pt, english, prompt]) => (
                <button
                  type="button"
                  key={pt}
                  className={`${button} text-left whitespace-normal break-words`}
                  onClick={() => patch({ prompt })}
                >
                  {label(pt, english)}
                </button>
              ))}
            </div>
            <p className="pt-1 text-[11px] font-medium text-cyan-300">
              {label(
                "Comandos rápidos de posição e design (clique para adicionar ao seu prompt):",
                "Quick position & design commands (click to append to your prompt):",
              )}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {directorDirectives.map(([pt, english, directive]) => (
                <button
                  type="button"
                  key={pt}
                  className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-left whitespace-normal break-words text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors"
                  onClick={() => appendDirective(directive)}
                >
                  + {label(pt, english)}
                </button>
              ))}
            </div>
          </div>
        </details>

        {/* Seção 4: Biblioteca Motion Presets (Drag & Drop direto nos elementos) */}
        <details className="rounded-xl border border-slate-800/90 bg-[#070A12]/80 p-3">
          <summary className="cursor-pointer text-xs font-bold text-slate-200">
            {label("4. Biblioteca de Efeitos Motion Presets", "4. Motion Presets Library")}
          </summary>
          <div className="mt-3">
            <MotionPresetsSidebar
              current={current}
              input={input}
              aspectRatio={aspectRatio}
              durationSeconds={durationSeconds}
              visual={visual}
              assets={draft.assets}
              prompt={draft.prompt}
              disabled={busy || uploading || disabled}
              onApplyPresetResult={(result, feedbackMessage) => {
                onApply(result);
                setMessage(feedbackMessage);
              }}
            />
          </div>
        </details>

        <label className="block space-y-1 text-xs text-slate-200">
          <span className="font-semibold">
            {label(
              current ? "Descreva a criação ou o ajuste de posição desejado" : "Descreva seu vídeo e posições",
              current ? "Describe your creation or requested position change" : "Describe your video and positions",
            )}
          </span>
          <textarea
            className={control}
            rows={4}
            maxLength={MAX_MOTION_PROMPT}
            value={draft.prompt}
            onChange={(e) => patch({ prompt: e.target.value })}
            placeholder={label(
              "Ex.: Apresentação profissional com minha foto na esquerda em moldura realista, meu vídeo pronto entrando na Cena 2 em mockup 3D, palavras animadas em destaque e CTA final.",
              "E.g. Professional presentation with my photo on the left in a realistic frame, my ready video entering in Scene 2 inside a 3D mockup, animated words and final CTA.",
            )}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-xs text-slate-300">
            <span>{label("Provedor de IA", "AI provider")}</span>
            <select
              className={control}
              value={draft.provider}
              onChange={(e) => patch({ provider: e.target.value as MotionPromptDraft["provider"] })}
            >
              <option value="openai">OpenAI</option>
              <option value="openrouter">OpenRouter</option>
            </select>
          </label>
          <label className="space-y-1 text-xs text-slate-300">
            <span>{label("Modelo (opcional)", "Model (optional)")}</span>
            <input
              className={control}
              value={draft.model}
              maxLength={100}
              onChange={(e) => patch({ model: e.target.value })}
              placeholder={label("Padrão da IA", "Default AI model")}
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="flex-1 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 px-3 py-2.5 text-xs font-bold text-slate-950 shadow-md shadow-cyan-500/15 disabled:opacity-40 transition-all"
            disabled={!draft.prompt.trim()}
            onClick={() => void generate(false)}
          >
            {label("Criar motion completo", "Create full motion")}
          </button>
          {current && (
            <button
              type="button"
              className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-3 py-2.5 text-xs font-semibold text-cyan-200 disabled:opacity-40 transition-colors"
              disabled={!draft.prompt.trim()}
              onClick={() => void generate(true)}
            >
              {label("Ajustar motion atual", "Refine current motion")}
            </button>
          )}
          {canUndo && (
            <button type="button" className={button} onClick={onUndo}>
              {label("Voltar à composição anterior", "Restore previous composition")}
            </button>
          )}
        </div>

        {current && onRenderVideo && (
          <button
            type="button"
            disabled={renderingVideo}
            onClick={onRenderVideo}
            className="w-full rounded-lg border border-emerald-500/50 bg-emerald-500/20 hover:bg-emerald-500/30 px-3 py-2.5 text-xs font-bold text-emerald-200 shadow-sm transition-colors disabled:opacity-40"
          >
            {renderingVideo
              ? label("Renderizando vídeo Motion (MP4)…", "Rendering Motion video (MP4)…")
              : label("Renderizar e Baixar Vídeo Motion (MP4)", "Render & Download Motion Video (MP4)")}
          </button>
        )}
      </fieldset>

      {audioControls}

      {message && (
        <p role="status" aria-live="polite" className="text-xs font-medium text-cyan-300">
          {message}
        </p>
      )}

      <MediaLibraryPicker
        open={library && !busy && !disabled}
        onOpenChange={setLibrary}
        accept={["image", "video"]}
        title={label("Referências para o motion", "Motion references")}
        onPick={(url, kind) => {
          if (kind !== "image" && kind !== "video") return;
          if (draft.assets.length >= 12 || draft.assets.some((asset) => asset.url === url)) return;
          patch({
            assets: [
              ...draft.assets,
              {
                url,
                kind,
                name: label(`Referência ${draft.assets.length + 1}`, `Reference ${draft.assets.length + 1}`),
              },
            ],
          });
          setLibrary(false);
        }}
      />
    </section>
  );
}

