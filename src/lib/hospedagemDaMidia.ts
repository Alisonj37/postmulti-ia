// Quando o arquivo do aparelho precisa virar um link hospedado antes de publicar.
//
// A API oficial da Meta e a do LinkedIn buscam a mídia por link, e vários lotes
// do Zernio compartilham o mesmo envio — nesses casos o arquivo sobe uma vez e
// todos usam o link. O YouTube é a exceção: recebe o vídeo direto do navegador.
//
// Hospedar mesmo assim fazia a publicação "sem Zernio" passar pelo
// armazenamento do Zernio, e um vídeo grande morria ali com "Failed to fetch",
// antes de chegar ao YouTube.

export interface SituacaoDaMidia {
  /** Há um arquivo escolhido no aparelho. */
  temArquivo: boolean;
  /** Esse arquivo é um vídeo. */
  arquivoEhVideo: boolean;
  /** Quantas publicações separadas vão para o Zernio. */
  lotesZernio: number;
  /** Destinos diretos escolhidos: "meta:x", "youtube:y", "linkedin:z". */
  diretos: string[];
}

export function precisaHospedar(s: SituacaoDaMidia): boolean {
  if (!s.temArquivo) return false;
  if (s.lotesZernio > 1) return true;
  if (s.diretos.length === 0) return false;
  const soYouTube = s.diretos.every((k) => k.startsWith("youtube:"));
  return !(soYouTube && s.arquivoEhVideo);
}
