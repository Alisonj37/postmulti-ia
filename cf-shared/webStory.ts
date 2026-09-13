export interface WebStorySlide {
  id: string;
  title: string;
  text: string;
  imageUrl?: string;
  bgColor: string;
}

export interface WebStoryRecord {
  id: string;
  siteId: string;
  sourcePostId: number;
  title: string;
  url: string;
  slideCount: number;
  status: "published";
  createdAt: string;
}

export const WEB_STORY_RECORDS_KEY = "content_studio:web_stories:v1";
export const PUBLIC_WEB_STORY_PREFIX = "public:web_story:v1:";
export const MEDIA_KITS_KEY = "content_studio:media_kits:v1";
export const MIN_STORY_SLIDES = 8;
export const MAX_STORY_SLIDES = 15;

function textOnly(value: unknown, max: number): string {
  return String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function color(value: unknown, fallback: string): string {
  const candidate = String(value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(candidate) ? candidate : fallback;
}

function safeImage(value: unknown): string | undefined {
  const candidate = String(value || "").trim();
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function normalizeWebStorySlides(value: unknown, fallbackTitle = "Web Story"): WebStorySlide[] {
  const input = Array.isArray(value) ? value : [];
  const colors = ["#172554", "#3b0764", "#0f766e", "#7c2d12", "#312e81", "#164e63", "#4c1d95", "#134e4a"];
  return input.slice(0, MAX_STORY_SLIDES).map((raw, index) => {
    const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    return {
      id: "p" + (index + 1),
      title: textOnly(item.title || item.titulo || (index === 0 ? fallbackTitle : "Ponto " + (index + 1)), 80),
      text: textOnly(item.text || item.texto || item.description || "", 220),
      imageUrl: safeImage(item.imageUrl || item.image_url || item.imagem),
      bgColor: color(item.bgColor || item.bg_color, colors[index % colors.length]),
    };
  }).filter((slide) => slide.title && slide.text);
}

export function parseWebStorySlides(raw: string, fallbackTitle = "Web Story"): WebStorySlide[] {
  const clean = String(raw || "").replace(/^\`\`\`(?:json)?\s*/i, "").replace(/\`\`\`\s*$/i, "").trim();
  const start = clean.indexOf("[");
  const end = clean.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  try { return normalizeWebStorySlides(JSON.parse(clean.slice(start, end + 1)), fallbackTitle); } catch { return []; }
}

export function fallbackWebStorySlides(title: string, html: string, count = 10): WebStorySlide[] {
  const text = textOnly(html, 12000);
  const sentences = text.split(/(?<=[.!?])\s+/).map((item) => item.trim()).filter((item) => item.length > 20);
  const source = sentences.length ? sentences : [text || title];
  return normalizeWebStorySlides(Array.from({ length: Math.max(MIN_STORY_SLIDES, Math.min(count, MAX_STORY_SLIDES)) }, (_, index) => ({
    title: index === 0 ? title : index === count - 1 ? "Leia o artigo completo" : textOnly(source[index % source.length], 70),
    text: index === count - 1 ? "Acesse o artigo original para ver detalhes, exemplos e próximos passos." : source[index % source.length],
  })), title);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function buildWebStoryHtml(input: {
  title: string;
  publisher: string;
  storyUrl: string;
  sourceUrl: string;
  posterUrl: string;
  logoUrl: string;
  slides: WebStorySlide[];
}): string {
  const title = escapeHtml(textOnly(input.title, 120));
  const publisher = escapeHtml(textOnly(input.publisher, 80) || "PostMulti IA");
  const storyUrl = escapeHtml(input.storyUrl);
  const sourceUrl = escapeHtml(input.sourceUrl);
  const poster = escapeHtml(safeImage(input.posterUrl) || safeImage(input.logoUrl) || "");
  const logo = escapeHtml(safeImage(input.logoUrl) || safeImage(input.posterUrl) || "");
  const slides = normalizeWebStorySlides(input.slides, title);
  const pages = slides.map((slide, index) => {
    const image = slide.imageUrl
      ? '<amp-story-grid-layer template="fill"><amp-img src="' + escapeHtml(slide.imageUrl) + '" width="720" height="1280" layout="responsive" object-fit="cover" alt="' + escapeHtml(slide.title) + '"></amp-img><div class="shade"></div></amp-story-grid-layer>'
      : '<amp-story-grid-layer template="fill"><div class="flat" style="background:' + slide.bgColor + '"></div></amp-story-grid-layer>';
    const cta = index === slides.length - 1
      ? '<amp-story-page-outlink layout="nodisplay"><a href="' + sourceUrl + '">Leia o artigo completo</a></amp-story-page-outlink>'
      : "";
    return '<amp-story-page id="' + slide.id + '" auto-advance-after="7s">' + image + '<amp-story-grid-layer template="vertical" class="copy"><h1>' + escapeHtml(slide.title) + '</h1><p>' + escapeHtml(slide.text) + '</p></amp-story-grid-layer>' + cta + '</amp-story-page>';
  }).join("\n");

  return [
    "<!doctype html>",
    '<html amp lang="pt-BR">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,minimum-scale=1,initial-scale=1">',
    "<title>" + title + "</title>",
    '<link rel="canonical" href="' + storyUrl + '">',
    '<script async src="https://cdn.ampproject.org/v0.js"></script>',
    '<script async custom-element="amp-story" src="https://cdn.ampproject.org/v0/amp-story-1.0.js"></script>',
    '<style amp-boilerplate>body{-webkit-animation:-amp-start 8s steps(1,end) 0s 1 normal both;animation:-amp-start 8s steps(1,end) 0s 1 normal both}@-webkit-keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}@keyframes -amp-start{from{visibility:hidden}to{visibility:visible}}</style><noscript><style amp-boilerplate>body{-webkit-animation:none;animation:none}</style></noscript>',
    '<style amp-custom>amp-story{font-family:Arial,sans-serif;color:#fff}.copy{padding:64px 38px;justify-content:end}.copy h1{font-size:2.2em;line-height:1.05;margin:0 0 18px}.copy p{font-size:1.15em;line-height:1.45;margin:0 0 40px}.flat{width:100%;height:100%}.shade{position:absolute;inset:0;background:linear-gradient(transparent,rgba(0,0,0,.82))}</style>',
    "</head>",
    "<body>",
    '<amp-story standalone title="' + title + '" publisher="' + publisher + '" publisher-logo-src="' + logo + '" poster-portrait-src="' + poster + '">',
    pages,
    "</amp-story>",
    "</body>",
    "</html>",
  ].join("\n");
}

export function validateWebStoryHtml(html: string, slideCount: number): string[] {
  const issues: string[] = [];
  if (slideCount < MIN_STORY_SLIDES) issues.push("A Web Story precisa de pelo menos " + MIN_STORY_SLIDES + " slides.");
  if (!/<html amp\b/i.test(html)) issues.push("Documento AMP ausente.");
  if (!/<amp-story\b/i.test(html)) issues.push("Componente amp-story ausente.");
  if (!/publisher-logo-src="https:\/\//i.test(html)) issues.push("Logo HTTPS ausente.");
  if (!/poster-portrait-src="https:\/\//i.test(html)) issues.push("Capa vertical HTTPS ausente.");
  if ((html.match(/<amp-story-page\b/gi) || []).length !== slideCount) issues.push("Quantidade de páginas inconsistente.");
  return issues;
}
