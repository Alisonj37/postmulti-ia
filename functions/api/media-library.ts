// Acervo de mídia do aplicativo.
// Rota: /api/media-library
//   GET                          → { items }
//   POST   { items: [{url,…}] }  → guarda (ignora URLs já presentes)
//   DELETE { id } | { ids: [] }  → apaga
//
// Fica no servidor, e não no navegador, porque a mídia precisa aparecer em
// qualquer aparelho em que o dono entrar — uma imagem gerada no celular tem de
// estar lá quando ele abrir o app no computador.

import { requireSession } from "../../cf-shared/session";
import { readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import {
  MEDIA_KEY,
  addItems,
  removeItems,
  sortByNewest,
  type MediaInput,
  type MediaItem,
} from "../../cf-shared/mediaLibrary";

interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

/** Só aceita endereços que um navegador consegue abrir. */
function usableUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  const v = url.trim();
  // data: URI não entra: são os previews locais, que chegam a megabytes de
  // texto e estourariam o valor do KV em poucos itens.
  return /^https?:\/\//i.test(v);
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);
  if (!env.PMIA_KV) return json({ items: [], reason: "KV não configurado" });

  const kv = env.PMIA_KV;
  const current = await readList<MediaItem>(kv, MEDIA_KEY);

  if (request.method === "GET") {
    return json({ items: sortByNewest(current) });
  }

  if (request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { items?: unknown };
    const raw = Array.isArray(body.items) ? body.items : [];
    const incoming: MediaInput[] = raw
      .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
      .filter((i) => usableUrl(i.url))
      .map((i) => ({
        url: String(i.url).trim(),
        kind: i.kind === "video" || i.kind === "audio" || i.kind === "image" ? i.kind : undefined,
        title: typeof i.title === "string" ? i.title : undefined,
        source: typeof i.source === "string" ? i.source : undefined,
        width: typeof i.width === "number" ? i.width : undefined,
        height: typeof i.height === "number" ? i.height : undefined,
      }));

    if (incoming.length === 0) return json({ items: sortByNewest(current), saved: 0 });

    const next = addItems(current, incoming);
    // Sem novidade (todas as URLs já estavam lá) não há por que escrever no KV.
    if (next !== current) await writeList(kv, MEDIA_KEY, next);
    return json({ items: sortByNewest(next), saved: next.length - current.length });
  }

  if (request.method === "DELETE") {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown; ids?: unknown };
    const ids = [
      ...(typeof body.id === "string" ? [body.id] : []),
      ...(Array.isArray(body.ids) ? body.ids.filter((i): i is string => typeof i === "string") : []),
    ];
    if (ids.length === 0) return json({ error: "Informe 'id' ou 'ids'." }, 400);

    const next = removeItems(current, ids);
    await writeList(kv, MEDIA_KEY, next);
    return json({ items: sortByNewest(next), removed: current.length - next.length });
  }

  return json({ error: "Método não suportado" }, 405);
};
