// Serve os arquivos guardados no bucket. Rota: /media/<chave>
//
// Esta rota é PÚBLICA de propósito, e não por descuido: para publicar uma
// imagem, o Instagram, o Facebook e o LinkedIn buscam a URL a partir dos
// servidores deles, sem sessão nenhuma. Uma rota protegida devolveria 401 para
// eles e a publicação falharia.
//
// O que protege o acervo é a chave ser imprevisível (um UUID sem hífens dentro
// de uma pasta por data) — não existe listagem, então não há como varrer o
// bucket a partir daqui.

import type { R2Bucket } from "../../cf-shared/mediaStore";

interface Env {
  PMIA_MEDIA?: R2Bucket;
}

export const onRequest = async (context: {
  request: Request;
  env: Env;
  params: { path?: string | string[] };
}): Promise<Response> => {
  const { request, env, params } = context;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Método não suportado", { status: 405 });
  }
  if (!env.PMIA_MEDIA) {
    return new Response("Armazenamento de mídia não configurado", { status: 503 });
  }

  const raw = params.path;
  const key = Array.isArray(raw) ? raw.join("/") : raw || "";
  if (!key) return new Response("Arquivo não informado", { status: 400 });

  const object = await env.PMIA_MEDIA.get(key);
  if (!object) return new Response("Arquivo não encontrado", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  const url = new URL(request.url);
  if (url.searchParams.get("download") === "1") {
    const requested = (url.searchParams.get("filename") || key.split("/").pop() || "video.mp4")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 100);
    headers.set("Content-Disposition", `attachment; filename="${requested || "video.mp4"}"`);
  }
  // O conteúdo de uma chave nunca muda — chaves novas são geradas a cada
  // cópia — então o cache pode ser longo e imutável.
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  // Impede execução de scripts em SVGs ou HTML disfarçados servidos no mesmo domínio.
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; img-src 'self' data: blob:; media-src 'self' data: blob:; style-src 'unsafe-inline'; sandbox",
  );
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/octet-stream");

  const rangeHeader = request.headers.get("Range") || request.headers.get("range");
  if (rangeHeader && request.method === "GET" && object.size > 0) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (match) {
      const total = object.size;
      const startStr = match[1];
      const endStr = match[2];
      let start = startStr ? parseInt(startStr, 10) : 0;
      let end = endStr ? parseInt(endStr, 10) : total - 1;
      if (!startStr && endStr) {
        const suffixLength = parseInt(endStr, 10);
        start = Math.max(0, total - suffixLength);
        end = total - 1;
      }
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start < total) {
        end = Math.min(end, total - 1);
        if (end >= start) {
          const fullBuffer = await new Response(object.body).arrayBuffer();
          const sliced = fullBuffer.slice(start, end + 1);
          headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
          headers.set("Content-Length", String(sliced.byteLength));
          return new Response(sliced, { status: 206, headers });
        }
      }
    }
  }

  // O tamanho vai sempre, inclusive no HEAD. É por ele que a publicação no
  // YouTube decide se o vídeo cabe no caminho pelo servidor (até ~95 MB) ou
  // se precisa ir direto do navegador.
  headers.set("Content-Length", String(object.size));

  return new Response(request.method === "HEAD" ? null : object.body, { headers });
};
