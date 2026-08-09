// Vídeo do YouTube virando artigo — com o vídeo dentro e o crédito no fim.
//
// POR QUE O CRÉDITO NÃO É OPCIONAL:
//
// Um artigo escrito a partir do vídeo de outra pessoa, sem dizer de onde veio,
// é apropriação — e, do lado prático, é o tipo de coisa que gera reclamação de
// direitos autorais no seu site. Por isso a referência não é um campo que pode
// ser esquecido: ela é montada junto com o artigo, sempre, a partir da mesma
// URL que originou o texto.
//
// O QUE DÁ E O QUE NÃO DÁ PARA EXTRAIR:
//
// O oEmbed público do YouTube devolve título e canal sem chave nenhuma. A
// transcrição NÃO vem por ali, e não existe endpoint público estável para ela.
// Então o material do artigo é: título + canal + descrição (quando o extrator
// de página alcança) + o que a pessoa colar. Se isso for pouco, é melhor dizer
// e parar do que gerar um artigo inventado sobre um vídeo que ninguém leu.

import { youtubeId } from "./videoEmbed";

export interface YoutubeSource {
  videoId: string;
  url: string;
  title?: string;
  channel?: string;
  channelUrl?: string;
  description?: string;
  thumbnailUrl?: string;
}

/** URL canônica do vídeo — a que vai no crédito. */
export function watchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function oembedUrl(videoId: string): string {
  return `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl(videoId))}&format=json`;
}

/** Capa em alta do vídeo, útil como imagem destacada sem gastar geração. */
export function thumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
}

export interface OembedResponse {
  title?: string;
  author_name?: string;
  author_url?: string;
  thumbnail_url?: string;
}

export function parseOembed(videoId: string, data: OembedResponse | null): YoutubeSource {
  return {
    videoId,
    url: watchUrl(videoId),
    title: data?.title?.trim() || undefined,
    channel: data?.author_name?.trim() || undefined,
    channelUrl: data?.author_url?.trim() || undefined,
    thumbnailUrl: data?.thumbnail_url?.trim() || thumbnailUrl(videoId),
  };
}

export function parseYoutubeUrl(url: string): string | null {
  return youtubeId(url);
}

/** Abaixo disto não há artigo — há chute sobre um vídeo que ninguém leu. */
export const MIN_SOURCE_CHARS = 400;

export interface SourceAssembly {
  material: string;
  /** Verdadeiro quando dá para escrever com o que se tem. */
  enough: boolean;
  chars: number;
}

/**
 * Junta o que se conseguiu do vídeo num material de pesquisa.
 *
 * Deixa explícito para o modelo que a fonte é um vídeo e de quem ele é — sem
 * isso o texto sai falando "segundo especialistas" sobre coisas que quem
 * falou foi o autor do vídeo.
 */
export function buildSourceMaterial(source: YoutubeSource, extra?: string): SourceAssembly {
  const partes = [
    "FONTE PRIMÁRIA — vídeo do YouTube. Todo dado abaixo veio dele.",
    source.title ? `Título do vídeo: ${source.title}` : "",
    source.channel ? `Canal: ${source.channel}` : "",
    `URL: ${source.url}`,
    source.description ? `\nDescrição/conteúdo do vídeo:\n${source.description}` : "",
    extra?.trim() ? `\nTranscrição ou anotações fornecidas:\n${extra.trim()}` : "",
    source.channel
      ? `\nAo citar afirmações do vídeo, atribua ao canal ${source.channel} — não a "especialistas" genéricos.`
      : "",
  ].filter(Boolean);

  const material = partes.join("\n");
  // O que conta é o conteúdo, não o cabeçalho: título e URL sozinhos dão umas
  // 150 letras e passariam por qualquer limiar ingênuo.
  const chars = (source.description || "").length + (extra || "").trim().length;
  return { material, enough: chars >= MIN_SOURCE_CHARS, chars };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Bloco de crédito que fecha o artigo. */
export function buildSourceCredit(source: YoutubeSource): string {
  const titulo = escapeHtml(source.title || "vídeo no YouTube");
  const canal = source.channel ? ` — canal ${escapeHtml(source.channel)}` : "";
  return [
    '<div class="pmia-fonte">',
    "<h2>Fonte</h2>",
    `<p>Este artigo foi produzido a partir do vídeo <a href="${escapeHtml(source.url)}" rel="noopener" target="_blank">${titulo}</a>${canal}. Assista ao original para o conteúdo completo.</p>`,
    "</div>",
  ].join("\n");
}

/** O que o artigo declara como fonte nos dados estruturados. */
export function citationNode(source: YoutubeSource): Record<string, unknown> {
  return {
    "@type": "VideoObject",
    name: source.title || "Vídeo no YouTube",
    url: source.url,
    ...(source.channel ? { creator: { "@type": "Person", name: source.channel } } : {}),
  };
}

export const YOUTUBE_SOURCE_TOO_THIN = [
  "Não consegui extrair conteúdo suficiente desse vídeo para escrever um artigo honesto — só o título e o canal.",
  "O YouTube não expõe a transcrição publicamente. Cole a transcrição (ou um resumo do que o vídeo diz) no campo de material de pesquisa e gere de novo.",
].join(" ");
