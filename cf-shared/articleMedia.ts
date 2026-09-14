export interface BodyImageInsertion {
  heading: string;
  url: string;
  alt: string;
}

function cleanText(value: string): string {
  return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

export function articleH2Headings(html: string, max = 5): string[] {
  const headings = [...String(html || "").matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)]
    .map((match) => cleanText(match[1]))
    .filter((heading) => heading.length >= 3);
  return [...new Set(headings)].slice(0, Math.max(0, Math.min(5, max)));
}

export function bodyImagePrompt(articleTitle: string, heading: string): string {
  return [
    "Editorial documentary image for a professional article.",
    "Article: " + cleanText(articleTitle),
    "Section: " + cleanText(heading),
    "Photorealistic or polished editorial illustration, concrete subject, natural composition, useful visual context.",
    "No text, no letters, no logos, no watermark, no UI screenshot, no generic abstract background.",
  ].join(" ");
}

export function injectBodyImages(html: string, images: BodyImageInsertion[]): string {
  let output = String(html || "");
  for (const image of images.slice(0, 5)) {
    if (!/^https:\/\//i.test(image.url)) continue;
    const target = articleH2Headings(output, 20).find((heading) => heading === cleanText(image.heading));
    if (!target) continue;
    const figure = '<figure class="pmia-context-image"><img src="' + escapeHtml(image.url) + '" alt="' + escapeHtml(image.alt) + '" loading="lazy" decoding="async"><figcaption>' + escapeHtml(image.alt) + "</figcaption></figure>";
    const escaped = image.heading.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
    const pattern = new RegExp("(<h2\\b[^>]*>\\s*" + escaped + "\\s*</h2>)", "i");
    output = output.replace(pattern, "$1\n" + figure);
  }
  return output;
}

export function articleNarrationChunks(title: string, html: string, maxChars = 3500, maxChunks = 6): string[] {
  const text = cleanText(html);
  const source = [cleanText(title), text].filter(Boolean).join(". ");
  if (!source) return [];
  const limit = Math.max(500, Math.min(3900, maxChars));
  const chunks: string[] = [];
  let remaining = source;
  while (remaining && chunks.length < maxChunks) {
    if (remaining.length <= limit) {
      chunks.push(remaining);
      break;
    }
    const slice = remaining.slice(0, limit);
    const cut = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("? "), slice.lastIndexOf("! "), slice.lastIndexOf(" "));
    const at = cut > limit * 0.55 ? cut + 1 : limit;
    chunks.push(remaining.slice(0, at).trim());
    remaining = remaining.slice(at).trim();
  }
  return chunks;
}

export function injectAudioPlaylist(html: string, urls: string[], title: string): string {
  const safe = urls.filter((url) => /^https:\/\//i.test(url)).slice(0, 6);
  if (!safe.length) return html;
  const players = safe.map((url, index) =>
    '<div class="pmia-audio-part"><span>Parte ' + (index + 1) + " de " + safe.length + '</span><audio controls preload="metadata" src="' + escapeHtml(url) + '"></audio></div>',
  ).join("");
  const block = '<section class="pmia-article-audio" aria-label="Artigo em áudio"><h2>Ouça este artigo</h2><p>' + escapeHtml(title) + "</p>" + players + "</section>";
  return block + "\n" + String(html || "");
}
