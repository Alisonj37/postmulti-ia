import { identificar, type AcessoEnv } from "../../cf-shared/acesso";
import {
  chooseCaptionTrack,
  extractYouTubeVideoId,
  parseCaptionTracks,
  transcriptFromJson3,
} from "../../cf-shared/youtubeArticle";

type Env = AcessoEnv;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};
const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado." }, 405);
  const identity = await identificar(request, env);
  if (!identity) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const body = await request.json() as { url?: unknown; preferredLanguage?: unknown };
    const videoId = extractYouTubeVideoId(String(body.url || ""));
    if (!videoId) return json({ error: "URL ou ID de vídeo do YouTube inválido." }, 400);

    const videoUrl = "https://www.youtube.com/watch?v=" + videoId;
    const headers = { "User-Agent": "Mozilla/5.0 (compatible; PostMultiIA/1.0)" };
    const [metadataResponse, watchResponse] = await Promise.all([
      fetch("https://www.youtube.com/oembed?url=" + encodeURIComponent(videoUrl) + "&format=json", { headers }),
      fetch(videoUrl + "&hl=pt", { headers }),
    ]);

    const metadata = metadataResponse.ok
      ? await metadataResponse.json() as { title?: string; author_name?: string; thumbnail_url?: string }
      : {};
    let transcript = "";
    let captionLanguage: string | null = null;
    let captionKind: string | null = null;
    let captionError: string | null = null;

    if (watchResponse.ok) {
      const watchHtml = await watchResponse.text();
      const preferred = String(body.preferredLanguage || "pt").trim();
      const track = chooseCaptionTrack(parseCaptionTracks(watchHtml), [preferred, "pt-BR", "pt", "en"]);
      if (track) {
        try {
          const separator = track.baseUrl.includes("?") ? "&" : "?";
          const captionResponse = await fetch(track.baseUrl + separator + "fmt=json3", { headers });
          if (captionResponse.ok) {
            transcript = transcriptFromJson3(await captionResponse.json());
            captionLanguage = track.languageCode || null;
            captionKind = track.kind || null;
          } else {
            captionError = "A faixa de legendas foi encontrada, mas o YouTube recusou a leitura.";
          }
        } catch {
          captionError = "A faixa de legendas não pôde ser convertida.";
        }
      } else {
        captionError = "Este vídeo não oferece legendas acessíveis. Cole a transcrição manualmente.";
      }
    } else {
      captionError = "O YouTube não liberou a página do vídeo para leitura automática.";
    }

    return json({
      videoId,
      videoUrl,
      title: metadata.title || "Vídeo do YouTube " + videoId,
      author: metadata.author_name || null,
      thumbnailUrl: metadata.thumbnail_url || "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg",
      transcript,
      captionLanguage,
      captionKind,
      captionError: transcript ? null : captionError || "Transcrição indisponível; use o campo manual.",
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 502);
  }
};
