import html2canvas from "html2canvas";
import { isMarkupGoConfigured, renderHtmlToImageUrl } from "./markupgoService";

/**
 * Render a full HTML string (a 100%×100% slide) into a PNG data URL using
 * an offscreen, fixed-size container. Pure browser — no external API.
 */
export async function renderSlideHtmlToDataUrl(
  html: string,
  width = 1080,
  height = 1080,
): Promise<string> {
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;overflow:hidden;pointer-events:none;z-index:-1;`;
  host.innerHTML = html;
  document.body.appendChild(host);

  // Give browser a tick to layout + load fonts/images
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  try {
    if (document.fonts?.ready) await document.fonts.ready;
  } catch {
    /* ignore */
  }

  try {
    const canvas = await html2canvas(host, {
      width,
      height,
      backgroundColor: null,
      useCORS: true,
      allowTaint: false,
      scale: 1,
      logging: false,
    });
    return canvas.toDataURL("image/png", 0.95);
  } finally {
    host.remove();
  }
}

/** Convert a dataURL to a Blob (used for upload + downloads). */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, b64] = dataUrl.split(",");
  const mime = /data:(.*?);base64/.exec(meta)?.[1] ?? "image/png";
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export function dataUrlToBlobUrl(dataUrl: string): string {
  return URL.createObjectURL(dataUrlToBlob(dataUrl));
}

/**
 * Render a slide into a hosted public image URL so the publishing flow
 * (Zernio → Instagram/Facebook) can fetch it via HTTPS. Uses MarkupGo to
 * render + host the slide. Falls back to a local dataURL (usable for
 * preview/download, but not for publishing) when MarkupGo isn't configured.
 */
export async function renderAndUploadSlide(
  html: string,
  index: number,
  width = 1080,
  height = 1080,
): Promise<string> {
  void index;
  if (await isMarkupGoConfigured()) {
    try {
      return await renderHtmlToImageUrl(html, width, height);
    } catch (e) {
      console.error("[slideRenderer] MarkupGo falhou, usando render local", e);
    }
  }
  // Fallback: local render (data URL) — funciona para baixar/pré-visualizar,
  // mas não pode ser publicado (redes precisam de uma URL pública).
  return await renderSlideHtmlToDataUrl(html, width, height);
}

