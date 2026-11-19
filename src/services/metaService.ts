// Client for the direct Meta (Facebook/Instagram) Business Manager publishing
// feature. Fully independent from lateService.ts (Zernio) — this talks to
// /api/meta-accounts and /api/meta-publish, using a client's own Page Access
// Token instead of the Zernio API.
import { apiFetch } from "@/lib/apiClient";
import { logUserActivity } from "@/services/activityLogService";

export interface MetaAccount {
  id: string;
  label: string;
  pageId: string;
  pageAccessToken: string; // masked ("••••1234") when returned from GET
  /** Token só do Instagram, quando difere do da Página. Também mascarado no GET. */
  igAccessToken?: string;
  igUserId?: string;
  appId?: string;
  obtainedAt?: string;
  expiresAt?: string;
  neverExpires?: boolean;
  connectionSource?: "oauth" | "manual";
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
  logUserActivity({
    category: "account_connection",
    action: account.id ? "meta_account_updated" : "meta_account_connected",
    title: account.id
      ? `Conta Meta atualizada: ${data.account?.label || account.label || "Página"}`
      : `Conta Meta conectada: ${data.account?.label || account.label || "Página"}`,
    detail: `Page ID: ${data.account?.pageId || account.pageId || "configurado"}${data.account?.igUserId ? ` · IG ID: ${data.account.igUserId}` : ""}`,
    status: "success",
    actor: "user",
    platform: "Meta Business",
  });
  return data.account;
}

export async function deleteMetaAccount(id: string): Promise<void> {
  const res = await apiFetch("/api/meta-accounts", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) throw new Error(`Erro ao remover conta: ${res.status}`);
  logUserActivity({
    category: "account_connection",
    action: "meta_account_removed",
    title: "Conta Meta desconectada",
    detail: `Conta Meta (${id}) removida`,
    status: "warning",
    actor: "user",
    platform: "Meta Business",
  });
}

// ── Login com Facebook — conectar Página/Instagram clicando, sem colar token.

async function metaOAuth<T>(action: string, params: Record<string, unknown>): Promise<T> {
  const res = await apiFetch("/api/meta-oauth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
  return data as T;
}

export function startMetaLogin(redirectUri: string): Promise<{ url: string; state: string }> {
  return metaOAuth("start", { redirectUri });
}

export interface MetaRefreshResult {
  ok: boolean;
  refreshed: boolean;
  method?: "exchange";
  needsOAuth?: boolean;
  url?: string;
  state?: string;
  account?: MetaAccount;
}

export function refreshMetaAccount(accountId: string, redirectUri: string): Promise<MetaRefreshResult> {
  return metaOAuth("refresh", { accountId, redirectUri });
}

export interface MetaLoginPage {
  pageId: string;
  pageName: string;
  hasInstagram: boolean;
  igUsername?: string;
}

export function exchangeMetaCode(code: string, redirectUri: string): Promise<{ sessionKey: string; pages: MetaLoginPage[] }> {
  return metaOAuth("exchange", { code, redirectUri });
}

export async function saveMetaSelectedPages(
  sessionKey: string,
  selections: { pageId: string; label?: string }[],
): Promise<{ ok: boolean; saved: number; accounts: MetaAccount[]; missing: string[] }> {
  const res = await metaOAuth<{ ok: boolean; saved: number; accounts: MetaAccount[]; missing: string[] }>("save", { sessionKey, selections });
  logUserActivity({
    category: "account_connection",
    action: "meta_oauth_connected",
    title: `${res.saved || selections.length} página(s) Meta conectada(s) via OAuth`,
    detail: selections.map((s) => s.label || s.pageId).join(", "),
    status: "success",
    actor: "user",
    platform: "Meta OAuth",
  });
  return res;
}

/** Formato do post, igual nos dois provedores (Meta direta e Zernio) e no MCP. */
export type PostFormat = "feed" | "reel" | "story";
/** Quem publica: a Graph API da Meta direto, ou a fila do Zernio. */
export type PublishProvider = "meta" | "zernio";

export interface MetaPublishParams {
  accountId: string;
  message?: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  /** Várias mídias — carrossel no Instagram, post de várias fotos no Facebook, ou um card por mídia no Story. */
  mediaUrls?: { url: string; type: "image" | "video" }[];
  targets: ("facebook" | "instagram")[];
  /** Padrão "feed" — mantém o comportamento anterior a este campo existir. */
  postType?: PostFormat;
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
  /** Ausente em registros gravados antes deste campo existir — trate como "feed". */
  postType?: PostFormat;
  provider?: PublishProvider;
  mediaUrls?: { url: string; type: "image" | "video" }[];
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
