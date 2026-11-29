// O formato sai da mídia, não de mais uma pergunta.
//
// POR QUE ISTO EXISTE:
//
// "Tipo de Publicação" é um passo que o app fazia a pessoa responder antes de
// ter escrito o post — e que ele já conseguia responder sozinho. Pior: o
// padrão de cada plataforma é o PRIMEIRO tipo da lista, que é o post de feed.
// Anexar um vídeo ao Instagram e publicar sem tocar nessa seção mandava o
// vídeo como post de feed em vez de Reels. O passo extra não só sobrava:
// errava calado.
//
// Vídeo anexado é Reels/Shorts/Vídeo. Sem vídeo é feed/texto. O que a mídia
// NÃO decide continua sendo escolha de quem publica:
//
// • Story é intenção, não propriedade do arquivo — a mesma foto serve para
//   feed e para story, e só a pessoa sabe qual quer.
// • Carrossel aqui significa os slides desenhados no CarouselBuilder, não
//   "várias imagens soltas" (essas já são publicadas juntas pelo caminho de
//   múltiplas mídias). Deduzir carrossel de duas fotos travaria a publicação
//   pedindo slides que ninguém pediu para gerar.
//
// Tudo aqui é função pura: é a tabela de "que mídia vira que formato", que é
// exatamente onde um engano passa despercebido na tela.

export type MediaKind = "none" | "image" | "images" | "video";

/** Limite do Shorts: acima disso o YouTube trata como vídeo comum. */
export const SHORTS_MAX_SECONDS = 180;

const VIDEO_EXTENSIONS = /\.(mp4|mov|webm|m4v|avi|mkv|3gp|3g2|mpeg|mpg)(\?|#|$)/i;
const VIDEO_HINT_PATTERN = /(?:[?&#](?:video|pmia-video|mime=video|content_type=video|type=video)\b|\/video\/upload\/)/i;

/** Uma URL de vídeo vinda da IA não vem com MIME type — sobra a extensão ou dica explícita de vídeo na URL. */
export function looksLikeVideoUrl(url: string | undefined): boolean {
  if (!url) return false;
  // `data:video/...` não tem extensão nenhuma. Sem esta linha, o vídeo lido do
  // aparelho era desenhado dentro de um <img> — que não toca vídeo e fica preto.
  if (/^data:video\//i.test(url)) return true;
  if (VIDEO_EXTENSIONS.test(url)) return true;
  if (VIDEO_HINT_PATTERN.test(url)) return true;
  return false;
}

export interface MediaState {
  /** Arquivo anexado do dispositivo, quando houver. */
  fileType?: string | null;
  /** Nome do arquivo local — fallback quando o tablet entrega `file.type` vazio. */
  fileName?: string | null;
  /** URLs de mídia já hospedada (upload anterior, geração por IA, scraping). */
  urls?: string[];
}

export function detectMediaKind(media: MediaState): MediaKind {
  const declared = (media.fileType || "").trim().toLowerCase();
  if (declared && declared !== "application/octet-stream") {
    return declared.startsWith("video/") ? "video" : "image";
  }
  if (media.fileName && VIDEO_EXTENSIONS.test(media.fileName)) {
    return "video";
  }

  const urls = media.urls || [];
  if (urls.length === 0) return media.fileName ? "image" : "none";
  // Uma URL de vídeo entre as imagens ainda é um vídeo: o post vai levar ela.
  if (urls.some(looksLikeVideoUrl)) return "video";
  return urls.length > 1 ? "images" : "image";
}

/** Formato quando há vídeo. O YouTube depende da duração e fica fora daqui. */
const VIDEO_TYPES: Record<string, string> = {
  instagram: "ig-reels",
  facebook: "fb-reels",
  tiktok: "tt-video",
  linkedin: "li-video",
};

/** Formato quando não há vídeo. */
const STILL_TYPES: Record<string, string> = {
  instagram: "ig-feed",
  facebook: "fb-feed",
  // O TikTok não publica sem vídeo; manter o tipo de vídeo é o que faz o aviso
  // "esse tipo exige vídeo" aparecer, em vez de a publicação falhar no envio.
  tiktok: "tt-video",
  linkedin: "li-text",
  youtube: "yt-community",
};

export interface InferOptions {
  kind: MediaKind;
  /** Duração do vídeo em segundos, quando o navegador conseguiu ler. */
  videoDurationSec?: number | null;
}

export interface InferenceResult {
  /** plataforma → id do tipo. */
  types: Record<string, string>;
  /** Plataformas em que a mídia sozinha não decide — a pessoa precisa olhar. */
  ambiguous: string[];
}

/**
 * Deduz o formato de cada plataforma a partir da mídia anexada.
 *
 * Só devolve plataformas que este app sabe formatar; o resto fica de fora em
 * vez de receber um palpite.
 */
export function inferPostTypes(platforms: string[], options: InferOptions): InferenceResult {
  const types: Record<string, string> = {};
  const ambiguous: string[] = [];

  for (const platform of platforms) {
    if (options.kind === "video") {
      if (platform === "youtube") {
        const dur = options.videoDurationSec;
        if (dur == null) {
          // Sem saber a duração, o palpite seguro é vídeo comum: um vídeo de
          // 10 minutos enviado como Shorts é recusado, o contrário publica.
          types.youtube = "yt-video";
          ambiguous.push("youtube");
        } else {
          types.youtube = dur <= SHORTS_MAX_SECONDS ? "yt-shorts" : "yt-video";
        }
        continue;
      }
      if (VIDEO_TYPES[platform]) types[platform] = VIDEO_TYPES[platform];
      continue;
    }

    if (STILL_TYPES[platform]) types[platform] = STILL_TYPES[platform];
  }

  return { types, ambiguous };
}

/**
 * Aplica a dedução por cima do que já está escolhido, sem passar por cima de
 * escolha feita à mão.
 *
 * Trocar a mídia não pode desfazer o "quero que isso seja Story" de quem
 * publica — só preenche as plataformas em que ninguém mexeu.
 */
export function applyInference(
  current: Record<string, string>,
  inferred: Record<string, string>,
  manualPlatforms: string[],
): Record<string, string> {
  const next = { ...current };
  for (const [platform, typeId] of Object.entries(inferred)) {
    if (manualPlatforms.includes(platform)) continue;
    next[platform] = typeId;
  }
  return next;
}
