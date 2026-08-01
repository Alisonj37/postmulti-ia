// Client for the direct Meta (Facebook/Instagram) Business Manager publishing
// feature. Fully independent from lateService.ts (Zernio) — this talks to
// /api/meta-accounts and /api/meta-publish, using a client's own Page Access
// Token instead of the Zernio API.
import { apiFetch } from "@/lib/apiClient";

export interface MetaAccount {
  id: string;
  label: string;
  pageId: string;
  pageAccessToken: string; // masked ("••••1234") when returned from GET
  /** Token só do Instagram, quando difere do da Página. Também mascarado no GET. */
  igAccessToken?: string;
  igUserId?: string;
  appId?: string;
}

/** Omitting profileId uses the active profile; pass "all" to bypass the filter (the Perfis page needs every account). */
export async function fetchMetaAccounts(profileId?: string): Promise<{ kvConfigured: boolean; accounts: MetaAccount[] }> {
  const res = await apiFetch("/api/meta-accounts" + (profileId ? `?profile_id=${encodeURIComponent(profileId)}` : ""));
  if (!res.ok) throw new Error(`Erro ao buscar contas Meta: ${res.status}`);
  return res.json();
}

export async function saveMetaAccount(account: Partial<MetaAccount>): Promise<MetaAccount> {
  const res = await apiFetch("/api/meta-accounts", {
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

export async function deleteMetaAccount(id: string): Promise<void> {
  const res = await apiFetch("/api/meta-accounts", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) throw new Error(`Erro ao remover conta: ${res.status}`);
}

export interface MetaPublishParams {
  accountId: string;
  message?: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  /** Várias mídias — carrossel no Instagram, post de várias fotos no Facebook. */
  mediaUrls?: { url: string; type: "image" | "video" }[];
  targets: ("facebook" | "instagram")[];
  scheduledAt?: string;
}

export interface MetaPublishResult {
  ok: boolean;
  results?: Record<string, unknown>;
  errors?: Record<string, string>;
  error?: string;
}

export async function publishToMeta(params: MetaPublishParams): Promise<MetaPublishResult> {
  const res = await apiFetch("/api/meta-publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as MetaPublishResult;
  if (!res.ok && !data.results) {
    throw new Error(data.error || `Erro ${res.status}`);
  }
  return data;
}

export interface MetaHistoryEntry {
  id: string;
  accountId?: string;
  accountLabel: string;
  message: string;
  targets: ("facebook" | "instagram")[];
  mediaType?: "image" | "video";
  scheduledAt?: string;
  success: Record<string, boolean>;
  errors?: Record<string, string>;
  createdAt: string;
}

export async function fetchMetaHistory(): Promise<MetaHistoryEntry[]> {
  const res = await apiFetch("/api/meta-history");
  if (!res.ok) throw new Error(`Erro ao buscar histórico: ${res.status}`);
  const data = await res.json();
  return data.history || [];
}

/**
 * Apaga registros do histórico — por id, ou todos os que falharam por completo.
 *
 * Limpa só o REGISTRO no aplicativo: uma tentativa que falhou não publicou
 * nada, então não há o que remover na rede.
 */
export async function deleteMetaHistory(opts: { ids?: string[]; onlyFailed?: boolean }): Promise<MetaHistoryEntry[]> {
  const res = await apiFetch("/api/meta-history", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(opts),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Erro ao apagar histórico: ${res.status}`);
  return data.history || [];
}
