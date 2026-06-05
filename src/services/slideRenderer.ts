import html2canvas from "html2canvas";
import { supabase } from "@/integrations/supabase/client";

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
 * Render a slide AND upload it to the public `carousel-slides` bucket so the
 * publishing flow (Zernio/Late → Instagram/Facebook) can fetch it via HTTPS.
 * Falls back to the raw dataURL when the user isn't authenticated.
 */
export async function renderAndUploadSlide(
  html: string,
  index: number,
  width = 1080,
  height = 1080,
): Promise<string> {
  const dataUrl = await renderSlideHtmlToDataUrl(html, width, height);
  const blob = dataUrlToBlob(dataUrl);

  const { data: userData } = await supabase.auth.getUser();
  const userId = userData?.user?.id;
  if (!userId) return dataUrl;

  const path = `${userId}/${Date.now()}-${index}.png`;
  const { error } = await supabase.storage
    .from("carousel-slides")
    .upload(path, blob, { contentType: "image/png", upsert: true });

  if (error) {
    console.error("[slideRenderer] upload failed, using dataURL", error);
    return dataUrl;
  }

  const { data } = supabase.storage.from("carousel-slides").getPublicUrl(path);
  return data.publicUrl;
}

