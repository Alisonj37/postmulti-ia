import { mediaSegura } from "./hyperframesTemplates";
// Seedream: image array. Seedance 1.x: a single first frame, not arbitrary identity images.
export function byteplusReferences(value: unknown, kind: "image" | "video"): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) throw new Error("imageUrls deve ser uma lista de URLs HTTPS.");
  const urls = [...new Set(value as string[])];
  const limit = kind === "image" ? 10 : 1;
  if (urls.length > limit) throw new Error(kind === "video"
    ? "Seedance 1.x aceita um quadro inicial. Combine as referências em uma imagem de cena no Seedream antes de animar."
    : "Use no máximo 10 imagens de referência por cena.");
  for (const value of urls) {
    let parsed: URL;
    try { parsed = new URL(value); } catch { throw new Error("Referência inválida: use uma URL HTTPS."); }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || value.length > 2048 || !mediaSegura(value)) throw new Error("Referência inválida: use uma URL HTTPS pública sem credenciais.");
  }
  return urls;
}
