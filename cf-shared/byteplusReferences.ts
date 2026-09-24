import { mediaSegura } from "./hyperframesTemplates";

/**
 * Seedream: lista de imagens. Seedance em modo "quadro inicial": uma imagem só.
 * Seedance 2.x em modo "referência": até 9 fotos oficiais do elenco, que o
 * modelo usa como identidade — não como primeiro quadro.
 */
export type BytePlusVideoRole = "first_frame" | "reference_image";
export const MAX_VIDEO_REFERENCE_IMAGES = 9;
export const MAX_VIDEO_REFERENCE_AUDIOS = 3;

function validarUrl(value: string, erro: string) {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error(erro); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || value.length > 2048 || !mediaSegura(value)) throw new Error(erro);
}

export function byteplusReferences(value: unknown, kind: "image" | "video", role: BytePlusVideoRole = "first_frame"): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) throw new Error("imageUrls deve ser uma lista de URLs HTTPS.");
  const urls = [...new Set(value as string[])];
  const limit = kind === "image" ? 10 : role === "reference_image" ? MAX_VIDEO_REFERENCE_IMAGES : 1;
  if (urls.length > limit) throw new Error(kind === "image"
    ? "Use no máximo 10 imagens de referência por cena."
    : role === "reference_image"
      ? `O Seedance 2.x aceita no máximo ${MAX_VIDEO_REFERENCE_IMAGES} imagens de referência.`
      : "Seedance 1.x aceita um quadro inicial. Combine as referências em uma imagem de cena no Seedream antes de animar.");
  for (const url of urls) validarUrl(url, "Referência inválida: use uma URL HTTPS pública sem credenciais.");
  return urls;
}

/** Áudios de referência de voz (Seedance 2.x). Só valem junto com imagens de referência. */
export function byteplusAudioReferences(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) throw new Error("audioUrls deve ser uma lista de URLs HTTPS.");
  const urls = [...new Set(value as string[])];
  if (urls.length > MAX_VIDEO_REFERENCE_AUDIOS) throw new Error(`Use no máximo ${MAX_VIDEO_REFERENCE_AUDIOS} áudios de referência de voz.`);
  for (const url of urls) validarUrl(url, "Áudio de referência inválido: use uma URL HTTPS pública sem credenciais.");
  return urls;
}
