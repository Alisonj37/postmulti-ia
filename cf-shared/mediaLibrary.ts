// Biblioteca de mídia: o acervo de imagens, vídeos e áudios já gerados ou
// enviados no aplicativo.
//
// Existe porque nada era guardado: a imagem gerada vivia só no estado da tela
// de Criar Post e sumia ao sair dela ou recarregar. Quem gastasse a cota diária
// da Cloudflare numa imagem boa não tinha como reaproveitá-la depois.
//
// Cada item guarda o endereço de origem e, quando o bucket R2 está ligado, uma
// CÓPIA do arquivo no armazenamento do próprio aplicativo. A cópia é o que dá
// permanência: as URLs temporárias do Kie.ai expiram e qualquer hospedeiro pode
// apagar o arquivo, mas o objeto no bucket continua lá.
//
// Sem o bucket configurado o acervo funciona igual, só que guardando apenas o
// link — e aí o item pode virar um endereço morto com o tempo.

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
  /** Chave do objeto no bucket, quando há cópia guardada. */
  storedKey?: string;
  /** URL da cópia, no domínio do próprio aplicativo. É a que se deve usar para publicar. */
  storedUrl?: string;
  /** Tamanho da cópia em bytes. */
  bytes?: number;
}

/** A URL a usar de fato: a cópia quando existe, senão a origem. */
export function bestUrl(item: MediaItem): string {
  return item.storedUrl || item.url;
}

/** Itens que ainda não têm cópia guardada. */
export function withoutCopy(items: MediaItem[]): MediaItem[] {
  return items.filter((i) => !i.storedUrl);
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
  storedKey?: string;
  storedUrl?: string;
  bytes?: number;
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
    storedKey: input.storedKey,
    storedUrl: input.storedUrl,
    bytes: input.bytes,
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

/**
 * Chaves de bucket dos itens que estão sendo apagados.
 *
 * Apagar o item da lista sem apagar o objeto deixaria arquivos órfãos ocupando
 * espaço para sempre — ninguém mais conseguiria nem vê-los, já que a chave só
 * existia no registro.
 */
export function storedKeysOf(existing: MediaItem[], ids: string[]): string[] {
  const wanted = new Set(ids);
  return existing.filter((i) => wanted.has(i.id) && i.storedKey).map((i) => i.storedKey as string);
}

/** Aplica a cópia recém-guardada a um item já existente. */
export function attachCopy(
  existing: MediaItem[],
  id: string,
  copy: { storedKey: string; storedUrl: string; bytes: number },
): MediaItem[] {
  return existing.map((i) => (i.id === id ? { ...i, ...copy } : i));
}

/** Do mais novo para o mais antigo — a ordem em que o acervo é útil. */
export function sortByNewest(items: MediaItem[]): MediaItem[] {
  return [...items].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
