// Client for the direct LinkedIn publishing feature. Fully independent from
// lateService.ts (Zernio) — talks to /api/linkedin-accounts,
// /api/linkedin-publish and /api/linkedin-history, using a client's own
// LinkedIn access token instead of the Zernio API.
import { apiFetch } from "@/lib/apiClient";

export interface LinkedInAccount {
  id: string;
  label: string;
  accessToken: string; // masked ("••••1234") when returned from GET
  authorUrn: string;
  obtainedAt?: string;
}

/** Omitting profileId uses the active profile; pass "all" to bypass the filter (the Perfis page needs every account). */
export async function fetchLinkedInAccounts(profileId?: string): Promise<{ kvConfigured: boolean; accounts: LinkedInAccount[] }> {
  const res = await apiFetch("/api/linkedin-accounts" + (profileId ? `?profile_id=${encodeURIComponent(profileId)}` : ""));
  if (!res.ok) throw new Error(`Erro ao buscar contas do LinkedIn: ${res.status}`);
  return res.json();
}

export async function saveLinkedInAccount(account: Partial<LinkedInAccount>): Promise<LinkedInAccount> {
  const res = await apiFetch("/api/linkedin-accounts", {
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

export async function deleteLinkedInAccount(id: string): Promise<void> {
  const res = await apiFetch("/api/linkedin-accounts", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) throw new Error(`Erro ao remover conta: ${res.status}`);
}

export interface LinkedInPublishParams {
  accountId: string;
  message: string;
  mediaUrl?: string;
  mediaType?: "image";
  mediaUrls?: { url: string; type: "image" }[];
}

export async function publishToLinkedIn(params: LinkedInPublishParams): Promise<{ ok: boolean; postId?: string; error?: string }> {
  const res = await apiFetch("/api/linkedin-publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

export interface LinkedInHistoryEntry {
  id: string;
  accountId?: string;
  accountLabel: string;
  message: string;
  postId?: string;
  error?: string;
  createdAt: string;
}

export async function fetchLinkedInHistory(): Promise<LinkedInHistoryEntry[]> {
  const res = await apiFetch("/api/linkedin-history");
  if (!res.ok) throw new Error(`Erro ao buscar histórico: ${res.status}`);
  const data = await res.json();
  return data.history || [];
}

export interface LinkedInOAuthResult {
  accessToken: string;
  expiresIn?: number;
  personUrn: string | null;
}

/** Exchanges the ?code=... from LinkedIn's OAuth redirect for an access token + person URN. */
export async function exchangeLinkedInCode(params: { code: string; clientId: string; clientSecret: string; redirectUri: string }): Promise<LinkedInOAuthResult> {
  const res = await apiFetch("/api/linkedin-oauth-exchange", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}
