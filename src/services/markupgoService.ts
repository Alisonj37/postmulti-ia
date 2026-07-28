import { getApiKey as fetchApiKey } from "./apiKeyService";
import {
  MARKUPGO_TEMPLATE_KEY_NAMES,
  buildTemplateContext,
  resolveTemplateIds,
  SLIDE_KINDS,
  type SlideKind,
  type TemplateSlideOptions,
} from "../../cf-shared/markupgoTemplates";

const BASE_URL = "https://api.markupgo.com/api/v1";

let cachedMarkupGoKey: string | null = null;

async function loadApiKey(): Promise<string | undefined> {
  const key = await fetchApiKey("markupgo", "VITE_MARKUPGO_API_KEY");
  cachedMarkupGoKey = key;
  return key ?? undefined;
}

async function headers(): Promise<Record<string, string>> {
  const key = await loadApiKey();
  if (!key) throw new Error("MarkupGo API key não configurada. Vá em Configurações.");
  return {
    "Content-Type": "application/json",
    "x-api-key": key,
  };
}

export async function isMarkupGoConfigured(): Promise<boolean> {
  const key = await loadApiKey();
  return !!key;
}

// ---------- Cover formats ----------

export interface CoverFormat {
  id: string;
  label: string;
  width: number;
  height: number;
  icon: string;
}

export const COVER_FORMATS: CoverFormat[] = [
  { id: "feed", label: "Feed (1080×1080)", width: 1080, height: 1080, icon: "📸" },
  { id: "story", label: "Story (1080×1920)", width: 1080, height: 1920, icon: "📱" },
  { id: "youtube", label: "YouTube Thumb (1280×720)", width: 1280, height: 720, icon: "🎬" },
];

// ---------- Cover templates ----------

export interface CoverTemplate {
  id: string;
  name: string;
  preview: string;
  buildHtml: (title: string, subtitle: string) => string;
}

const gradientBg = (colors: string, title: string, subtitle: string) => `
<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;background:linear-gradient(135deg,${colors});padding:60px;box-sizing:border-box;font-family:'Inter',system-ui,sans-serif;">
  <h1 style="color:#fff;font-size:64px;font-weight:900;text-align:center;line-height:1.15;margin:0;text-shadow:0 4px 20px rgba(0,0,0,0.3);">${title}</h1>
  <p style="color:rgba(255,255,255,0.85);font-size:28px;font-weight:400;text-align:center;margin-top:24px;">${subtitle}</p>
</div>`;

export const COVER_TEMPLATES: CoverTemplate[] = [
  {
    id: "cyber",
    name: "Cyber Neon",
    preview: "🌐",
    buildHtml: (title, subtitle) => gradientBg("#0b0d14,#00c8ff,#0b0d14", title, subtitle),
  },
  {
    id: "sunset",
    name: "Sunset Glow",
    preview: "🌅",
    buildHtml: (title, subtitle) => gradientBg("#ff6a00,#ee0979", title, subtitle),
  },
  {
    id: "ocean",
    name: "Ocean Deep",
    preview: "🌊",
    buildHtml: (title, subtitle) => gradientBg("#667eea,#764ba2", title, subtitle),
  },
  {
    id: "forest",
    name: "Forest Dark",
    preview: "🌲",
    buildHtml: (title, subtitle) => gradientBg("#0f2027,#203a43,#2c5364", title, subtitle),
  },
  {
    id: "fire",
    name: "Fire Bold",
    preview: "🔥",
    buildHtml: (title, subtitle) => gradientBg("#f12711,#f5af19", title, subtitle),
  },
  {
    id: "minimal",
    name: "Minimal Dark",
    preview: "🖤",
    buildHtml: (title, subtitle) => `
<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#0b0d14;padding:60px;box-sizing:border-box;font-family:'Inter',system-ui,sans-serif;">
  <div style="border:2px solid #00c8ff;border-radius:16px;padding:48px;text-align:center;">
    <h1 style="color:#fff;font-size:56px;font-weight:900;margin:0;">${title}</h1>
    <p style="color:#00c8ff;font-size:24px;margin-top:16px;">${subtitle}</p>
  </div>
</div>`,
  },
];

// ---------- Generate cover from HTML ----------

export interface GeneratedCover {
  url: string;
  format: string;
  width: number;
  height: number;
}

export async function generateCover(
  html: string,
  format: CoverFormat
): Promise<GeneratedCover> {
  const res = await fetch(`${BASE_URL}/image`, {
    method: "POST",
    headers: await headers(),
    body: JSON.stringify({
      source: {
        type: "html",
        data: html,
      },
      options: {
        properties: {
          format: "png",
          quality: 90,
          width: format.width,
          height: format.height,
          clip: true,
        },
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`MarkupGo erro: ${res.status} – ${text}`);
  }

  const task = await res.json();
  return {
    url: task.url,
    format: task.format,
    width: task.width,
    height: task.height,
  };
}

/**
 * Render a slide HTML into a hosted PNG (public URL) — used by the carousel
 * builder so each slide can be published (Zernio/Instagram need a public URL).
 */
export async function renderHtmlToImageUrl(
  html: string,
  width = 1080,
  height = 1080
): Promise<string> {
  const res = await fetch(`${BASE_URL}/image`, {
    method: "POST",
    headers: await headers(),
    body: JSON.stringify({
      source: { type: "html", data: html },
      options: { properties: { format: "png", quality: 90, width, height, clip: true } },
    }),
  });
  if (!res.ok) {
    throw new Error(`MarkupGo erro: ${res.status} – ${await res.text()}`);
  }
  const task = await res.json();
  if (!task.url) throw new Error("MarkupGo não retornou a URL da imagem");
  return task.url;
}

// ---------- Templates hospedados (capa / conteúdo / CTA) ----------

/**
 * IDs em uso agora: o que estiver salvo em Configurações vence; senão, os
 * padrões do módulo compartilhado.
 */
export async function getMarkupGoTemplateIds(): Promise<Record<SlideKind, string>> {
  const entries = await Promise.all(
    SLIDE_KINDS.map(async (kind) => [kind, await fetchApiKey(MARKUPGO_TEMPLATE_KEY_NAMES[kind])] as const),
  );
  return resolveTemplateIds(Object.fromEntries(entries) as Partial<Record<SlideKind, string | null>>);
}

/**
 * Renderiza um slide com o template hospedado correspondente ao seu papel e
 * devolve a URL pública da imagem — pronta para publicar.
 *
 * Sem width/height: o tamanho vem do próprio template, como desenhado.
 */
export async function renderTemplateSlide(opts: TemplateSlideOptions): Promise<string> {
  const ids = await getMarkupGoTemplateIds();
  const templateId = ids[opts.type];
  if (!templateId) throw new Error(`Nenhum template MarkupGo configurado para "${opts.type}".`);

  const res = await fetch(`${BASE_URL}/image`, {
    method: "POST",
    headers: await headers(),
    body: JSON.stringify({
      source: { type: "template", data: { id: templateId, context: buildTemplateContext(opts) } },
    }),
  });
  if (!res.ok) {
    throw new Error(`MarkupGo template ${templateId} erro: ${res.status} – ${await res.text()}`);
  }
  const data = await res.json();
  if (!data.url) throw new Error(`MarkupGo não retornou a URL da imagem (template ${templateId})`);
  return data.url as string;
}

// ---------- Generate cover from template ----------

async function getTemplateId(): Promise<string | undefined> {
  return await fetchApiKey("markupgo_template", "VITE_MARKUPGO_TEMPLATE_FEED") ?? undefined;
}

export async function generateCoverFromTemplate(
  title: string,
  subtitle: string
): Promise<string> {
  const templateId = await getTemplateId();
  if (!templateId) throw new Error("Template ID do MarkupGo não configurado.");

  const res = await fetch(`${BASE_URL}/image`, {
    method: "POST",
    headers: await headers(),
    body: JSON.stringify({
      source: {
        type: "template",
        data: {
          id: templateId,
          context: { title, subtitle },
        },
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`MarkupGo template erro: ${res.status} – ${text}`);
  }

  const data = await res.json();
  return data.url;
}

// ---------- Image transformation (resize existing images) ----------

export function getTransformedUrl(
  originalUrl: string,
  width: number,
  height: number
): string {
  // MarkupGo files can be transformed with query params
  if (originalUrl.includes("files.markupgo.com")) {
    const url = new URL(originalUrl);
    url.searchParams.set("width", String(width));
    url.searchParams.set("height", String(height));
    url.searchParams.set("fit", "cover");
    return url.toString();
  }
  return originalUrl;
}

// ---------- Generate all format variants ----------

export async function generateAllFormats(
  html: string
): Promise<GeneratedCover[]> {
  const results = await Promise.all(
    COVER_FORMATS.map((fmt) => generateCover(html, fmt))
  );
  return results;
}
