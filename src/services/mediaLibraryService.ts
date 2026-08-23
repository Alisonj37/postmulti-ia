// Cliente da biblioteca de mídia (/api/media-library).

import { apiFetch } from "@/lib/apiClient";
import type { MediaInput, MediaItem } from "../../cf-shared/mediaLibrary";

export type { MediaItem, MediaInput, MediaKind } from "../../cf-shared/mediaLibrary";
export { bestUrl, withoutCopy } from "../../cf-shared/mediaLibrary";

export interface LibraryState {
  items: MediaItem[];
  /** Falso quando o bucket R2 não está ligado — aí só o link é guardado. */
  storageReady: boolean;
}

export async function listMedia(): Promise<LibraryState> {
  const res = await apiFetch("/api/media-library");
  if (!res.ok) throw new Error(`Não consegui carregar a biblioteca (${res.status})`);
  const data = await res.json();
  return {
    items: Array.isArray(data.items) ? (data.items as MediaItem[]) : [],
    storageReady: !!data.storageReady,
  };
}

export interface CopyOutcome {
  items: MediaItem[];
  copied: number;
  pending: number;
  errors: { id: string; message: string }[];
}

/** Guarda no bucket os arquivos de itens que hoje só têm o link de origem. */
export async function copyToStorage(ids: string[]): Promise<CopyOutcome> {
  const res = await apiFetch("/api/media-library", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ copyIds: ids }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Não consegui guardar as cópias (${res.status})`);
  return {
    items: Array.isArray(data.items) ? (data.items as MediaItem[]) : [],
    copied: Number(data.copied) || 0,
    pending: Number(data.pending) || 0,
    errors: Array.isArray(data.errors) ? data.errors : [],
  };
}

export async function saveMedia(items: MediaInput[]): Promise<MediaItem[]> {
  const res = await apiFetch("/api/media-library", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
  if (!res.ok) throw new Error(`Não consegui salvar na biblioteca (${res.status})`);
  const data = await res.json();
  return Array.isArray(data.items) ? (data.items as MediaItem[]) : [];
}

/** Renomeia um item. Título vazio devolve o item ao estado "sem título". */
export async function renameMedia(id: string, title: string): Promise<MediaItem[]> {
  const res = await apiFetch("/api/media-library", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, title }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Não consegui renomear (${res.status})`);
  return Array.isArray(data.items) ? (data.items as MediaItem[]) : [];
}

/** Move um item para outra pasta/projeto. Pasta vazia tira o item de qualquer pasta. */
export async function moveMedia(id: string, folder: string): Promise<MediaItem[]> {
  const res = await apiFetch("/api/media-library", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, folder }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Não consegui mover (${res.status})`);
  return Array.isArray(data.items) ? (data.items as MediaItem[]) : [];
}

export async function deleteMedia(ids: string[]): Promise<MediaItem[]> {
  const res = await apiFetch("/api/media-library", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) throw new Error(`Não consegui apagar (${res.status})`);
  const data = await res.json();
  return Array.isArray(data.items) ? (data.items as MediaItem[]) : [];
}

/**
 * Guarda no acervo sem interromper quem chamou.
 *
 * É usado logo depois de gerar uma imagem ou vídeo. Se o acervo estiver fora do
 * ar, a peça recém-criada continua na tela e publicável — perder o arquivamento
 * é um contratempo, perder a geração (que custou cota ou dinheiro) não é
 * aceitável. Por isso a falha só vai para o console.
 */
export function rememberMedia(items: MediaInput[]): void {
  const usable = items.filter((i) => i.url && /^https?:\/\//i.test(i.url));
  if (usable.length === 0) return;
  saveMedia(usable).catch((err) => {
    console.warn("[mediaLibrary] não consegui arquivar a mídia:", err);
  });
}
