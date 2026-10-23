import { useState, type DragEvent } from "react";
import { useIdioma } from "@/contexts/IdiomaContext";
import {
  buildMotionComposition,
  type MotionAsset,
  type MotionComposition,
  type MotionCompositionRequest,
  type MotionTween,
} from "../../cf-shared/motionComposition";
import { normalizeMotionVisual, type MotionVisualOptions } from "../../cf-shared/motionOptions";
import type { AspectRatio } from "../../cf-shared/hyperframes";
import type { GeneratedMotion } from "@/services/motionDesignService";

export interface MotionPresetDefinition {
  id: string;
  name: string;
  namePt: string;
  category: "entrance" | "emphasis" | "exit";
  descriptionPt: string;
  descriptionEn: string;
  badge: string;
  defaultDuration: number;
  ease: string;
  method: "fromTo" | "to";
  from?: Record<string, string | number>;
  to: Record<string, string | number>;
}

export const MOTION_ANIMATION_PRESETS: readonly MotionPresetDefinition[] = [
  {
    id: "fade-in",
    name: "Fade-in",
    namePt: "Fade-in",
    category: "entrance",
    descriptionPt: "Entrada suave com revelação de opacidade progressiva",
    descriptionEn: "Smooth entrance with progressive opacity reveal",
    badge: "0 → 100%",
    defaultDuration: 0.8,
    ease: "power2.out",
    method: "fromTo",
    from: { autoAlpha: 0 },
    to: { autoAlpha: 1 },
  },
  {
    id: "slide-up",
    name: "Slide-up",
    namePt: "Slide-up",
    category: "entrance",
    descriptionPt: "Subida cinematográfica com desaceleração suave",
    descriptionEn: "Cinematic upward slide with smooth deceleration",
    badge: "↑ Y+56",
    defaultDuration: 0.85,
    ease: "power3.out",
    method: "fromTo",
    from: { autoAlpha: 0, y: 56 },
    to: { autoAlpha: 1, y: 0 },
  },
  {
    id: "scale-bounce",
    name: "Scale-bounce",
    namePt: "Scale-bounce",
    category: "emphasis",
    descriptionPt: "Escala dinâmica com impulso elástico de destaque",
    descriptionEn: "Dynamic scale pop with bounce overshoot",
    badge: "⤢ Bounce",
    defaultDuration: 0.9,
    ease: "back.out",
    method: "fromTo",
    from: { autoAlpha: 0, scale: 0.65 },
    to: { autoAlpha: 1, scale: 1 },
  },
  {
    id: "slide-left",
    name: "Slide-left",
    namePt: "Slide-left",
    category: "entrance",
    descriptionPt: "Deslize lateral vindo da direita para a posição final",
    descriptionEn: "Horizontal slide entering from right to left",
    badge: "← X+72",
    defaultDuration: 0.85,
    ease: "power3.out",
    method: "fromTo",
    from: { autoAlpha: 0, x: 72 },
    to: { autoAlpha: 1, x: 0 },
  },
  {
    id: "slide-right",
    name: "Slide-right",
    namePt: "Slide-right",
    category: "entrance",
    descriptionPt: "Deslize lateral vindo da esquerda para a posição final",
    descriptionEn: "Horizontal slide entering from left to right",
    badge: "→ X-72",
    defaultDuration: 0.85,
    ease: "power3.out",
    method: "fromTo",
    from: { autoAlpha: 0, x: -72 },
    to: { autoAlpha: 1, x: 0 },
  },
  {
    id: "3d-flip",
    name: "3D-flip",
    namePt: "3D-flip",
    category: "emphasis",
    descriptionPt: "Giro em perspectiva 3D realista no eixo Y",
    descriptionEn: "Realistic 3D perspective rotation on Y axis",
    badge: "3D RotY",
    defaultDuration: 1.0,
    ease: "expo.out",
    method: "fromTo",
    from: { autoAlpha: 0, rotationY: -35, scale: 0.92 },
    to: { autoAlpha: 1, rotationY: 0, scale: 1 },
  },
  {
    id: "elastic-pop",
    name: "Elastic-pop",
    namePt: "Elastic-pop",
    category: "emphasis",
    descriptionPt: " Explosão elástica vibrante para selos, fotos e CTAs",
    descriptionEn: "Vibrant elastic spring pop for badges, photos and CTAs",
    badge: "✦ Elastic",
    defaultDuration: 1.1,
    ease: "elastic.out",
    method: "fromTo",
    from: { autoAlpha: 0, scale: 0.5, rotation: -6 },
    to: { autoAlpha: 1, scale: 1, rotation: 0 },
  },
  {
    id: "fade-out",
    name: "Fade-out",
    namePt: "Fade-out",
    category: "exit",
    descriptionPt: "Saída suave com deslocamento vertical sutil",
    descriptionEn: "Clean exit fade with subtle upward drift",
    badge: "100 → 0%",
    defaultDuration: 0.65,
    ease: "power2.in",
    method: "to",
    to: { autoAlpha: 0, y: -24 },
  },
] as const;

export interface ExtractedMotionElement {
  id: string;
  selector: string;
  tag: string;
  label: string;
  kind: "media" | "text" | "layer";
}

function humanizeId(id: string): string {
  return id
    .replace(/^md-/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function extractCompositionElements(markup: string): ExtractedMotionElement[] {
  const seen = new Set<string>();
  const elements: ExtractedMotionElement[] = [];
  const tagRegex = /<([a-zA-Z0-9]+)\b([^>]*)\bid=["'](md-[\w-]+)["']([^>]*)>/g;

  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(markup)) !== null) {
    const tag = match[1].toLowerCase();
    const id = match[3];
    if (id === "md-stage" || seen.has(id)) continue;
    seen.add(id);

    const afterOpenIndex = match.index + match[0].length;
    const sliceAfter = markup.slice(afterOpenIndex, afterOpenIndex + 220);
    const textSnippet = sliceAfter
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 36);

    const isMedia =
      tag === "img" ||
      tag === "video" ||
      /photo|foto|video|media|img|avatar|frame/i.test(id);
    const isText =
      !isMedia &&
      (tag === "h1" ||
        tag === "h2" ||
        tag === "h3" ||
        tag === "p" ||
        tag === "span" ||
        /title|titulo|headline|sub|text|caption|cta|label/i.test(id));

    elements.push({
      id,
      selector: `#${id}`,
      tag,
      label: textSnippet ? `${humanizeId(id)} ("${textSnippet}")` : humanizeId(id),
      kind: isMedia ? "media" : isText ? "text" : "layer",
    });
  }

  return elements;
}

export function createStarterMotionComposition({
  assets,
  visual,
  prompt,
}: {
  assets: MotionAsset[];
  visual?: MotionVisualOptions;
  prompt?: string;
}): MotionComposition {
  const v = normalizeMotionVisual(visual);
  const firstAsset = assets[0];
  const headlineText = (prompt || "Motion Design Profissional")
    .split(/[.\n!?]/)[0]
    .trim()
    .slice(0, 56) || "Motion Design Profissional";

  const mediaElementMarkup = firstAsset
    ? firstAsset.kind === "video"
      ? `<div id="md-hero-media" class="md-media-wrap"><video class="md-media-el" src="${firstAsset.url}" muted playsinline loop preload="auto"></video></div>`
      : `<div id="md-hero-media" class="md-media-wrap"><img class="md-media-el" src="${firstAsset.url}" alt="${firstAsset.name.replace(/"/g, "")}" /></div>`
    : `<div id="md-hero-media" class="md-media-wrap md-media-placeholder"><div class="md-orb"></div><span>STUDIO MOTION</span></div>`;

  const markup = [
    `<div id="md-scene-1" class="md-scene-root">`,
    mediaElementMarkup,
    `<div id="md-content-card" class="md-glass-card">`,
    `<span id="md-kicker" class="md-kicker">DESTAQUE</span>`,
    `<h1 id="md-title" class="md-headline">${headlineText.replace(/[<>]/g, "")}</h1>`,
    `<p id="md-subtitle" class="md-sub">Arraste animações da biblioteca Motion Presets para qualquer elemento da cena.</p>`,
    `<div id="md-cta" class="md-cta-btn">Saiba Mais</div>`,
    `</div>`,
    `</div>`,
  ].join("");

  const css = [
    `#md-scene-1 { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: space-between; padding: 7%; gap: 24px; }`,
    `#md-hero-media { position: relative; flex: 1; min-height: 38%; border-radius: 24px; overflow: hidden; border: 1px solid rgba(255,255,255,0.16); box-shadow: 0 24px 60px rgba(0,0,0,0.45); background: rgba(15,23,42,0.75); display: flex; align-items: center; justify-content: center; }`,
    `.md-media-el { width: 100%; height: 100%; object-fit: cover; display: block; }`,
    `.md-media-placeholder { background: radial-gradient(circle at 30% 30%, ${v.primary}44, ${v.background}); color: ${v.text}; font-weight: 800; letter-spacing: 0.14em; font-size: 22px; }`,
    `#md-content-card { position: relative; border-radius: 24px; padding: 28px; background: rgba(15,23,42,0.78); border: 1px solid rgba(255,255,255,0.14); backdrop-filter: blur(16px); display: flex; flex-direction: column; gap: 14px; }`,
    `#md-kicker { display: inline-block; align-self: flex-start; padding: 6px 14px; border-radius: 999px; background: ${v.primary}26; color: ${v.primary}; font-size: 16px; font-weight: 700; letter-spacing: 0.12em; }`,
    `#md-title { margin: 0; color: ${v.text}; font-size: 46px; line-height: 1.08; font-weight: 800; }`,
    `#md-subtitle { margin: 0; color: ${v.text}; opacity: 0.82; font-size: 22px; line-height: 1.4; }`,
    `#md-cta { align-self: flex-start; margin-top: 6px; padding: 14px 28px; border-radius: 14px; background: linear-gradient(135deg, ${v.primary}, ${v.accent}); color: #050811; font-weight: 800; font-size: 20px; }`,
  ].join("\n");

  return {
    version: 1,
    name: "Cena Motion Studio",
    markup,
    css,
    timeline: [
      {
        method: "fromTo",
        target: "#md-hero-media",
        at: 0,
        duration: 0.9,
        ease: "power2.out",
        from: { autoAlpha: 0, scale: 0.92 },
        to: { autoAlpha: 1, scale: 1 },
      },
      {
        method: "fromTo",
        target: "#md-title",
        at: 0.15,
        duration: 0.85,
        ease: "power3.out",
        from: { autoAlpha: 0, y: 40 },
        to: { autoAlpha: 1, y: 0 },
      },
    ],
  };
}

export function inferPresetFromTween(tween: MotionTween): MotionPresetDefinition | undefined {
  return MOTION_ANIMATION_PRESETS.find((preset) => {
    if (preset.method !== tween.method || preset.ease !== tween.ease) return false;
    const presetToKeys = Object.keys(preset.to);
    return presetToKeys.every((key) => tween.to[key] === preset.to[key]);
  });
}

export default function MotionPresetsSidebar({
  current,
  input,
  aspectRatio,
  durationSeconds,
  visual,
  assets,
  prompt,
  disabled,
  onApplyPresetResult,
}: {
  current: MotionComposition | null;
  input: Omit<MotionCompositionRequest, "prompt" | "assets" | "current">;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  visual: MotionVisualOptions;
  assets: MotionAsset[];
  prompt: string;
  disabled?: boolean;
  onApplyPresetResult: (result: GeneratedMotion, feedbackMessage: string) => void;
}) {
  const { idioma } = useIdioma();
  const en = idioma === "en";
  const label = (pt: string, english: string) => (en ? english : pt);

  const [selectedPresetId, setSelectedPresetId] = useState<string>(MOTION_ANIMATION_PRESETS[0].id);
  const [draggingPresetId, setDraggingPresetId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const [startTime, setStartTime] = useState<number>(0);
  const [startTimeText, setStartTimeText] = useState<string>("0");
  const [customDuration, setCustomDuration] = useState<number>(0.85);
  const [customDurationText, setCustomDurationText] = useState<string>("0.85");
  const [categoryFilter, setCategoryFilter] = useState<"all" | "entrance" | "emphasis" | "exit">("all");

  const baseComposition = current ?? createStarterMotionComposition({ assets, visual, prompt });
  const elements = extractCompositionElements(baseComposition.markup);

  const visiblePresets =
    categoryFilter === "all"
      ? MOTION_ANIMATION_PRESETS
      : MOTION_ANIMATION_PRESETS.filter((preset) => preset.category === categoryFilter);

  function applyPresetToElement(presetId: string, elementSelector: string) {
    if (disabled) return;
    const preset = MOTION_ANIMATION_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;

    const workingComposition: MotionComposition = current
      ? {
          ...current,
          timeline: [...current.timeline],
        }
      : createStarterMotionComposition({ assets, visual, prompt });

    const maxAllowedStart = Math.max(0, Number((durationSeconds - 0.25).toFixed(2)));
    const safeAt = Math.min(Math.max(0, Number(startTime) || 0), maxAllowedStart);
    const requestedDuration = Number(customDuration) || preset.defaultDuration;
    const safeDuration = Math.max(
      0.15,
      Math.min(15, Number(Math.min(requestedDuration, durationSeconds - safeAt).toFixed(2))),
    );

    const newTween: MotionTween = {
      method: preset.method,
      target: elementSelector,
      at: safeAt,
      duration: safeDuration,
      ease: preset.ease,
      ...(preset.from ? { from: { ...preset.from } } : {}),
      to: { ...preset.to },
    };

    // Replace existing tween on the exact same target & timestamp or append to timeline
    const existingIndex = workingComposition.timeline.findIndex(
      (tween) => tween.target === elementSelector && Math.abs((tween.at ?? 0) - safeAt) < 0.05,
    );

    const nextTimeline = [...workingComposition.timeline];
    if (existingIndex >= 0) {
      nextTimeline[existingIndex] = newTween;
    } else {
      nextTimeline.push(newTween);
    }

    nextTimeline.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));

    const updatedComposition: MotionComposition = {
      ...workingComposition,
      timeline: nextTimeline.slice(0, 600),
    };

    const fullRequest: MotionCompositionRequest = {
      ...input,
      aspectRatio,
      durationSeconds,
      visual,
      prompt: prompt.trim() || "Motion composition",
      assets,
    };

    const html = buildMotionComposition(updatedComposition, fullRequest);
    const presetName = en ? preset.name : preset.namePt;
    onApplyPresetResult(
      {
        composition: updatedComposition,
        html,
        aspectRatio,
        durationSeconds,
      },
      label(
        `Animação "${presetName}" aplicada em ${elementSelector} (${safeAt}s · ${safeDuration}s).`,
        `Preset "${presetName}" applied to ${elementSelector} (${safeAt}s · ${safeDuration}s).`,
      ),
    );
  }

  function removeTweenFromTimeline(tweenIndex: number) {
    if (disabled || !current || current.timeline.length <= 1) return;
    const removed = current.timeline[tweenIndex];
    const nextTimeline = current.timeline.filter((_, idx) => idx !== tweenIndex);
    const updatedComposition: MotionComposition = {
      ...current,
      timeline: nextTimeline,
    };
    const fullRequest: MotionCompositionRequest = {
      ...input,
      aspectRatio,
      durationSeconds,
      visual,
      prompt: prompt.trim() || "Motion composition",
      assets,
    };
    const html = buildMotionComposition(updatedComposition, fullRequest);
    onApplyPresetResult(
      {
        composition: updatedComposition,
        html,
        aspectRatio,
        durationSeconds,
      },
      label(
        `Animação removida de ${removed?.target || "elemento"}.`,
        `Animation removed from ${removed?.target || "element"}.`,
      ),
    );
  }

  function handleDragStart(event: DragEvent<HTMLElement>, preset: MotionPresetDefinition) {
    setDraggingPresetId(preset.id);
    setSelectedPresetId(preset.id);
    setCustomDuration(preset.defaultDuration);
    setCustomDurationText(String(preset.defaultDuration));
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "copy";
      event.dataTransfer.setData("application/x-motion-preset", preset.id);
      event.dataTransfer.setData("text/plain", preset.id);
    }
  }

  function handleDragEnd() {
    setDraggingPresetId(null);
    setDragOverTarget(null);
  }

  function handleDropOnElement(event: DragEvent<HTMLElement>, elementSelector: string) {
    event.preventDefault();
    setDragOverTarget(null);
    const droppedId =
      event.dataTransfer?.getData("application/x-motion-preset") ||
      event.dataTransfer?.getData("text/plain") ||
      draggingPresetId ||
      selectedPresetId;
    setDraggingPresetId(null);
    if (droppedId) {
      applyPresetToElement(droppedId, elementSelector);
    }
  }

  return (
    <aside
      aria-label="Motion Presets"
      className="rounded-xl border border-cyan-500/30 bg-[#070A12]/95 p-3.5 space-y-3 shadow-inner"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 pb-2.5">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-cyan-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-100">
              Motion Presets
            </h3>
            <span className="text-[11px] font-mono text-cyan-400">
              {label("Arraste e solte", "Drag & Drop")}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {label(
              "Arraste animações profissionais (Fade-in, Slide-up, Scale-bounce) direto para os elementos da cena.",
              "Drag and drop professional animations (Fade-in, Slide-up, Scale-bounce) directly onto scene elements.",
            )}
          </p>
        </div>

        <div className="flex items-center gap-1">
          {(
            [
              ["all", "Todas", "All"],
              ["entrance", "Entrada", "Entrance"],
              ["emphasis", "Destaque", "Emphasis"],
              ["exit", "Saída", "Exit"],
            ] as const
          ).map(([id, pt, english]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCategoryFilter(id)}
              className={`rounded px-2 py-1 text-[10px] font-semibold transition-colors ${
                categoryFilter === id
                  ? "bg-cyan-500/20 text-cyan-200 border border-cyan-500/40"
                  : "bg-[#0D1322] text-slate-400 border border-slate-800 hover:text-slate-200"
              }`}
            >
              {label(pt, english)}
            </button>
          ))}
        </div>
      </div>

      {/* Controles de Tempo (Início e Duração do Preset) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-lg border border-slate-800/80 bg-[#0B101D] p-2.5">
        <label className="space-y-1 text-[11px] text-slate-300">
          <span className="flex items-center justify-between">
            <span>{label("Início da animação (s)", "Animation start (s)")}</span>
            <span className="font-mono text-cyan-400">{startTime}s</span>
          </span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={Math.max(0, durationSeconds - 0.25)}
            step={0.1}
            value={startTimeText}
            disabled={Boolean(disabled)}
            onChange={(e) => {
              const raw = e.target.value;
              setStartTimeText(raw);
              if (raw.trim() === "") return;
              const parsed = Number(raw);
              if (Number.isFinite(parsed) && parsed >= 0) {
                setStartTime(Math.max(0, parsed));
              }
            }}
            onBlur={() => {
              const parsed = Number(startTimeText);
              const clamped =
                startTimeText.trim() !== "" && Number.isFinite(parsed)
                  ? Math.max(0, Math.min(Math.max(0, durationSeconds - 0.25), parsed))
                  : startTime;
              setStartTime(clamped);
              setStartTimeText(String(clamped));
            }}
            className="w-full rounded border border-slate-700/80 bg-[#070A12] px-2 py-1 text-xs font-mono text-slate-100 focus:border-cyan-500/60 focus:outline-none"
          />
        </label>
        <label className="space-y-1 text-[11px] text-slate-300">
          <span className="flex items-center justify-between">
            <span>{label("Duração do preset (s)", "Preset duration (s)")}</span>
            <span className="font-mono text-cyan-400">{customDuration}s</span>
          </span>
          <input
            type="number"
            inputMode="decimal"
            min={0.2}
            max={10}
            step={0.05}
            value={customDurationText}
            disabled={Boolean(disabled)}
            onChange={(e) => {
              const raw = e.target.value;
              setCustomDurationText(raw);
              if (raw.trim() === "") return;
              const parsed = Number(raw);
              if (Number.isFinite(parsed) && parsed >= 0.2 && parsed <= 10) {
                setCustomDuration(parsed);
              }
            }}
            onBlur={() => {
              const parsed = Number(customDurationText);
              const clamped =
                customDurationText.trim() !== "" && Number.isFinite(parsed)
                  ? Math.max(0.2, Math.min(10, parsed))
                  : customDuration;
              setCustomDuration(clamped);
              setCustomDurationText(String(clamped));
            }}
            className="w-full rounded border border-slate-700/80 bg-[#070A12] px-2 py-1 text-xs font-mono text-slate-100 focus:border-cyan-500/60 focus:outline-none"
          />
        </label>
      </div>

      {/* Layout Sidebar + Elementos Alvo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Coluna 1: Biblioteca de Presets Arrastáveis */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-slate-300">
            {label("1. Biblioteca de Animações (Arraste):", "1. Animation Library (Drag):")}
          </p>
          <div className="space-y-1.5 max-h-72 overflow-y-auto pr-0.5" role="list" aria-label={label("Lista de presets de animação", "Animation presets list")}>
            {visiblePresets.map((preset) => {
              const isSelected = selectedPresetId === preset.id;
              const isDragging = draggingPresetId === preset.id;
              return (
                <div
                  key={preset.id}
                  role="listitem"
                  draggable={!disabled}
                  data-testid={`motion-preset-${preset.id}`}
                  aria-label={`${preset.name} preset`}
                  onDragStart={(event) => handleDragStart(event, preset)}
                  onDragEnd={handleDragEnd}
                  onClick={() => {
                    setSelectedPresetId(preset.id);
                    setCustomDuration(preset.defaultDuration);
                    setCustomDurationText(String(preset.defaultDuration));
                  }}
                  className={`group cursor-grab active:cursor-grabbing rounded-lg border p-2 transition-all select-none ${
                    isDragging
                      ? "border-cyan-400 bg-cyan-500/20 opacity-80 scale-[0.99]"
                      : isSelected
                        ? "border-cyan-500/60 bg-cyan-950/35"
                        : "border-slate-800 bg-[#0B111E] hover:border-slate-700 hover:bg-[#0F172A]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-cyan-400 text-xs font-mono" aria-hidden="true">
                        ⋮⋮
                      </span>
                      <span className="font-bold text-xs text-slate-100 truncate">
                        {en ? preset.name : preset.namePt}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-cyan-300">
                      {preset.badge} · {preset.defaultDuration}s
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400 leading-snug">
                    {en ? preset.descriptionEn : preset.descriptionPt}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Coluna 2: Elementos da Composição (Drop Zones) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[11px] font-semibold text-slate-300">
              {label("2. Elementos da Cena (Solte aqui):", "2. Scene Elements (Drop here):")}
            </p>
            {!current && (
              <span className="text-[10px] font-mono text-amber-300">
                {label("Cena base pronta", "Starter scene ready")}
              </span>
            )}
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5" role="list" aria-label={label("Elementos da cena para soltar animação", "Scene elements drop targets")}>
            {elements.map((el) => {
              const isOver = dragOverTarget === el.selector;
              const elementTweens = baseComposition.timeline
                .map((tween, index) => ({ tween, index }))
                .filter(({ tween }) => tween.target === el.selector);

              return (
                <div
                  key={el.id}
                  role="listitem"
                  data-testid={`motion-target-${el.id}`}
                  aria-label={label(`Elemento ${el.id}`, `Element ${el.id}`)}
                  onDragOver={(event) => {
                    event.preventDefault();
                    if (event.dataTransfer) {
                      event.dataTransfer.dropEffect = "copy";
                    }
                    if (dragOverTarget !== el.selector) {
                      setDragOverTarget(el.selector);
                    }
                  }}
                  onDragEnter={(event) => {
                    event.preventDefault();
                    setDragOverTarget(el.selector);
                  }}
                  onDragLeave={() => {
                    if (dragOverTarget === el.selector) {
                      setDragOverTarget(null);
                    }
                  }}
                  onDrop={(event) => handleDropOnElement(event, el.selector)}
                  className={`rounded-lg border p-2.5 transition-all ${
                    isOver
                      ? "border-cyan-400 bg-cyan-500/20 ring-2 ring-cyan-400/40"
                      : "border-slate-800 bg-[#0B111E] hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-bold text-cyan-300">
                          {el.selector}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          · {el.kind === "media" ? label("Mídia", "Media") : el.kind === "text" ? label("Texto", "Text") : label("Camada", "Layer")}
                        </span>
                      </div>
                      <p className="truncate text-xs font-medium text-slate-200 mt-0.5">
                        {el.label}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(disabled)}
                      onClick={() => applyPresetToElement(selectedPresetId, el.selector)}
                      title={label(
                        `Aplicar ${selectedPresetId} em ${el.selector}`,
                        `Apply ${selectedPresetId} to ${el.selector}`,
                      )}
                      className="shrink-0 rounded border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 px-2 py-1 text-[10px] font-semibold text-cyan-200 transition-colors disabled:opacity-40"
                    >
                      + {MOTION_ANIMATION_PRESETS.find((p) => p.id === selectedPresetId)?.name || "Preset"}
                    </button>
                  </div>

                  {elementTweens.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1 pt-1.5 border-t border-slate-800/80">
                      {elementTweens.map(({ tween, index }) => {
                        const matchedPreset = inferPresetFromTween(tween);
                        return (
                          <span
                            key={`${tween.target}-${tween.at}-${index}`}
                            className="inline-flex items-center gap-1 rounded bg-[#070A12] border border-slate-700/80 px-1.5 py-0.5 text-[10px] font-mono text-slate-300"
                          >
                            <span>
                              {matchedPreset ? matchedPreset.name : tween.method} · {tween.at ?? 0}s ({tween.duration ?? 0}s)
                            </span>
                            {current && current.timeline.length > 1 && (
                              <button
                                type="button"
                                aria-label={label(
                                  `Remover animação de ${el.selector}`,
                                  `Remove animation from ${el.selector}`,
                                )}
                                onClick={() => removeTweenFromTimeline(index)}
                                className="ml-0.5 text-red-400 hover:text-red-300 font-bold"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[10px] text-slate-500">
                      {label("Arraste um preset aqui para animar", "Drag a preset here to animate")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
