// Downloads whatever asset a job needs (source video, watermark, audio
// track, next clip) from an arbitrary URL. Handles Google Drive share links
// specially: Drive serves files above a certain size (tens of MB) behind a
// "can't scan this file for viruses" HTML interstitial instead of the binary,
// and a plain fetch() would otherwise save that HTML page as if it were the
// requested file, which then makes ffmpeg fail with an opaque error like
// "moov atom not found" on the resulting garbage file.
//
// Uses only Web-standard types (Uint8Array/TextDecoder), not Node's Buffer —
// this file is compiled both by the container's Node build
// (tsconfig.container.json) and swept into the Worker/Durable Object
// typecheck (tsconfig.json, which only declares @cloudflare/workers-types),
// so it needs to type-check in both without assuming Node's ambient globals.

const DRIVE_HOSTNAME = /(^|\.)drive\.google\.com$/;
const textDecoder = new TextDecoder("utf-8");
/** A stalled/hanging download (dead connection, unresponsive host) used to leave a job stuck in "processing" forever — nothing ever timed out to trip the catch block that marks it "error". */
const DOWNLOAD_TIMEOUT_MS = 45_000;

function driveFileId(url: URL): string | null {
  const viewMatch = url.pathname.match(/\/file\/d\/([\w-]+)/);
  if (viewMatch) return viewMatch[1];
  const idParam = url.searchParams.get("id");
  return idParam || null;
}

export function isGoogleDriveUrl(rawUrl: string): boolean {
  try {
    return DRIVE_HOSTNAME.test(new URL(rawUrl).hostname);
  } catch {
    return false;
  }
}

/** Rewrites a Google Drive "view"/"open" share link into its direct-download form. Non-Drive URLs pass through unchanged. */
export function toDirectDownloadUrl(rawUrl: string): string {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  if (!DRIVE_HOSTNAME.test(url.hostname)) return rawUrl;
  const id = driveFileId(url);
  if (!id) return rawUrl;
  return `https://drive.google.com/uc?export=download&id=${id}`;
}

function extractConfirmToken(html: string): string | null {
  const nameMatch = html.match(/name="confirm"\s+value="([^"]+)"/);
  if (nameMatch) return nameMatch[1];
  const paramMatch = html.match(/confirm=([0-9A-Za-z_-]+)/);
  return paramMatch ? paramMatch[1] : null;
}

function extractFormAction(html: string): string | null {
  const match = html.match(/<form[^>]+id="download-form"[^>]+action="([^"]+)"/);
  return match ? match[1].replace(/&amp;/g, "&") : null;
}

function looksLikeHtml(contentType: string | null, buf: Uint8Array): boolean {
  if (contentType && contentType.includes("text/html")) return true;
  const head = textDecoder.decode(buf.subarray(0, 512)).trimStart().toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
}

/**
 * Downloads a URL into a Uint8Array, following Google Drive's large-file
 * confirmation flow when the first response turns out to be the "can't
 * scan for viruses" HTML page rather than the file itself: extracts the
 * confirm token (or the page's own download form action) and its cookies,
 * then retries with those attached.
 */
export async function fetchFileBuffer(rawUrl: string): Promise<{ buffer: Uint8Array; contentType: string | null }> {
  let url = toDirectDownloadUrl(rawUrl);
  let cookie: string | undefined;

  for (let attempt = 0; attempt < 3; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { headers: cookie ? { cookie } : undefined, signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    } catch (e) {
      const timedOut = e instanceof Error && e.name === "TimeoutError";
      throw new Error(timedOut ? `Download travou (sem resposta em ${DOWNLOAD_TIMEOUT_MS / 1000}s): ${url}` : `Falha ao baixar ${url}: ${e instanceof Error ? e.message : e}`);
    }
    if (!res.ok) throw new Error(`Falha ao baixar ${url}: ${res.status}`);

    const setCookie = res.headers.get("set-cookie");
    if (setCookie) cookie = [cookie, setCookie.split(";")[0]].filter(Boolean).join("; ");

    const contentType = res.headers.get("content-type");
    let buffer: Uint8Array;
    try {
      buffer = new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      const timedOut = e instanceof Error && e.name === "TimeoutError";
      throw new Error(timedOut ? `Download travou lendo o corpo da resposta (sem terminar em ${DOWNLOAD_TIMEOUT_MS / 1000}s): ${url}` : `Falha ao ler o corpo de ${url}: ${e instanceof Error ? e.message : e}`);
    }

    if (!isGoogleDriveUrl(url) || !looksLikeHtml(contentType, buffer)) {
      return { buffer, contentType };
    }

    const html = textDecoder.decode(buffer);
    const formAction = extractFormAction(html);
    const token = extractConfirmToken(html);
    if (formAction) {
      url = formAction;
    } else if (token) {
      const next = new URL(url);
      next.searchParams.set("confirm", token);
      url = next.toString();
    } else {
      throw new Error(
        "O Google Drive retornou uma página de confirmação em vez do arquivo. Verifique se o link está com o compartilhamento \"qualquer pessoa com o link\" e tente novamente."
      );
    }
  }

  throw new Error("Não foi possível confirmar o download no Google Drive após várias tentativas.");
}

/** Checks the first bytes for a recognizable video container signature (mp4/mov, WebM/Matroska, AVI, MPEG-TS). */
export function looksLikeVideoContainer(buf: Uint8Array): boolean {
  if (buf.length < 12) return false;
  if (textDecoder.decode(buf.subarray(4, 8)) === "ftyp") return true;
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return true;
  if (textDecoder.decode(buf.subarray(0, 4)) === "RIFF" && textDecoder.decode(buf.subarray(8, 12)) === "AVI ") return true;
  if (buf[0] === 0x47) return true;
  return false;
}

/** Checks the first bytes for a recognizable still-image signature (JPEG, PNG, GIF, WebP) — used to let concat_transition's nextClipUrl be a photo instead of a video. */
export function looksLikeImage(buf: Uint8Array): boolean {
  if (buf.length < 12) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  const first4 = textDecoder.decode(buf.subarray(0, 4));
  if (first4 === "GIF8") return true;
  if (first4 === "RIFF" && textDecoder.decode(buf.subarray(8, 12)) === "WEBP") return true;
  return false;
}
