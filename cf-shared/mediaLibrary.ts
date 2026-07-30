// Biblioteca de mídia: o acervo de imagens, vídeos e áudios já gerados ou
// enviados no aplicativo.
//
// Existe porque nada era guardado: a imagem gerada vivia só no estado da tela
// de Criar Post e sumia ao sair dela ou recarregar. Quem gastasse a cota diária
// da Cloudflare numa imagem boa não tinha como reaproveitá-la depois.
//
// O que fica guardado é o ENDEREÇO da mídia, não o arquivo. Os bytes continuam
// onde o gerador os hospedou (Cloudinary, MarkupGo, Kie.ai). A consequência
// honesta: se o serviço de origem apagar o arquivo, o item aqui vira um link
// quebrado — por isso o acervo mostra a origem de cada peça.

export type MediaKind = "image" | "video" | "audio";

export interface MediaItem {
  id: string;
  url: string;
  kind: MediaKind;
  /** Rótulo curto — a primeira linha do post, o prompt, o nome do formato. */
  title?: string;
  /** De onde veio: workers-ai, kieai, markupgo, carrossel, cartao, upload… */
  source?: string;
  width?: number;
  height?: number;
  /** ISO. Ordena o acervo do mais novo para o mais antigo. */
  createdAt: string;
}

export const MEDIA_KEY = "media_library";

/**
 * Teto de itens guardados.
 *
 * O acervo inteiro é um único valor no KV, lido e escrito por completo a cada
 * operação. Sem teto ele cresceria para sempre e cada salvamento ficaria mais
 * caro; 600 itens dão folga de meses de uso e mantêm o JSON em poucas centenas
 * de KB. Ao estourar, os mais antigos saem primeiro.
 */
export const MEDIA_LIMIT = 600;

const VIDEO_EXT = /\.(mp4|mov|webm|m4v|avi|mkv)(\?|#|$)/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|aac|flac)(\?|#|$)/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|svg)(\?|#|$)/i;

/**
 * Descobre o tipo pela URL.
 *
 * Vários geradores devolvem endereços sem extensão (o Cloudinary usa /video/ e
 * /image/ no caminho), então a checagem olha extensão e caminho antes de
 * assumir imagem — que é o caso mais comum e o palpite menos danoso.
 */
export function inferKind(url: string): MediaKind {
  if (VIDEO_EXT.test(url) || /\/video\//.test(url)) return "video";
  if (AUDIO_EXT.test(url) || /\/audio\//.test(url)) return "audio";
  if (IMAGE_EXT.test(url) || /\/image\//.test(url)) return "image";
  return "image";
}

export interface MediaInput {
  url: string;
  kind?: MediaKind;
  title?: string;
  source?: string;
  width?: number;
  height?: number;
}

function newId(): string {
  // crypto.randomUUID existe no Worker e nos navegadores atuais; o fallback
  // evita que um ambiente sem ele derrube o salvamento.
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function makeItem(input: MediaInput): MediaItem {
  const url = input.url.trim();
  return {
    id: newId(),
    url,
    kind: input.kind || inferKind(url),
    title: input.title?.trim() || undefined,
    source: input.source,
    width: input.width,
    height: input.height,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Junta itens novos ao acervo.
 *
 * Regenerar o mesmo cartão duas vezes devolve a mesma URL; sem a checagem por
 * endereço o acervo encheria de duplicatas idênticas. Quando a URL já existe, o
 * item antigo é mantido — ele guarda a data original, que é o que ordena a
 * galeria.
 */
export function addItems(existing: MediaItem[], incoming: MediaInput[]): MediaItem[] {
  const seen = new Set(existing.map((i) => i.url));
  const fresh: MediaItem[] = [];
  for (const input of incoming) {
    const url = input.url?.trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    fresh.push(makeItem({ ...input, url }));
  }
  if (fresh.length === 0) return existing;
  return [...fresh, ...existing].slice(0, MEDIA_LIMIT);
}

export function removeItems(existing: MediaItem[], ids: string[]): MediaItem[] {
  const drop = new Set(ids);
  return existing.filter((i) => !drop.has(i.id));
}

/** Do mais novo para o mais antigo — a ordem em que o acervo é útil. */
export function sortByNewest(items: MediaItem[]): MediaItem[] {
  return [...items].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
