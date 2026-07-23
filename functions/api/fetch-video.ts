// Downloads a video or image from a direct URL (server-side, to avoid browser
// CORS) so the user can reuse existing media by pasting its link.
// Route: /api/fetch-video?url=... — Session-guarded. Only fetches a direct
// media file — social-network *page* links (Instagram/TikTok/YouTube) are not
// supported (they need a dedicated, paid downloader service and violate those
// platforms' terms).

import { requireSession } from "../../cf-shared/session";

interface Env {
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const MAX_BYTES = 95 * 1024 * 1024; // keep under the Worker response cap

const SOCIAL_HOSTS = ["instagram.com", "tiktok.com", "youtube.com", "youtu.be", "facebook.com", "fb.watch", "twitter.com", "x.com"];

function jsonError(message: string, status = 400): Response {
  return new Response(JSON.stringify({ error: message }), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return jsonError("Não autorizado — faça login", 401);

  const target = new URL(request.url).searchParams.get("url");
  if (!target) return jsonError("Parâmetro 'url' é obrigatório");

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return jsonError("URL inválida");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return jsonError("Apenas links http(s) são aceitos");
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host.startsWith("127.") || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("169.254.")) {
    return jsonError("URL não permitida");
  }
  if (SOCIAL_HOSTS.some((h) => host === h || host.endsWith("." + h))) {
    return jsonError(
      "Links de páginas do Instagram/TikTok/YouTube/etc. não podem ser baixados diretamente. Cole o link direto do arquivo de vídeo (.mp4), ou use um serviço de download.",
      422
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(parsed.toString(), { headers: { "User-Agent": "Mozilla/5.0 PostMultiIA" } });
  } catch (e) {
    return jsonError(`Não foi possível acessar o link: ${e instanceof Error ? e.message : "erro"}`, 502);
  }
  if (!upstream.ok) return jsonError(`O link retornou ${upstream.status}`, 502);

  const contentType = upstream.headers.get("content-type") || "";
  const looksLikeMedia =
    contentType.startsWith("video/") ||
    contentType.startsWith("image/") ||
    contentType.includes("octet-stream") ||
    /\.(mp4|mov|webm|mkv|avi|m4v|jpg|jpeg|png|webp|gif)(\?|$)/i.test(parsed.pathname);
  if (!looksLikeMedia) {
    return jsonError("O link não parece apontar para um arquivo de vídeo ou imagem.", 415);
  }

  const lenHeader = upstream.headers.get("content-length");
  if (lenHeader && Number(lenHeader) > MAX_BYTES) {
    return jsonError("Arquivo muito grande para importar por link (máx ~95 MB).", 413);
  }

  const buf = await upstream.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) {
    return jsonError("Arquivo muito grande para importar por link (máx ~95 MB).", 413);
  }

  const isImage = contentType.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(parsed.pathname);
  return new Response(buf, {
    headers: {
      ...cors,
      "Content-Type": contentType.startsWith("video/") || contentType.startsWith("image/") ? contentType : isImage ? "image/jpeg" : "video/mp4",
      "Cache-Control": "no-store",
    },
  });
};
