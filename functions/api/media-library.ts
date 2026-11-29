// Acervo de mídia do aplicativo.
// Rota: /api/media-library
//   GET                            → { items, storageReady }
//   POST   { items: [{url,…}] }    → guarda no acervo e copia os arquivos
//   POST   { copyIds: [...] }      → copia arquivos de itens que só têm link
//   PATCH  { id, title }           → renomeia um item do acervo
//   DELETE { id } | { ids: [] }    → apaga do acervo e do bucket
//
// Fica no servidor, e não no navegador, porque a mídia precisa aparecer em
// qualquer aparelho em que o dono entrar — uma imagem gerada no celular tem de
// estar lá quando ele abrir o app no computador.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import {
  MEDIA_KEY,
  MEDIA_JOURNAL_PREFIX,
  addItems,
  attachCopy,
  moveToFolder,
  removeItems,
  renameItem,
  sortByNewest,
  storedKeysOf,
  type MediaInput,
  type MediaItem,
} from "../../cf-shared/mediaLibrary";
import { copyToBucket, type R2Bucket } from "../../cf-shared/mediaStore";

interface Env extends AcessoEnv {
  PMIA_MEDIA?: R2Bucket;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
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

/**
 * Quantas cópias uma requisição pode fazer.
 *
 * Cada cópia é um download seguido de uma escrita no bucket, tudo dentro do
 * prazo da requisição. Um carrossel de dez slides passaria do limite; o
 * excedente fica sem cópia e pode ser copiado depois pelo botão da biblioteca,
 * em vez de a requisição inteira estourar.
 */
const MAX_COPIES_PER_REQUEST = 6;

/**
 * Consolida gravações independentes feitas por jobs concorrentes.
 *
 * Um único JSON lido/modificado/escrito perde itens quando dois renders
 * terminam juntos. Cada produtor escreve primeiro uma entrada de journal; a
 * biblioteca as agrega de forma idempotente e só então as remove.
 */
async function compactJournal(kv: KVNamespace): Promise<MediaItem[]> {
  const journalKv = kv as KVNamespace & {
    list?(options: { prefix: string }): Promise<{ keys: Array<{ name: string }> }>;
    delete?(key: string): Promise<void>;
  };
  let current = await readList<MediaItem>(kv, MEDIA_KEY);
  if (!journalKv.list) return current;
  const { keys } = await journalKv.list({ prefix: MEDIA_JOURNAL_PREFIX });
  if (keys.length === 0) return current;
  const entries: MediaInput[] = [];
  const consumed: string[] = [];
  for (const { name } of keys.slice(0, 200)) {
    try {
      const raw = await kv.get(name);
      if (!raw) continue;
      const value = JSON.parse(raw) as Partial<MediaItem>;
      if (!usableUrl(value.url)) continue;
      entries.push({
        url: value.url,
        kind: value.kind,
        title: value.title,
        source: value.source,
        folder: value.folder,
        width: value.width,
        height: value.height,
        storedKey: value.storedKey,
        storedUrl: value.storedUrl,
        bytes: value.bytes,
        thumbnailUrl: value.thumbnailUrl,
      });
      consumed.push(name);
    } catch {
      // Entrada parcial permanece para uma próxima leitura/inspeção.
    }
  }
  const next = addItems(current, entries);
  if (next !== current) {
    await writeList(kv, MEDIA_KEY, next);
    current = next;
  }
  if (journalKv.delete) await Promise.all(consumed.map((name) => journalKv.delete!(name)));
  return current;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // A biblioteca de mídia é o acervo do cliente, e não um depósito comum.
  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ items: [], storageReady: false, reason: "KV não configurado" });
  const bucket = env.PMIA_MEDIA;
  const origin = new URL(request.url).origin;
  const current = await compactJournal(kv);

  if (request.method === "GET") {
    return json({ items: sortByNewest(current), storageReady: !!bucket });
  }

  if (request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as { items?: unknown; copyIds?: unknown };

    // ── Copiar arquivos de itens que já estão no acervo mas só têm link.
    if (Array.isArray(body.copyIds)) {
      if (!bucket) return json({ error: "Armazenamento de mídia não configurado (bucket R2)" }, 400);
      const ids = body.copyIds.filter((i): i is string => typeof i === "string");
      let list = current;
      const errors: { id: string; message: string }[] = [];
      let copied = 0;

      for (const id of ids.slice(0, MAX_COPIES_PER_REQUEST)) {
        const item = list.find((i) => i.id === id);
        if (!item || item.storedUrl) continue;
        try {
          const r = await copyToBucket(bucket, item.url, origin);
          list = attachCopy(list, id, { storedKey: r.key, storedUrl: r.url, bytes: r.bytes });
          copied++;
        } catch (err) {
          errors.push({ id, message: err instanceof Error ? err.message : "falha ao copiar" });
        }
      }

      if (copied > 0) await writeList(kv, MEDIA_KEY, list);
      return json({
        items: sortByNewest(list),
        copied,
        pending: Math.max(0, ids.length - MAX_COPIES_PER_REQUEST),
        errors,
      });
    }

    // ── Guardar itens novos, copiando o arquivo quando o bucket existe.
    const raw = Array.isArray(body.items) ? body.items : [];
    const incoming: MediaInput[] = raw
      .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
      .filter((i) => usableUrl(i.url))
      .map((i) => ({
        url: String(i.url).trim(),
        kind: i.kind === "video" || i.kind === "audio" || i.kind === "image" ? i.kind : undefined,
        title: typeof i.title === "string" ? i.title : undefined,
        source: typeof i.source === "string" ? i.source : undefined,
        folder: typeof i.folder === "string" ? i.folder : undefined,
        width: typeof i.width === "number" ? i.width : undefined,
        height: typeof i.height === "number" ? i.height : undefined,
      }));

    if (incoming.length === 0) return json({ items: sortByNewest(current), saved: 0, storageReady: !!bucket });

    // A cópia acontece antes de gravar o registro para o item já nascer com o
    // endereço definitivo — senão a galeria mostraria o link de origem até
    // alguém mandar copiar depois. Se o arquivo JÁ foi enviado ao nosso próprio
    // bucket (/media/<chave> via /api/media-upload), apenas apontamos para ele
    // sem baixar tudo de novo para a RAM do Worker (o que estourava em vídeos).
    if (bucket) {
      const ownMediaPrefix = `${origin.replace(/\/$/, "")}/media/`;
      const known = new Set(current.map((i) => i.url));
      let budget = MAX_COPIES_PER_REQUEST;
      for (const input of incoming) {
        if (known.has(input.url)) continue;
        if (input.url.startsWith(ownMediaPrefix)) {
          const ownKey = input.url.slice(ownMediaPrefix.length).split(/[?#]/)[0];
          if (ownKey) {
            input.storedKey = ownKey;
            input.storedUrl = input.url.split("#")[0];
            continue;
          }
        }
        if (budget <= 0) continue;
        budget--;
        try {
          const r = await copyToBucket(bucket, input.url, origin);
          input.storedKey = r.key;
          input.storedUrl = r.url;
          input.bytes = r.bytes;
        } catch {
          // Cópia é melhoria, não requisito: sem ela o item entra só com o
          // link, que é exatamente o comportamento de antes do bucket existir.
        }
      }
    }

    const next = addItems(current, incoming);
    // Sem novidade (todas as URLs já estavam lá) não há por que escrever no KV.
    if (next !== current) await writeList(kv, MEDIA_KEY, next);
    return json({ items: sortByNewest(next), saved: next.length - current.length, storageReady: !!bucket });
  }

  if (request.method === "PATCH") {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown; title?: unknown; folder?: unknown };
    if (typeof body.id !== "string" || !body.id) return json({ error: "Informe 'id'." }, 400);
    if (typeof body.title !== "string" && typeof body.folder !== "string") {
      return json({ error: "Informe 'title' e/ou 'folder'." }, 400);
    }
    if (!current.some((i) => i.id === body.id)) return json({ error: "Item não encontrado no acervo." }, 404);

    let next = current;
    if (typeof body.title === "string") next = renameItem(next, body.id, body.title);
    if (typeof body.folder === "string") next = moveToFolder(next, body.id, body.folder);
    await writeList(kv, MEDIA_KEY, next);
    return json({ items: sortByNewest(next), storageReady: !!bucket });
  }

  if (request.method === "DELETE") {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown; ids?: unknown };
    const ids = [
      ...(typeof body.id === "string" ? [body.id] : []),
      ...(Array.isArray(body.ids) ? body.ids.filter((i): i is string => typeof i === "string") : []),
    ];
    if (ids.length === 0) return json({ error: "Informe 'id' ou 'ids'." }, 400);

    // Os objetos saem junto: um arquivo cuja chave só existia no registro
    // ficaria ocupando espaço sem ninguém conseguir alcançá-lo.
    const keys = storedKeysOf(current, ids);
    if (bucket && keys.length > 0) {
      try {
        await bucket.delete(keys);
      } catch (err) {
        console.warn("[media-library] não consegui apagar objetos do bucket:", err);
      }
    }

    const next = removeItems(current, ids);
    await writeList(kv, MEDIA_KEY, next);
    return json({ items: sortByNewest(next), removed: current.length - next.length, storageReady: !!bucket });
  }

  return json({ error: "Método não suportado" }, 405);
};
