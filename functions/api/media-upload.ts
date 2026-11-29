// Envio de arquivo do aparelho para o bucket do próprio aplicativo, em partes.
// Rota: /api/media-upload
//   POST { action: "start", contentType, fileName } → { key, uploadId }
//   POST ?action=part&key=…&uploadId=…&part=N (corpo = pedaço) → { part, etag }
//   PUT continua aceito para versões anteriores do aplicativo.
//   POST { action: "complete", key, uploadId, parts } → { url, key }
//   POST { action: "abort", key, uploadId }           → { ok }
//
// O vídeo do celular ia do navegador direto para o armazenamento do Zernio,
// num envio só. Uma queda de conexão no meio (comum em rede móvel) virava
// "Failed to fetch" sem mais nada — e o TikTok e o Instagram ficavam sem o
// vídeo. Aqui ele sobe em pedaços pequenos para o mesmo endereço do app: um
// pedaço que cai é reenviado sozinho, sem recomeçar o arquivo inteiro. O link
// final (/media/…) é público, e é dele que o Zernio e a Meta buscam o vídeo.

import { identificar, type AcessoEnv } from "../../cf-shared/acesso";
import { extensionFor, makeObjectKey } from "../../cf-shared/mediaStore";

interface R2UploadedPart {
  partNumber: number;
  etag: string;
}

interface R2MultipartUpload {
  key: string;
  uploadId: string;
  uploadPart(partNumber: number, value: ReadableStream | ArrayBuffer): Promise<R2UploadedPart>;
  complete(parts: R2UploadedPart[]): Promise<unknown>;
  abort(): Promise<void>;
}

interface R2MultipartBucket {
  createMultipartUpload(key: string, options?: { httpMetadata?: { contentType?: string } }): Promise<R2MultipartUpload>;
  resumeMultipartUpload(key: string, uploadId: string): R2MultipartUpload;
}

interface Env extends AcessoEnv {
  PMIA_MEDIA?: R2MultipartBucket;
}

/** Tipos que fazem sentido guardar no acervo e publicar. Outro tipo não entra no bucket público. */
const TIPOS_ACEITOS = /^(video|image|audio)\//;
const EXT_PARA_MIME: Record<string, string> = {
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
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
};

function resolverContentType(rawType: string, fileName: string): string {
  const clean = rawType.split(";")[0].trim().toLowerCase();
  if (TIPOS_ACEITOS.test(clean)) return clean;
  if (!clean || clean === "application/octet-stream") {
    const ext = /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(fileName.trim())?.[1]?.toLowerCase();
    if (ext && EXT_PARA_MIME[ext]) return EXT_PARA_MIME[ext];
  }
  return clean;
}
/** Chaves geradas por makeObjectKey: data/uuid.ext. Nada de caminho livre. */
const CHAVE_VALIDA = /^\d{4}-\d{2}-\d{2}\/[a-z0-9]{12,40}\.[a-z0-9]{2,5}$/;
/** O R2 aceita até 10 000 partes. */
const MAX_PARTES = 10_000;

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  const bucket = env.PMIA_MEDIA;
  if (!bucket) return json({ error: "Armazenamento de mídia não configurado (bucket R2)", semBucket: true }, 503);

  const requestUrl = new URL(request.url);
  if (request.method === "PUT" || (request.method === "POST" && requestUrl.searchParams.get("action") === "part")) {
    const url = new URL(request.url);
    const key = url.searchParams.get("key") || "";
    const uploadId = url.searchParams.get("uploadId") || "";
    const part = Number(url.searchParams.get("part"));
    if (!CHAVE_VALIDA.test(key) || !uploadId) return json({ error: "Envio inválido" }, 400);
    if (!Number.isInteger(part) || part < 1 || part > MAX_PARTES) return json({ error: "Parte inválida" }, 400);
    try {
      const corpo = await request.arrayBuffer();
      if (corpo.byteLength === 0) return json({ error: "Parte vazia" }, 400);
      const enviada = await bucket.resumeMultipartUpload(key, uploadId).uploadPart(part, corpo);
      return json({ part: enviada.partNumber, etag: enviada.etag });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : "Falha ao guardar a parte" }, 502);
    }
  }

  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    contentType?: string;
    fileName?: string;
    key?: string;
    uploadId?: string;
    parts?: { part?: number; etag?: string }[];
  };

  if (body.action === "start") {
    const fileName = String(body.fileName || "");
    const contentType = resolverContentType(String(body.contentType || ""), fileName);
    if (!TIPOS_ACEITOS.test(contentType)) return json({ error: "Só vídeo, imagem ou áudio podem ser enviados" }, 400);
    const key = makeObjectKey(extensionFor(contentType, fileName));
    const envio = await bucket.createMultipartUpload(key, { httpMetadata: { contentType } });
    return json({ key: envio.key, uploadId: envio.uploadId });
  }

  const key = String(body.key || "");
  const uploadId = String(body.uploadId || "");
  if (!CHAVE_VALIDA.test(key) || !uploadId) return json({ error: "Envio inválido" }, 400);
  const envio = bucket.resumeMultipartUpload(key, uploadId);

  if (body.action === "complete") {
    const partes = (Array.isArray(body.parts) ? body.parts : [])
      .filter((p) => Number.isInteger(p.part) && typeof p.etag === "string")
      .map((p) => ({ partNumber: p.part as number, etag: p.etag as string }))
      .sort((a, b) => a.partNumber - b.partNumber);
    if (partes.length === 0) return json({ error: "Nenhuma parte enviada" }, 400);
    try {
      await envio.complete(partes);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : "Falha ao juntar as partes" }, 502);
    }
    return json({ key, url: `${new URL(request.url).origin}/media/${key}` });
  }

  if (body.action === "abort") {
    await envio.abort().catch(() => undefined);
    return json({ ok: true });
  }

  return json({ error: "Ação desconhecida" }, 400);
};
