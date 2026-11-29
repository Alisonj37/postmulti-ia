import { apiFetch } from "@/lib/apiClient";
import type {
  EnqueueScheduledDirectInput,
  ScheduledDirectPost,
} from "../../cf-shared/scheduledDirectPosts";

export type { ScheduledDirectPost, EnqueueScheduledDirectInput };

/**
 * Converte uma string de `<input type="datetime-local">` (ex.: "2026-11-29T18:00",
 * sem fuso) ou uma string ISO já completa em ISO UTC válido.
 *
 * Sem esta conversão no navegador, o Cloudflare Worker (que roda em UTC) lê
 * "2026-11-29T18:00" como 18:00 UTC em vez de 18:00 no fuso do usuário.
 */
export function toScheduledIso(value: string | undefined | null): string | undefined {
  const trimmed = (value || "").trim();
  if (!trimmed) return undefined;
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return undefined;
  return dt.toISOString();
}

export async function scheduleDirectPost(
  input: EnqueueScheduledDirectInput,
): Promise<ScheduledDirectPost> {
  const res = await apiFetch("/api/scheduled-posts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    post?: ScheduledDirectPost;
    error?: string;
  };
  if (!res.ok || !data.post) {
    throw new Error(data.error || `Erro ao agendar (${res.status})`);
  }
  return data.post;
}

export async function fetchScheduledDirectPosts(): Promise<ScheduledDirectPost[]> {
  const res = await apiFetch("/api/scheduled-posts");
  if (!res.ok) return [];
  const data = (await res.json().catch(() => ({}))) as { posts?: ScheduledDirectPost[] };
  return data.posts || [];
}

export async function cancelScheduledDirectPost(id: string): Promise<ScheduledDirectPost[]> {
  const res = await apiFetch("/api/scheduled-posts", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    items?: ScheduledDirectPost[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Erro ao cancelar agendamento (${res.status})`);
  }
  return data.items || [];
}
