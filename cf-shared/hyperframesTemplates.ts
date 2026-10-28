// HyperFrames Studio — templates versionados e composição adaptativa.
// A saída é HTML autocontido: animação CSS seek-safe, sem CDN ou script remoto.

import { normalizeMotionDesign, motionDesignCss, type MotionDesign } from "./motionDesign";
import { ehMovimentoDeCamera, tweenDoMovimento, type MovimentoDeCamera } from "./movimentoDeCamera";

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
/**
 * O que anima numa cena.
 *
 * São DUAS coisas no mesmo campo, e isso é herança: antes de existir a lista de
 * movimentos de câmera, `motion` guardava só a animação de entrada do texto.
 * Manter o campo único é o que faz todo projeto já salvo continuar renderizando
 * igual — a separação seria mais limpa e custaria uma migração de dados que não
 * melhora nenhum vídeo.
 *
 * Na prática: o gerador usa o valor como MOVIMENTO DE CÂMERA quando ele é um
 * (ver movimentoDeCamera.ts), e como animação do TEXTO quando é um dos antigos.
 */
export type MotionEffect =
  | "fadeIn"
  | "fadeOut"
  | "slideUp"
  | "slideLeft"
  | "slideRight"
  | "scaleIn"
  | "zoomSlow"
  | MovimentoDeCamera;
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
  motionDesign?: MotionDesign;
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
  /** Duração real da narração devolvida pelo TTS. Nunca truncamos a fala para caber no seletor. */
  narrationSeconds?: number;
  musicUrl?: string;
  captions?: string;
  /**
   * Legendas cronometradas, vindas da narração.
   *
   * Cada bloco sabe em que segundo entra e sai, porque o Edge devolve o tempo
   * de cada palavra falada. É isto que separa legenda que acompanha a voz de
   * um texto parado na tela — e texto parado é o que faz um vídeo bom parecer
   * amador.
   */
  timedCaptions?: Array<{ texto: string; inicio: number; fim: number }>;
  layout?: SceneLayout;
  motion?: MotionEffect;
  transition?: TransitionKind;
  scenes?: TemplateSceneInput[];
  /** Montagem manual divide o vídeo em slots iguais, sem alterar o padrão editorial automático. */
  equalSceneTiming?: boolean;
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

/** Distribui de uma a dez cenas sem inventar cenas extras em vídeos curtos. */
export function buildAdaptiveTimeline(durationSeconds: number, sceneCount = 3, equalTiming = false): SceneTiming[] {
  // A duração pode crescer um pouco além da escolhida quando a fala real exige
  // isso. Cortar a última frase para obedecer um número do seletor é sempre
  // pior do que preservar alguns décimos de segundo da cena final.
  const total = Math.max(2, Number(durationSeconds) || 10);
  const count = Math.min(10, Math.max(1, Math.round(sceneCount) || 1));
  const transitionSeconds = Math.min(0.4, Math.max(0.2, total * 0.03));
  const logical: Array<{ role: SceneTiming["role"]; start: number; end: number }> = [];

  if (equalTiming) {
    for (let index = 0; index < count; index += 1) {
      logical.push({
        role: index === 0 ? "hook" : index === count - 1 ? "closing" : "content",
        start: total * index / count,
        end: total * (index + 1) / count,
      });
    }
  } else if (count === 1) {
    logical.push({ role: "hook", start: 0, end: total });
  } else if (count === 2) {
    const split = Math.round(total * 0.58 * 1000) / 1000;
    logical.push({ role: "hook", start: 0, end: split }, { role: "closing", start: split, end: total });
  } else if (count === 3) {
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
  /* Cena e texto NASCEM INVISÍVEIS: quem revela é a timeline do GSAP. Um
     elemento de tela cheia visível em t=0 cobre os primeiros quadros — é
     regra do próprio linter do HyperFrames. */
  .hf-scene { inset:0; overflow:hidden; color:#fff; opacity:0; }
  .hf-copy-anim, .hf-legenda-anim { opacity:0; }
  .hf-media { position:absolute; inset:0; overflow:hidden; background:linear-gradient(135deg,#7c3aed,#db2777 48%,#f59e0b); }
  .hf-media img,.hf-media video { width:100%; height:100%; object-fit:var(--hf-fit,cover); display:block; }
  .hf-media-fallback::before,.hf-media-fallback::after { content:""; position:absolute; border-radius:50%; filter:blur(4px); opacity:.72; }
  .hf-media-fallback::before { width:72%; aspect-ratio:1; left:-18%; top:-12%; background:radial-gradient(circle,#38bdf8,transparent 66%); animation:hfAmbientA 8s ease-in-out infinite alternate; }
  .hf-media-fallback::after { width:78%; aspect-ratio:1; right:-24%; bottom:-18%; background:radial-gradient(circle,#facc15,transparent 66%); animation:hfAmbientB 9s ease-in-out infinite alternate; }
  .hf-overlay { position:absolute; inset:0; background:linear-gradient(180deg,rgba(5,9,18,.2),rgba(5,9,18,.88)); }
  .hf-copy { position:absolute; z-index:3; display:flex; flex-direction:column; gap:.32em; max-width:100%; overflow-wrap:break-word; word-break:break-word; }
  .hf-brand { color:#38bdf8; text-transform:uppercase; letter-spacing:.16em; font-weight:800; }
  .hf-headline { font-weight:900; line-height:1.06; text-wrap:balance; overflow-wrap:break-word; word-break:break-word; max-width:100%; text-shadow:0 .08em .38em rgba(0,0,0,.65); }
  .hf-body { color:#f8fafc; line-height:1.32; text-wrap:balance; overflow-wrap:break-word; word-break:break-word; max-width:100%; text-shadow:0 .08em .3em rgba(0,0,0,.72); }
  .hf-cta { display:inline-flex; align-self:flex-start; color:#07111f; background:#38bdf8; border-radius:999px; font-weight:900; padding:.38em .72em; max-width:100%; }
  .hf-logo { position:absolute; z-index:4; object-fit:contain; }
  .layout-media-fullscreen .hf-copy,.layout-headline-overlay .hf-copy { left:7.4%; right:7.4%; bottom:11%; }
  .layout-headline-overlay .hf-copy { top:29%; bottom:auto; text-align:center; align-items:center; }
  .layout-media-top .hf-media { bottom:auto; height:55%; }
  .layout-media-top .hf-overlay { top:42%; }
  .layout-media-top .hf-copy { left:7.4%; right:7.4%; bottom:8%; }
  .layout-split-media-text .hf-media { inset:0; }
  .layout-split-media-text .hf-overlay { background:linear-gradient(90deg,rgba(5,9,18,.18) 0%,rgba(7,17,31,.82) 48%,rgba(7,17,31,.92) 100%); }
  .layout-split-media-text .hf-copy { left:48%; right:6%; top:16%; bottom:14%; justify-content:center; }
  @media (max-aspect-ratio: 11/10) {
    .layout-split-media-text .hf-media { inset:0 0 42% 0; }
    .layout-split-media-text .hf-overlay { background:linear-gradient(180deg,rgba(5,9,18,.12) 32%,rgba(7,17,31,.92) 56%); }
    .layout-split-media-text .hf-copy { left:7.4%; right:7.4%; top:52%; bottom:10%; justify-content:center; }
  }
  .layout-breaking-news .hf-copy { left:7.4%; right:7.4%; bottom:9%; background:rgba(8,12,22,.88); border-left:12px solid #ef4444; padding:5.5%; }
  .layout-breaking-news::before { content:"AGORA"; position:absolute; z-index:5; left:7.4%; top:8%; background:#ef4444; padding:.34em .7em; font-weight:900; letter-spacing:.12em; }
  .layout-closing-card .hf-media { background:radial-gradient(circle at 50% 35%,#164e63,#07111f 72%); }
  .layout-closing-card .hf-overlay { background:linear-gradient(135deg,rgba(56,189,248,.12),rgba(5,9,18,.85)); }
  .layout-closing-card .hf-copy { inset:18% 9%; justify-content:center; align-items:center; text-align:center; }
  .layout-closing-card .hf-cta { align-self:center; }
  .hf-caption { left:6%; right:6%; bottom:4%; z-index:8; padding:.32em .5em; border-radius:.35em; background:rgba(0,0,0,.78); color:#fff; text-align:center; font-weight:800; line-height:1.22; overflow-wrap:break-word; word-break:break-word; }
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

// A TIMELINE, E POR QUE ELA EXISTE.
//
// Este template animava tudo em CSS, e o vídeo saía com a primeira cena e mais
// nada — as outras existiam no HTML, com o tempo certo, e simplesmente não
// eram pintadas. A causa está no contrato do HyperFrames: "Timelines are
// paused and controlled by the runtime". O renderizador percorre o vídeo
// movendo uma timeline registrada em window.__timelines; a composição antiga
// ainda declarava data-no-timeline, que diz "não existe timeline para
// percorrer".
//
// Reproduzido com doze linhas de HTML: dois retângulos, um visível de 0 a 5s e
// outro de 5 a 10s. Em CSS, o segundo NUNCA aparecia na captura. Com a
// timeline registrada, os dois aparecem na hora certa. Qualquer elemento que
// comece invisível e deva surgir depois depende disto.
//
// Só as propriedades que o HyperFrames declara suportar entram aqui: opacity,
// x, y, scale, rotation, width, height, visibility.

/** Número seguro para dentro do script: sem NaN e sem notação científica. */
const num = (valor: number): string => (Number.isFinite(valor) ? valor.toFixed(3) : "0");

/**
 * Uma única fonte decide quando a composição acaba: a duração que a pessoa
 * ESCOLHEU. Antes a maior entre pedido, fala e última legenda vencia — pedir
 * 5 s com um roteiro de 20 s de fala virava um vídeo de 20 s. Agora quem se
 * adapta é a fala (a rota de TTS corta o texto para caber, ver
 * cf-shared/encaixeDaNarracao.ts) e o que passar do fim é descartado aqui.
 *
 * Os parâmetros de fala e legenda ficam na assinatura para quem já chama;
 * eles não alongam mais o vídeo.
 */
export function fitNarrationDuration(
  requestedSeconds: number,
  _narrationSeconds = 0,
  _timedCaptions: Array<{ inicio: number; fim: number }> = [],
): number {
  const requested = Math.max(2, Number(requestedSeconds) || 10);
  return Math.round(requested * 10) / 10;
}

/**
 * A duração que uma composição declara no elemento raiz (id="root"), ou 0.
 * O Studio usa para abrir projetos criados fora dele (MCP) com o tempo certo.
 */
export function duracaoDoHtml(html: string | undefined): number {
  const raiz = String(html || "").match(/<[^>]*\bid="root"[^>]*>/);
  const m = (raiz ? raiz[0] : "").match(/\bdata-duration="([\d.]+)"/);
  const n = m ? Number(m[1]) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Legendas que cabem no vídeo: blocos que começam depois do fim somem, e o
 * último que atravessa o fim é aparado para o fade de saída terminar dentro.
 */
export function legendasDentroDoTempo<T extends { texto: string; inicio: number; fim: number }>(
  legendas: T[],
  totalSegundos: number,
): T[] {
  const limite = Math.max(0, totalSegundos - 0.12);
  const saida: T[] = [];
  for (const c of legendas || []) {
    if (!c || !c.texto || !(c.fim > c.inicio)) continue;
    if (!Number.isFinite(c.inicio) || c.inicio >= limite - 0.2) continue;
    saida.push(c.fim > limite ? { ...c, fim: limite } : c);
  }
  return saida.slice(0, 200);
}

function sceneTweens(scene: TemplateSceneInput, timing: SceneTiming, width: number, ultima: boolean, design?: MotionDesign): string[] {
  const t = timing.transitionSeconds;
  const alvo = `"#hf-scene-${timing.index + 1}"`;
  const entrada = Math.max(0, timing.start);
  const linhas: string[] = [];

  const transicao = design?.transition || scene.transition || "crossfade";
  // O primeiro quadro é a capa do vídeo. Se começar invisível, plataformas e
  // aparelhos escolhem uma miniatura preta antes de o primeiro tween aparecer.
  if (timing.index === 0) {
    linhas.push(`tl.set(${alvo},{opacity:1},0);`);
  } else if (transicao === "slide") {
    linhas.push(`tl.fromTo(${alvo},{opacity:0,x:${num(width * 0.07)}},{opacity:1,x:0,duration:${num(t)},ease:"power2.out"},${num(entrada)});`);
  } else if (transicao === "zoom") {
    linhas.push(`tl.fromTo(${alvo},{opacity:0,scale:1.055},{opacity:1,scale:1,duration:${num(t)},ease:"power2.out"},${num(entrada)});`);
  } else {
    linhas.push(`tl.to(${alvo},{opacity:1,duration:${num(t)},ease:"power1.out"},${num(entrada)});`);
  }

  // A ÚLTIMA CENA NÃO SAI. Apagá-la no fim entrega os quadros finais em preto,
  // que é como um vídeo bom termina parecendo defeito.
  if (!ultima) {
    const saida = Math.max(entrada + t, timing.logicalEnd - t);
    linhas.push(`tl.to(${alvo},{opacity:0,duration:${num(t)},ease:"power1.in"},${num(saida)});`);
  }

  // O movimento de câmera é o que separa um vídeo de uma sequência de cartazes
  // parados. A tabela dos movimentos mora em movimentoDeCamera.ts — aqui só
  // traduzimos o par de/para para a linha do GSAP.
  //
  // COMPATIBILIDADE, e ela é literal: `motion` guarda tanto movimento de câmera
  // quanto animação de entrada do TEXTO ("slideUp", "fadeIn"…), porque era um
  // campo só antes de existir a lista de câmera.
  //
  // A reserva é `zoomIn`, e NÃO o Ken Burns, apesar de o Ken Burns ser o
  // movimento mais bonito dos dois. Motivo: antes desta mudança, tudo que não
  // fosse panLeft/panRight caía num zoom de 1.01 para 1.1 — que é exatamente o
  // que `zoomIn` faz. Escolher o Ken Burns aqui deixaria mais bonito e mudaria
  // o vídeo de TODO projeto já salvo, inclusive os que a pessoa já aprovou e
  // publicou. Um render que muda sozinho é defeito, mesmo quando melhora.
  const temMidia = !!mediaSegura(scene.mediaUrl);
  if (temMidia) {
    const midia = `"#hf-media-${timing.index + 1}"`;
    const dur = Math.max(0.5, timing.logicalEnd - timing.logicalStart + t);
    const pedido = design?.camera || scene.motion || "";
    const movimento: MovimentoDeCamera = ehMovimentoDeCamera(pedido) ? pedido : "zoomIn";
    // A altura acompanha a proporção do formato; o gerador só recebe a largura,
    // e um pan vertical precisa de uma altura para calcular o deslocamento.
    const { de, para, ease } = tweenDoMovimento(movimento, { width, height: Math.round(width * (16 / 9)) }, timing.index);
    const fator = design ? design.intensity / 60 : 1;
    const ajustar = (q: typeof de) => ({
      ...q, scale: q.scale === undefined ? undefined : 1 + (q.scale - 1) * fator,
      x: q.x === undefined ? undefined : q.x * fator,
      y: q.y === undefined ? undefined : q.y * fator,
      rotation: q.rotation === undefined ? undefined : q.rotation * fator,
    });
    const quadro = (q: typeof de) =>
      "{" +
      [
        q.scale !== undefined ? `scale:${num(q.scale)}` : "",
        q.x !== undefined ? `x:${num(q.x)}` : "",
        q.y !== undefined ? `y:${num(q.y)}` : "",
        q.rotation !== undefined ? `rotation:${num(q.rotation)}` : "",
      ]
        .filter(Boolean)
        .join(",") +
      "}";
    linhas.push(
      `tl.fromTo(${midia},${quadro(ajustar(de))},${quadro(ajustar(para)).slice(0, -1)},duration:${num(dur)},ease:"${ease}"},${num(entrada)});`,
    );
  }

  // A capa traz o título desde o quadro zero; as outras cenas preservam a animação.
  if (timing.index === 0) {
    linhas.push(`tl.set("#hf-copy-${timing.index + 1}",{opacity:1},0);`);
  }

  // O texto entra logo depois da cena, para não chegar junto com a transição.
  const copia = `"#hf-copy-${timing.index + 1}"`;
  const atraso = Math.min(Math.max(0, timing.logicalEnd - 0.2), timing.logicalStart + 0.12);
  const mov = design?.textAnimation || scene.motion || "fadeIn";
  const textDuration = design?.pace === "calm" ? 0.9 : design?.pace === "dynamic" ? 0.35 : 0.6;
  const de =
    mov === "slideUp" ? "{opacity:0,y:48}"
    : mov === "slideLeft" ? "{opacity:0,x:48}"
    : mov === "slideRight" ? "{opacity:0,x:-48}"
    : mov === "scaleIn" ? "{opacity:0,scale:0.94}"
    : "{opacity:0}";
  const para =
    mov === "slideUp" ? "{opacity:1,y:0"
    : mov === "slideLeft" || mov === "slideRight" ? "{opacity:1,x:0"
    : mov === "scaleIn" ? "{opacity:1,scale:1"
    : "{opacity:1";
  if (timing.index !== 0) {
    linhas.push(`tl.fromTo(${copia},${de},${para},duration:${num(Math.min(textDuration, Math.max(0.1, timing.logicalEnd - atraso)))},ease:"power2.out"},${num(atraso)});`);
  }

  return linhas;
}

/**
 * O script da timeline, com a rede de segurança embutida.
 *
 * Sem o GSAP disponível, TODAS as cenas ficariam invisíveis e o vídeo sairia
 * preto do começo ao fim — falha pior que a que estamos consertando. Por isso
 * o bloco de reserva revela a primeira cena e grita no console.
 */
function timelineScript(blocos: string[][], total: number): string {
  const tweens = blocos.flat().map((linha) => `    ${linha}`).join("\n");
  return `<script src="./gsap.min.js"></script>
    <script>
    (function () {
      if (typeof window.gsap === "undefined") {
        console.error("[PostMulti] GSAP não carregou; a composição vai sair sem timeline.");
        var primeira = document.querySelector(".hf-scene");
        if (primeira) primeira.style.opacity = "1";
        document.querySelectorAll(".hf-copy-anim").forEach(function (c) { c.style.opacity = "1"; });
        return;
      }
      var tl = gsap.timeline({ paused: true });
${tweens}
      tl.set({}, {}, ${num(total)});
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = tl;
    })();
    </script>`;
}

function renderMedia(scene: TemplateSceneInput, timing: SceneTiming) {
  const url = mediaSegura(scene.mediaUrl);
  const fit = scene.mediaFit === "contain" ? "contain" : "cover";
  if (!url) return `<div class="hf-media hf-media-fallback"></div>`;
  const safeUrl = escapeHtml(url);
  const style = `--hf-fit:${fit}`;
  const id = `hf-media-${timing.index + 1}`;
  if (scene.mediaType === "video") {
    return `<div class="hf-media"><video id="${id}" src="${safeUrl}" muted playsinline preload="auto" style="${style}"></video></div>`;
  }
  return `<div class="hf-media"><img id="${id}" src="${safeUrl}" alt="" style="${style}" /></div>`;
}

function renderScene(scene: TemplateSceneInput, timing: SceneTiming, width: number, track: number, design?: MotionDesign) {
  const headline = escapeHtml(scene.headline || "");
  const body = escapeHtml(scene.body || "");
  const brand = escapeHtml(scene.brand || "");
  const cta = escapeHtml(scene.cta || "");
  const logo = mediaSegura(scene.logoUrl);
  const scale = width / 1080;
  const layout = SCENE_LAYOUTS.some((item) => item.id === scene.layout) ? scene.layout : "media-fullscreen";
  const baseHeadline = headline.length > 75 ? 60 : headline.length > 48 ? 72 : 88;
  const layoutFactor = layout === "split-media-text" ? 0.82 : 1;
  const headlineSize = Math.round(baseHeadline * layoutFactor * scale * (design?.titleScale ?? 1));
  const bodySize = Math.round((layout === "split-media-text" ? 36 : 42) * scale);
  const brandSize = Math.round(28 * scale);

  return `<section
        id="hf-scene-${timing.index + 1}"
        class="clip hf-scene layout-${layout}"
        data-scene-role="${timing.role}"
        data-scene-logical-start="${timing.logicalStart}"
        data-scene-logical-end="${timing.logicalEnd}"
        data-start="${timing.start}"
        data-duration="${timing.duration}"
        data-track-index="${track}"
      >
        ${renderMedia(scene, timing)}
        ${scene.overlay === false ? "" : '<div class="hf-overlay"></div>'}
        ${
          logo
            ? `<img class="hf-logo" src="${escapeHtml(logo)}" alt="" style="top:6%;right:6%;width:${Math.round(150 * scale)}px;height:${Math.round(90 * scale)}px" />`
            : ""
        }
        <div id="hf-copy-${timing.index + 1}" class="hf-copy hf-copy-anim">
          ${brand ? `<div class="hf-brand" style="font-size:${brandSize}px">${brand}</div>` : ""}
          ${headline ? `<div class="hf-headline" style="font-size:${headlineSize}px">${headline}</div>` : ""}
          ${body ? `<div class="hf-body" style="font-size:${bodySize}px">${body}</div>` : ""}
          ${cta ? `<div class="hf-cta" style="font-size:${Math.round(36 * scale)}px">${cta}</div>` : ""}
        </div>
      </section>`;
}

export function buildComposition(templateId: string, entrada: TemplateInput): string {
  const design = entrada.motionDesign ? normalizeMotionDesign(entrada.motionDesign) : undefined;
  const width = Math.max(2, Math.round(entrada.width));
  const height = Math.max(2, Math.round(entrada.height));
  const supplied = entrada.scenes?.filter(Boolean).slice(0, 10) || [];
  const scenes = supplied.length >= 1 ? supplied : defaultScenes(templateId, entrada);
  const total = fitNarrationDuration(
    entrada.durationSeconds,
    entrada.narrationSeconds,
    entrada.timedCaptions || [],
  );
  const timeline = buildAdaptiveTimeline(total, scenes.length, entrada.equalSceneTiming);
  const blocks = timeline.map((timing, index) => renderScene(scenes[index] || {}, timing, width, index * 10, design));
  const tweens = timeline.map((timing, index) =>
    sceneTweens(scenes[index] || {}, timing, width, index === timeline.length - 1, design),
  );
  const legendaTweens: string[] = [];
  const narration = mediaSegura(entrada.narrationUrl);
  const music = mediaSegura(entrada.musicUrl);
  // O HyperFrames cuida apenas dos quadros. A versão fixada do motor falha
  // ao codificar vídeo+<audio>; por isso as faixas vão num manifesto e o
  // Container faz o mux AAC com FFmpeg depois da captura visual.
  const audioTracks: Array<{
    src: string;
    start: number;
    duration: number;
    volume: number;
    kind: "narration" | "music" | "media";
    loop?: boolean;
  }> = [];

  if (narration) audioTracks.push({ src: narration, start: 0, duration: total, volume: 1, kind: "narration" });
  if (music) audioTracks.push({ src: music, start: 0, duration: total, volume: 0.18, kind: "music", loop: true });
  for (const [index, scene] of scenes.entries()) {
    const source = scene.includeMediaAudio && scene.mediaType === "video" ? mediaSegura(scene.mediaUrl) : null;
    if (!source) continue;
    const timing = timeline[index];
    audioTracks.push({
      src: source,
      start: timing.logicalStart,
      duration: timing.logicalEnd - timing.logicalStart,
      volume: 1,
      kind: "media",
    });
  }
  // Em script JSON, '<' precisa ser escapado para uma URL/texto nunca encerrar
  // a tag antes de o Container ler o manifesto.
  const audioManifest = JSON.stringify(audioTracks).replace(/</g, "\\u003c");

  /**
   * A legenda é o texto que MAIS importa no feed: o vídeo toca sem som, e é
   * por ela que a pessoa acompanha a fala. Ainda assim ela era a menor coisa
   * na tela — 36px contra 96px do título, ou seja 3,3% da largura.
   *
   * Num 1080 de largura exibido num celular de ~390px, 3,3% viram cerca de
   * treze pixels: legível parado, cansativo em movimento. Cinco por cento é o
   * piso usual de legenda gravada em vídeo vertical, e mantém duas linhas
   * dentro da caixa (que já tem 8% de margem de cada lado) para as frases
   * curtas que a narração gera.
   *
   * Escala pela largura, como o resto do texto: 9:16, 4:5 e 1:1 têm todos 1080
   * de largura, então o valor não muda entre formatos — o que muda é quanto da
   * tela do celular o vídeo ocupa, e isso é escolha de proporção, não daqui.
   */
  const tamanhoLegenda = Math.round(54 * (width / 1080));
  const cronometradas = legendasDentroDoTempo(entrada.timedCaptions || [], total);

  if (cronometradas.length > 0) {
    // UM ELEMENTO POR BLOCO, cada um revelado pela timeline no segundo em que
    // a voz chega nele. Um único elemento trocando de texto não funcionaria: o
    // renderizador percorre o vídeo saltando no tempo, e não executando a
    // página do começo ao fim — texto trocado por script ficaria no estado do
    // último salto.
    cronometradas.forEach((bloco, i) => {
      blocks.push(
        `<div id="hf-legenda-${i + 1}" class="clip hf-caption hf-legenda-anim" data-start="${bloco.inicio}" data-duration="${Math.max(0.2, bloco.fim - bloco.inicio)}" data-track-index="${50 + i}" style="font-size:${tamanhoLegenda}px">${escapeHtml(bloco.texto)}</div>`,
      );
      const fim = Math.max(bloco.inicio + 0.2, bloco.fim);
      legendaTweens.push(`tl.to("#hf-legenda-${i + 1}",{opacity:1,duration:0.12},${num(bloco.inicio)});`);
      legendaTweens.push(`tl.to("#hf-legenda-${i + 1}",{opacity:0,duration:0.12},${num(fim)});`);
    });
  } else {
    const captions = escapeHtml(entrada.captions || "");
    if (captions) {
      const main = timeline[1];
      blocks.push(
        `<div id="hf-captions" class="clip hf-caption" data-start="${main.logicalStart}" data-duration="${main.logicalEnd - main.logicalStart}" data-track-index="50" style="font-size:${tamanhoLegenda}px">${captions}</div>`,
      );
    }
  }

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <style>
      html, body { width: ${width}px; height: ${height}px; }
      ${CSS_BASE}
      ${design ? motionDesignCss(design) : ""}
    </style>
  </head>
  <body>
    <div
      id="root"
      data-composition-id="main"
      data-start="0"
      data-duration="${total}"
      data-width="${width}"
      data-height="${height}"
      data-fps="30"
      data-template="${escapeHtml(templateId)}"
      data-scene-count="${scenes.length}"
    >
      ${blocks.join("\n      ")}
      <script id="hf-audio-tracks" type="application/json">${audioManifest}</script>
    </div>
    ${timelineScript([...tweens, legendaTweens], total)}
  </body>
</html>`;
}

