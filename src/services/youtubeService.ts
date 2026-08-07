// Client for the direct YouTube publishing feature. Fully independent from
// lateService.ts (Zernio) — talks to /api/youtube-accounts, /api/youtube-publish
// and /api/youtube-history, using a client's own OAuth Client ID/Secret +
// refresh token instead of the Zernio API.
import { apiFetch } from "@/lib/apiClient";

export interface YouTubeAccount {
  id: string;
  label: string;
  clientId: string;
  clientSecret: string; // masked ("••••1234") when returned from GET
  refreshToken: string; // masked when returned from GET
}

/** Omitting profileId uses the active profile; pass "all" to bypass the filter (the Perfis page needs every account). */
export async function fetchYouTubeAccounts(profileId?: string): Promise<{ kvConfigured: boolean; accounts: YouTubeAccount[] }> {
  const res = await apiFetch("/api/youtube-accounts" + (profileId ? `?profile_id=${encodeURIComponent(profileId)}` : ""));
  if (!res.ok) throw new Error(`Erro ao buscar contas do YouTube: ${res.status}`);
  return res.json();
}

export async function saveYouTubeAccount(account: Partial<YouTubeAccount>): Promise<YouTubeAccount> {
  const res = await apiFetch("/api/youtube-accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(account),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `Erro ${res.status}` }));
    throw new Error(err.error || `Erro ${res.status}`);
  }
  const data = await res.json();
  return data.account;
}

export async function deleteYouTubeAccount(id: string): Promise<void> {
  const res = await apiFetch("/api/youtube-accounts", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) throw new Error(`Erro ao remover conta: ${res.status}`);
}

export interface YouTubePublishParams {
  accountId: string;
  videoUrl: string;
  title: string;
  description?: string;
  tags?: string[];
  privacyStatus?: "public" | "unlisted" | "private";
  scheduledAt?: string;
  /** Capa 1280x720 aplicada depois que o vídeo sobe. Falhar aqui não invalida a publicação. */
  thumbnailUrl?: string;
}

export async function publishToYouTube(
  params: YouTubePublishParams,
): Promise<{ ok: boolean; videoId?: string; url?: string; error?: string; thumbnailError?: string }> {
  const res = await apiFetch("/api/youtube-publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

export interface YouTubeHistoryEntry {
  id: string;
  accountId?: string;
  accountLabel: string;
  title: string;
  scheduledAt?: string;
  videoId?: string;
  url?: string;
  error?: string;
  createdAt: string;
}

export async function fetchYouTubeHistory(): Promise<YouTubeHistoryEntry[]> {
  const res = await apiFetch("/api/youtube-history");
  if (!res.ok) throw new Error(`Erro ao buscar histórico: ${res.status}`);
  const data = await res.json();
  return data.history || [];
}
