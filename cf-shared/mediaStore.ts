// Cópia permanente dos arquivos de mídia num bucket R2.
//
// A biblioteca guardava só o endereço da mídia, e os bytes ficavam com quem os
// hospedou. Isso é frágil: as URLs temporárias do Kie.ai expiram, e qualquer um
// desses serviços pode apagar o arquivo — aí o item vira um link morto.
//
// Aqui o aplicativo baixa o arquivo e o guarda no próprio bucket. A partir daí a
// peça é dele: continua acessível mesmo que a origem suma, e continua servindo
// para publicar, porque as redes precisam de uma URL pública para buscar a mídia.

export interface R2Object {
  body: ReadableStream;
  size: number;
  httpMetadata?: { contentType?: string };
  writeHttpMetadata(headers: Headers): void;
}

export interface R2Bucket {
  put(key: string, value: ReadableStream | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<R2Object | null>;
  delete(keys: string | string[]): Promise<void>;
}

/**
 * Teto por arquivo.
 *
 * Não é um limite do R2 — é prudência com o tempo de execução: a cópia acontece
 * dentro de uma requisição, e um arquivo muito grande estoura o prazo antes de
 * terminar, deixando um objeto pela metade no bucket. Vídeos acima disso
 * continuam na biblioteca como link.
 */
export const MAX_COPY_BYTES = 100 * 1024 * 1024;

const EXT_BY_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/svg+xml": "svg",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
};

/**
 * Extensão do arquivo guardado.
 *
 * O tipo declarado pelo servidor manda; só quando ele falta é que a URL é
 * consultada. Vários geradores devolvem endereços sem extensão nenhuma, e é por
 * isso que o cabeçalho vem primeiro.
 */
export function extensionFor(contentType: string | null, url: string): string {
  const clean = (contentType || "").split(";")[0].trim().toLowerCase();
  if (EXT_BY_TYPE[clean]) return EXT_BY_TYPE[clean];
  const fromUrl = /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(url);
  if (fromUrl) return fromUrl[1].toLowerCase();
  if (clean.startsWith("video/")) return "mp4";
  if (clean.startsWith("audio/")) return "mp3";
  return "png";
}

/**
 * Chave do objeto no bucket.
 *
 * O caminho é imprevisível de propósito: a rota que serve os arquivos é pública
 * — tem de ser, senão o Instagram não consegue buscar a imagem na hora de
 * publicar — e o que protege o acervo é ninguém conseguir adivinhar o endereço.
 */
export function makeObjectKey(ext: string): string {
  const c = globalThis.crypto as Crypto | undefined;
  const rand = c?.randomUUID
    ? c.randomUUID().replace(/-/g, "")
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
  const day = new Date().toISOString().slice(0, 10);
  return `${day}/${rand}.${ext}`;
}

export interface CopyResult {
  key: string;
  url: string;
  bytes: number;
  contentType: string;
}

/**
 * Baixa a mídia e a guarda no bucket, devolvendo a URL definitiva no domínio
 * do próprio aplicativo.
 *
 * `origin` é a raiz do site (https://…), usada para montar a URL servida por
 * /media/<chave>.
 */
export async function copyToBucket(
  bucket: R2Bucket,
  sourceUrl: string,
  origin: string,
): Promise<CopyResult> {
  const res = await fetch(sourceUrl);
  if (!res.ok || !res.body) {
    throw new Error(`Não consegui baixar o arquivo de origem (${res.status})`);
  }

  const contentType = res.headers.get("content-type") || "application/octet-stream";
  const declared = Number(res.headers.get("content-length") || 0);
  if (declared > MAX_COPY_BYTES) {
    throw new Error(
      `Arquivo grande demais para copiar (${Math.round(declared / 1048576)} MB, limite ${MAX_COPY_BYTES / 1048576} MB)`,
    );
  }

  // Sem content-length não dá para checar antes; o buffer resolve, mas só é
  // seguro porque o teto acima já barrou os arquivos declaradamente grandes.
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength > MAX_COPY_BYTES) {
    throw new Error(
      `Arquivo grande demais para copiar (${Math.round(buffer.byteLength / 1048576)} MB)`,
    );
  }

  const key = makeObjectKey(extensionFor(contentType, sourceUrl));
  await bucket.put(key, buffer, { httpMetadata: { contentType } });

  return {
    key,
    url: `${origin.replace(/\/$/, "")}/media/${key}`,
    bytes: buffer.byteLength,
    contentType,
  };
}

/** Formata bytes para exibição, sem casas quando não fazem diferença. */
export function formatBytes(bytes?: number): string {
  if (!bytes || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / 1048576;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}
