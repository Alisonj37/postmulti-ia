// HyperFrames Studio — templates versionados e composição adaptativa.
// A saída é HTML autocontido: animação CSS seek-safe, sem CDN ou script remoto.

export function escapeHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type SceneLayout =
  | "media-fullscreen"
  | "media-top"
  | "split-media-text"
  | "headline-overlay"
  | "breaking-news"
  | "closing-card";
export type MotionEffect =
  | "fadeIn"
  | "fadeOut"
  | "slideUp"
  | "slideLeft"
  | "slideRight"
  | "scaleIn"
  | "zoomSlow"
  | "panLeft"
  | "panRight";
export type TransitionKind = "fade" | "crossfade" | "slide" | "zoom";
export type MediaType = "image" | "video";
export type MediaFit = "cover" | "contain";

export const SCENE_LAYOUTS: { id: SceneLayout; nome: string }[] = [
  { id: "media-fullscreen", nome: "Mídia em tela cheia" },
  { id: "media-top", nome: "Mídia no topo" },
  { id: "split-media-text", nome: "Mídia + texto dividido" },
  { id: "headline-overlay", nome: "Manchete sobre a mídia" },
  { id: "breaking-news", nome: "Breaking news" },
  { id: "closing-card", nome: "Card de encerramento" },
];

export const MOTION_EFFECTS: { id: MotionEffect; nome: string }[] = [
  { id: "fadeIn", nome: "Fade in" },
  { id: "fadeOut", nome: "Fade out" },
  { id: "slideUp", nome: "Subir" },
  { id: "slideLeft", nome: "Deslizar à esquerda" },
  { id: "slideRight", nome: "Deslizar à direita" },
  { id: "scaleIn", nome: "Escala suave" },
  { id: "zoomSlow", nome: "Zoom lento" },
  { id: "panLeft", nome: "Pan à esquerda" },
  { id: "panRight", nome: "Pan à direita" },
];

export const TRANSITIONS: { id: TransitionKind; nome: string }[] = [
  { id: "fade", nome: "Fade" },
  { id: "crossfade", nome: "Crossfade" },
  { id: "slide", nome: "Slide" },
  { id: "zoom", nome: "Zoom" },
];

export interface TemplateSceneInput {
  headline?: string;
  body?: string;
  brand?: string;
  cta?: string;
  logoUrl?: string;
  mediaUrl?: string;
  mediaType?: MediaType;
  mediaFit?: MediaFit;
  includeMediaAudio?: boolean;
  overlay?: boolean;
  layout?: SceneLayout;
  motion?: MotionEffect;
  transition?: TransitionKind;
}

export interface TemplateInput {
  title: string;
  subtitle?: string;
  brand?: string;
  cta?: string;
  imageUrl?: string;
  mediaUrl?: string;
  mediaType?: MediaType;
  mediaFit?: MediaFit;
  logoUrl?: string;
  narrationUrl?: string;
  musicUrl?: string;
  captions?: string;
  layout?: SceneLayout;
  motion?: MotionEffect;
  transition?: TransitionKind;
  scenes?: TemplateSceneInput[];
  width: number;
  height: number;
  durationSeconds: number;
}

export interface TemplateDef {
  id: string;
  nome: string;
  descricao: string;
  formatos: string[];
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: "news-vertical-v1",
    nome: "Notícia",
    descricao: "Três cenas: manchete, contexto e fechamento, com linguagem editorial.",
    formatos: ["9:16", "4:5", "1:1"],
  },
  {
    id: "product-review-v1",
    nome: "Review de produto",
    descricao: "Produto em destaque, argumento principal e chamada para ação.",
    formatos: ["9:16", "4:5", "1:1", "16:9"],
  },
  {
    id: "short-video-v1",
    nome: "Vídeo curto",
    descricao: "Gancho, desenvolvimento e CTA com movimento discreto.",
    formatos: ["9:16", "4:5", "1:1", "16:9"],
  },
  {
    id: "article-to-video-v1",
    nome: "Artigo em vídeo",
    descricao: "Título, resumo e conclusão em uma timeline adaptável.",
    formatos: ["16:9", "1:1", "9:16"],
  },
];

/** URLs de mídia são validadas no ponto em que entram na composição. */
export function mediaSegura(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const bloqueado =
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^f[cd][0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host);
    return bloqueado ? null : u.toString();
  } catch {
    return null;
  }
}

export const imagemSegura = mediaSegura;

/** Produces an actionable warning before a small or mismatched asset is rendered. */
export function assetResolutionWarning(
  assetWidth: number,
  assetHeight: number,
  targetWidth: number,
  targetHeight: number,
  fit: MediaFit = "cover",
): string | null {
  if (![assetWidth, assetHeight, targetWidth, targetHeight].every((n) => Number.isFinite(n) && n > 0)) {
    return "Não foi possível confirmar a resolução deste asset.";
  }
  const scale =
    fit === "cover"
      ? Math.max(targetWidth / assetWidth, targetHeight / assetHeight)
      : Math.min(targetWidth / assetWidth, targetHeight / assetHeight);
  const avisos: string[] = [];
  if (scale > 1.5) {
    avisos.push(
      `Asset ${assetWidth}×${assetHeight}: seria ampliado ${scale.toFixed(1)}× para ${targetWidth}×${targetHeight}. Use uma mídia maior.`,
    );
  }
  const assetRatio = assetWidth / assetHeight;
  const targetRatio = targetWidth / targetHeight;
  const ratioDifference = Math.abs(assetRatio - targetRatio) / targetRatio;
  if (fit === "cover" && ratioDifference > 0.18) {
    avisos.push(`Aspect ratio diferente (${assetWidth}×${assetHeight}); o modo cover fará recorte, sem stretching.`);
  }
  return avisos.length ? avisos.join(" ") : null;
}

export interface SceneTiming {
  index: number;
  role: "hook" | "content" | "closing";
  logicalStart: number;
  logicalEnd: number;
  start: number;
  duration: number;
  transitionSeconds: number;
}

/** 10s/3 cenas preserva 0–2.5, 2.5–7, 7–10; roteiros maiores ganham mais cenas. */
export function buildAdaptiveTimeline(durationSeconds: number, sceneCount = 3): SceneTiming[] {
  const total = Math.min(60, Math.max(2, Number(durationSeconds) || 10));
  const count = Math.min(10, Math.max(3, Math.round(sceneCount) || 3));
  const transitionSeconds = Math.min(0.4, Math.max(0.2, total * 0.03));
  const logical: Array<{ role: SceneTiming["role"]; start: number; end: number }> = [];

  if (count === 3) {
    const firstEnd = Math.round(total * 0.25 * 1000) / 1000;
    const secondEnd = Math.round(total * 0.7 * 1000) / 1000;
    logical.push(
      { role: "hook", start: 0, end: firstEnd },
      { role: "content", start: firstEnd, end: secondEnd },
      { role: "closing", start: secondEnd, end: total },
    );
  } else {
    const hookEnd = Math.round(total * 0.2 * 1000) / 1000;
    const closingStart = Math.round(total * 0.82 * 1000) / 1000;
    const contentDuration = (closingStart - hookEnd) / (count - 2);
    logical.push({ role: "hook", start: 0, end: hookEnd });
    for (let index = 0; index < count - 2; index++) {
      const start = Math.round((hookEnd + contentDuration * index) * 1000) / 1000;
      const end =
        index === count - 3
          ? closingStart
          : Math.round((hookEnd + contentDuration * (index + 1)) * 1000) / 1000;
      logical.push({ role: "content", start, end });
    }
    logical.push({ role: "closing", start: closingStart, end: total });
  }

  return logical.map((scene, index) => {
    const start = index === 0 ? scene.start : Math.max(0, scene.start - transitionSeconds);
    return {
      index,
      role: scene.role,
      logicalStart: scene.start,
      logicalEnd: scene.end,
      start,
      duration: scene.end - start,
      transitionSeconds,
    };
  });
}

const templateMainLayout = (templateId: string): SceneLayout => {
  if (templateId === "news-vertical-v1") return "breaking-news";
  if (templateId === "product-review-v1") return "media-top";
  if (templateId === "article-to-video-v1") return "split-media-text";
  return "media-fullscreen";
};

const CSS_BASE = `
  * { margin:0; padding:0; box-sizing:border-box; }
  html, body { overflow:hidden; background:#070b14; }
  body { font-family:"Liberation Sans",Arial,sans-serif; }
  .clip { position:absolute; }
  .hf-scene { inset:0; overflow:hidden; color:#fff; }
  .hf-media { position:absolute; inset:0; overflow:hidden; background:linear-gradient(135deg,#7c3aed,#db2777 48%,#f59e0b); }
  .hf-media img,.hf-media video { width:100%; height:100%; object-fit:var(--hf-fit,cover); display:block; }
  .hf-media-fallback::before,.hf-media-fallback::after { content:""; position:absolute; border-radius:50%; filter:blur(4px); opacity:.72; }
  .hf-media-fallback::before { width:72%; aspect-ratio:1; left:-18%; top:-12%; background:radial-gradient(circle,#38bdf8,transparent 66%); animation:hfAmbientA 8s ease-in-out infinite alternate; }
  .hf-media-fallback::after { width:78%; aspect-ratio:1; right:-24%; bottom:-18%; background:radial-gradient(circle,#facc15,transparent 66%); animation:hfAmbientB 9s ease-in-out infinite alternate; }
  .hf-overlay { position:absolute; inset:0; background:linear-gradient(180deg,rgba(5,9,18,.2),rgba(5,9,18,.88)); }
  .hf-copy { position:absolute; z-index:3; display:flex; flex-direction:column; gap:.32em; }
  .hf-brand { color:#38bdf8; text-transform:uppercase; letter-spacing:.16em; font-weight:800; }
  .hf-headline { font-weight:900; line-height:1.02; text-wrap:balance; text-shadow:0 .08em .38em rgba(0,0,0,.65); }
  .hf-body { color:#f8fafc; line-height:1.32; text-wrap:balance; text-shadow:0 .08em .3em rgba(0,0,0,.72); }
  .hf-cta { display:inline-flex; align-self:flex-start; color:#07111f; background:#38bdf8; border-radius:999px; font-weight:900; padding:.38em .72em; }
  .hf-logo { position:absolute; z-index:4; object-fit:contain; }
  .layout-media-fullscreen .hf-copy,.layout-headline-overlay .hf-copy { left:7.4%; right:7.4%; bottom:11%; }
  .layout-headline-overlay .hf-copy { top:29%; bottom:auto; text-align:center; align-items:center; }
  .layout-media-top .hf-media { bottom:auto; height:55%; }
  .layout-media-top .hf-overlay { top:42%; }
  .layout-media-top .hf-copy { left:7.4%; right:7.4%; bottom:8%; }
  .layout-split-media-text .hf-media { right:48%; }
  .layout-split-media-text .hf-overlay { background:linear-gradient(90deg,rgba(5,9,18,.12) 25%,#07111f 55%); }
  .layout-split-media-text .hf-copy { left:56%; right:6%; top:24%; }
  .layout-breaking-news .hf-copy { left:7.4%; right:7.4%; bottom:9%; background:rgba(8,12,22,.88); border-left:12px solid #ef4444; padding:5.5%; }
  .layout-breaking-news::before { content:"AGORA"; position:absolute; z-index:5; left:7.4%; top:8%; background:#ef4444; padding:.34em .7em; font-weight:900; letter-spacing:.12em; }
  .layout-closing-card .hf-media { background:radial-gradient(circle at 50% 35%,#164e63,#07111f 72%); }
  .layout-closing-card .hf-overlay { background:linear-gradient(135deg,rgba(56,189,248,.12),rgba(5,9,18,.85)); }
  .layout-closing-card .hf-copy { inset:18% 9%; justify-content:center; align-items:center; text-align:center; }
  .layout-closing-card .hf-cta { align-self:center; }
  .hf-caption { left:8%; right:8%; bottom:4%; z-index:8; padding:.32em .5em; border-radius:.35em; background:rgba(0,0,0,.72); color:#fff; text-align:center; font-weight:800; line-height:1.2; }
  @keyframes hfFadeIn { from{opacity:0} to{opacity:1} }
  @keyframes hfFadeOut { from{opacity:1} to{opacity:0} }
  @keyframes hfSceneSlideIn { from{opacity:0;transform:translateX(7%)} to{opacity:1;transform:translateX(0)} }
  @keyframes hfSceneZoomIn { from{opacity:0;transform:scale(1.055)} to{opacity:1;transform:scale(1)} }
  @keyframes hfSlideUp { from{opacity:0;transform:translateY(48px)} to{opacity:1;transform:translateY(0)} }
  @keyframes hfSlideLeft { from{opacity:0;transform:translateX(48px)} to{opacity:1;transform:translateX(0)} }
  @keyframes hfSlideRight { from{opacity:0;transform:translateX(-48px)} to{opacity:1;transform:translateX(0)} }
  @keyframes hfScaleIn { from{opacity:0;transform:scale(.94)} to{opacity:1;transform:scale(1)} }
  @keyframes hfZoomSlow { from{transform:scale(1.01)} to{transform:scale(1.1)} }
  @keyframes hfPanLeft { from{transform:scale(1.08) translateX(2.5%)} to{transform:scale(1.08) translateX(-2.5%)} }
  @keyframes hfPanRight { from{transform:scale(1.08) translateX(-2.5%)} to{transform:scale(1.08) translateX(2.5%)} }
  @keyframes hfAmbientA { from{transform:translate(-4%,-3%) scale(.95)} to{transform:translate(16%,11%) scale(1.18)} }
  @keyframes hfAmbientB { from{transform:translate(5%,4%) scale(1.08)} to{transform:translate(-14%,-12%) scale(.92)} }
`;

const motionKeyframe = (motion: MotionEffect) => {
  if (motion === "slideUp") return "hfSlideUp";
  if (motion === "slideLeft") return "hfSlideLeft";
  if (motion === "slideRight") return "hfSlideRight";
  if (motion === "scaleIn") return "hfScaleIn";
  if (motion === "fadeOut") return "hfFadeOut";
  return "hfFadeIn";
};

const mediaMotionKeyframe = (motion: MotionEffect) => {
  if (motion === "panLeft") return "hfPanLeft";
  if (motion === "panRight") return "hfPanRight";
  return "hfZoomSlow";
};

function defaultScenes(templateId: string, input: TemplateInput): TemplateSceneInput[] {
  const mediaUrl = input.mediaUrl || input.imageUrl;
  return [
    {
      headline: input.title,
      brand: input.brand,
      mediaUrl,
      mediaType: input.mediaType || "image",
      mediaFit: input.mediaFit || "cover",
      logoUrl: input.logoUrl,
      layout: "headline-overlay",
      motion: input.motion || "scaleIn",
      transition: input.transition || "crossfade",
    },
    {
      headline: input.title,
      body: input.subtitle,
      brand: input.brand,
      mediaUrl,
      mediaType: input.mediaType || "image",
      mediaFit: input.mediaFit || "cover",
      logoUrl: input.logoUrl,
      layout: input.layout || templateMainLayout(templateId),
      motion: input.motion || "zoomSlow",
      transition: input.transition || "crossfade",
    },
    {
      headline: input.brand || input.title,
      body: input.subtitle,
      cta: input.cta,
      logoUrl: input.logoUrl,
      layout: "closing-card",
      motion: "slideUp",
      transition: input.transition || "fade",
    },
  ];
}

function transitionAnimation(kind: TransitionKind, timing: SceneTiming) {
  const t = timing.transitionSeconds;
  const entrance = kind === "slide" ? "hfSceneSlideIn" : kind === "zoom" ? "hfSceneZoomIn" : "hfFadeIn";
  const exitStart = Math.max(timing.start, timing.logicalEnd - t);
  return `${entrance} ${t}s ease-out ${timing.start}s both, hfFadeOut ${t}s ease-in ${exitStart}s forwards`;
}

function renderMedia(scene: TemplateSceneInput, timing: SceneTiming) {
  const url = mediaSegura(scene.mediaUrl);
  const fit = scene.mediaFit === "contain" ? "contain" : "cover";
  if (!url) return `<div class="hf-media hf-media-fallback"></div>`;
  const safeUrl = escapeHtml(url);
  const mediaMotion = mediaMotionKeyframe(scene.motion || "zoomSlow");
  const duration = Math.max(0.5, timing.duration);
  const style = `--hf-fit:${fit};animation:${mediaMotion} ${duration}s ease-in-out ${timing.start}s both`;
  if (scene.mediaType === "video") {
    return `<div class="hf-media"><video src="${safeUrl}" muted playsinline preload="auto" style="${style}"></video></div>`;
  }
  return `<div class="hf-media"><img src="${safeUrl}" alt="" style="${style}" /></div>`;
}

function renderScene(scene: TemplateSceneInput, timing: SceneTiming, width: number, track: number) {
  const headline = escapeHtml(scene.headline || "");
  const body = escapeHtml(scene.body || "");
  const brand = escapeHtml(scene.brand || "");
  const cta = escapeHtml(scene.cta || "");
  const logo = mediaSegura(scene.logoUrl);
  const scale = width / 1080;
  const headlineSize = Math.round((headline.length > 60 ? 70 : 96) * scale);
  const bodySize = Math.round(42 * scale);
  const brandSize = Math.round(28 * scale);
  const motion = motionKeyframe(scene.motion || "fadeIn");
  const textDelay = Math.min(timing.logicalEnd - 0.1, timing.logicalStart + 0.12);
  const layout = scene.layout || "media-fullscreen";
  const transition = scene.transition || "crossfade";

  return `<section
        id="hf-scene-${timing.index + 1}"
        class="clip hf-scene layout-${layout}"
        data-scene-role="${timing.role}"
        data-scene-logical-start="${timing.logicalStart}"
        data-scene-logical-end="${timing.logicalEnd}"
        data-start="${timing.start}"
        data-duration="${timing.duration}"
        data-track-index="${track}"
        style="animation:${transitionAnimation(transition, timing)}"
      >
        ${renderMedia(scene, timing)}
        ${scene.overlay === false ? "" : '<div class="hf-overlay"></div>'}
        ${
          logo
            ? `<img class="hf-logo" src="${escapeHtml(logo)}" alt="" style="top:6%;right:6%;width:${Math.round(150 * scale)}px;height:${Math.round(90 * scale)}px" />`
            : ""
        }
        <div class="hf-copy" style="animation:${motion} .6s ease-out ${textDelay}s both">
          ${brand ? `<div class="hf-brand" style="font-size:${brandSize}px">${brand}</div>` : ""}
          ${headline ? `<div class="hf-headline" style="font-size:${headlineSize}px">${headline}</div>` : ""}
          ${body ? `<div class="hf-body" style="font-size:${bodySize}px">${body}</div>` : ""}
          ${cta ? `<div class="hf-cta" style="font-size:${Math.round(36 * scale)}px">${cta}</div>` : ""}
        </div>
      </section>`;
}

export function buildComposition(templateId: string, entrada: TemplateInput): string {
  const width = Math.max(2, Math.round(entrada.width));
  const height = Math.max(2, Math.round(entrada.height));
  const supplied = entrada.scenes?.filter(Boolean).slice(0, 10) || [];
  const scenes = supplied.length >= 3 ? supplied : defaultScenes(templateId, entrada);
  const timeline = buildAdaptiveTimeline(entrada.durationSeconds, scenes.length);
  const total = timeline[timeline.length - 1].logicalEnd;
  const blocks = timeline.map((timing, index) => renderScene(scenes[index] || {}, timing, width, index * 10));
  const narration = mediaSegura(entrada.narrationUrl);
  const music = mediaSegura(entrada.musicUrl);
  const audioTracks: string[] = [];

  if (narration) {
    audioTracks.push(
      `<audio id="hf-narration" src="${escapeHtml(narration)}" data-start="0" data-duration="${total}" data-track-index="40" data-volume="1"></audio>`,
    );
  }
  if (music) {
    audioTracks.push(
      `<audio id="hf-music" src="${escapeHtml(music)}" data-start="0" data-duration="${total}" data-track-index="41" data-volume="0.18" data-timeline-role="music"></audio>`,
    );
  }
  for (const [index, scene] of scenes.entries()) {
    const source = scene.includeMediaAudio && scene.mediaType === "video" ? mediaSegura(scene.mediaUrl) : null;
    if (!source) continue;
    const timing = timeline[index];
    audioTracks.push(
      `<audio id="hf-scene-audio-${index + 1}" src="${escapeHtml(source)}" data-start="${timing.logicalStart}" data-duration="${timing.logicalEnd - timing.logicalStart}" data-track-index="${42 + index}" data-volume="1"></audio>`,
    );
  }

  const captions = escapeHtml(entrada.captions || "");
  if (captions) {
    const main = timeline[1];
    blocks.push(
      `<div id="hf-captions" class="clip hf-caption" data-start="${main.logicalStart}" data-duration="${main.logicalEnd - main.logicalStart}" data-track-index="50" style="font-size:${Math.round(36 * (width / 1080))}px">${captions}</div>`,
    );
  }

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <style>
      html, body { width: ${width}px; height: ${height}px; }
      ${CSS_BASE}
    </style>
  </head>
  <body>
    <div
      id="root"
      data-composition-id="main"
      data-no-timeline
      data-start="0"
      data-duration="${total}"
      data-width="${width}"
      data-height="${height}"
      data-fps="30"
      data-template="${escapeHtml(templateId)}"
      data-scene-count="${scenes.length}"
    >
      ${blocks.join("\n      ")}
      ${audioTracks.join("\n      ")}
    </div>
  </body>
</html>`;
}
