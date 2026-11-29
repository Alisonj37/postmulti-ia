// Detecção confiável de tipo de mídia (vídeo, imagem, áudio) para arquivos
// escolhidos na galeria de tablets e celulares (Android/Samsung/Xiaomi/iPadOS).
//
// Em muitos tablets Android e navegadores móveis, vídeos vindos da Galeria ou
// do Google Fotos chegam com `file.type === ""` ou `"application/octet-stream"`,
// e às vezes até sem extensão no nome (ex.: "1000045123"). Conferir extensão
// e, se ainda faltar, os primeiros 16 bytes (magic bytes) evita que o vídeo
// seja barrado ou tratado como imagem.

const EXT_TO_MIME: Record<string, string> = {
  // Vídeo
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  qt: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  "3gp": "video/3gpp",
  "3g2": "video/3gpp2",
  avi: "video/x-msvideo",
  mpeg: "video/mpeg",
  mpg: "video/mpeg",
  ts: "video/mp2t",
  // Imagem
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  // Áudio
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
};

const VALID_MEDIA_MIME = /^(video|image|audio)\//i;

export function mimeFromExtension(fileName?: string | null): string {
  if (!fileName) return "";
  const match = /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(fileName.trim());
  if (!match) return "";
  return EXT_TO_MIME[match[1].toLowerCase()] || "";
}

export function resolveFileMimeSync(file: { type?: string | null; name?: string | null } | null | undefined): string {
  if (!file) return "";
  const declared = (file.type || "").split(";")[0].trim().toLowerCase();
  if (VALID_MEDIA_MIME.test(declared)) return declared;
  return mimeFromExtension(file.name);
}

export function isVideoFile(file: { type?: string | null; name?: string | null } | null | undefined): boolean {
  return resolveFileMimeSync(file).startsWith("video/");
}

export function isAudioFile(file: { type?: string | null; name?: string | null } | null | undefined): boolean {
  return resolveFileMimeSync(file).startsWith("audio/");
}

function asciiAt(bytes: Uint8Array, start: number, len: number): string {
  let out = "";
  for (let i = start; i < start + len && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

export function sniffMimeFromHeader(bytes: Uint8Array): string {
  if (bytes.length < 4) return "";

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  // GIF: GIF8
  if (asciiAt(bytes, 0, 4) === "GIF8") return "image/gif";
  // WebM / Matroska (EBML): 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "video/webm";
  // OGG
  if (asciiAt(bytes, 0, 4) === "OggS") return "audio/ogg";
  // FLAC
  if (asciiAt(bytes, 0, 4) === "fLaC") return "audio/flac";
  // MP3 (ID3 tag or MPEG frame sync)
  if (asciiAt(bytes, 0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return "audio/mpeg";

  // RIFF container: WEBP / AVI / WAVE
  if (bytes.length >= 12 && asciiAt(bytes, 0, 4) === "RIFF") {
    const form = asciiAt(bytes, 8, 4);
    if (form === "WEBP") return "image/webp";
    if (form === "AVI ") return "video/x-msvideo";
    if (form === "WAVE") return "audio/wav";
  }

  // ISO Base Media File Format (MP4 / MOV / 3GP / M4A / HEIC / AVIF): "ftyp" at offset 4
  if (bytes.length >= 12 && asciiAt(bytes, 4, 4) === "ftyp") {
    const brand = asciiAt(bytes, 8, 4).toLowerCase();
    if (brand === "qt  ") return "video/quicktime";
    if (brand === "m4a ") return "audio/mp4";
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (brand === "heic" || brand === "heix" || brand === "hevc" || brand === "mif1" || brand === "msf1") {
      return "image/heic";
    }
    if (brand.startsWith("3g")) return "video/3gpp";
    return "video/mp4";
  }

  return "";
}

async function readHeadBytes(file: Blob, count = 16): Promise<Uint8Array> {
  const slice = file.slice(0, count);
  if (typeof slice.arrayBuffer === "function") {
    const buf = await slice.arrayBuffer();
    return new Uint8Array(buf);
  }
  if (typeof FileReader !== "undefined") {
    return await new Promise<Uint8Array>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array((reader.result as ArrayBuffer) || new ArrayBuffer(0)));
      reader.onerror = () => resolve(new Uint8Array(0));
      reader.readAsArrayBuffer(slice);
    });
  }
  return new Uint8Array(0);
}

/**
 * Resolve o MIME real de um arquivo local.
 * 1. Usa `file.type` quando já é `video/*`, `image/*` ou `audio/*`.
 * 2. Senão, deduz pela extensão do `file.name`.
 * 3. Senão (comum em galerias de tablets Android), lê os primeiros 16 bytes.
 */
export async function resolveFileMime(file: File): Promise<string> {
  const syncMime = resolveFileMimeSync(file);
  if (syncMime) return syncMime;
  try {
    const head = await readHeadBytes(file, 16);
    const sniffed = sniffMimeFromHeader(head);
    if (sniffed) return sniffed;
  } catch {
    // Segue para fallback vazio
  }
  return (file.type || "").split(";")[0].trim().toLowerCase();
}
