// Cliente da biblioteca de mídia (/api/media-library).

import { apiFetch } from "@/lib/apiClient";
import type { MediaInput, MediaItem } from "../../cf-shared/mediaLibrary";

export type { MediaItem, MediaInput, MediaKind } from "../../cf-shared/mediaLibrary";

export async function listMedia(): Promise<MediaItem[]> {
  const res = await apiFetch("/api/media-library");
  if (!res.ok) throw new Error(`Não consegui carregar a biblioteca (${res.status})`);
  const data = await res.json();
  return Array.isArray(data.items) ? (data.items as MediaItem[]) : [];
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
