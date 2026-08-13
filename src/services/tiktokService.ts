// Ponte do navegador para os endpoints do TikTok direto.
//
// Nenhuma credencial passa por aqui em claro: o client_secret é enviado uma
// vez ao servidor no momento de conectar e nunca volta — o GET devolve tudo
// mascarado.

import { apiFetch } from "@/lib/apiClient";

export interface TikTokAccountView {
  id: string;
  label: string;
  clientKey: string;
  clientSecret: string;
  refreshToken: string;
  openId?: string;
  displayName?: string;
  avatarUrl?: string;
  refreshExpiresAt?: string;
}

export type TikTokPrivacy = "PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS" | "FOLLOWER_OF_CREATOR" | "SELF_ONLY";

async function readJson(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Erro ${res.status}`);
  return data;
}

export async function fetchTikTokAccounts(profileId?: string): Promise<{ accounts: TikTokAccountView[]; kvConfigured: boolean }> {
  const q = profileId ? `?profile_id=${encodeURIComponent(profileId)}` : "";
  const data = (await readJson(await apiFetch(`/api/tiktok-accounts${q}`))) as {
    accounts?: TikTokAccountView[];
    kvConfigured?: boolean;
  };
  return { accounts: data.accounts || [], kvConfigured: !!data.kvConfigured };
}

export async function deleteTikTokAccount(id: string): Promise<void> {
  await readJson(
    await apiFetch("/api/tiktok-accounts", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }),
  );
}

/** Passo 1 do login: o servidor monta a URL e devolve o state a conferir na volta. */
export async function startTikTokLogin(clientKey: string, redirectUri: string): Promise<{ url: string; state: string }> {
  return (await readJson(
    await apiFetch("/api/tiktok-oauth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start", clientKey, redirectUri }),
    }),
  )) as { url: string; state: string };
}

export interface TikTokExchangeResult {
  account: { id: string; label: string; displayName?: string; avatarUrl?: string };
  creator: { nickname: string; privacyOptions: TikTokPrivacy[]; maxVideoSeconds?: number } | null;
  creatorProblem?: string;
  aviso?: string;
}

/** Passo 2: o código volta pela URL e o servidor troca por tokens (o segredo nunca sai do servidor). */
export async function exchangeTikTokCode(params: {
  clientKey: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  label?: string;
}): Promise<TikTokExchangeResult> {
  return (await readJson(
    await apiFetch("/api/tiktok-oauth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "exchange", ...params }),
    }),
  )) as TikTokExchangeResult;
}

export interface TikTokPublishParams {
  accountId: string;
  videoUrl: string;
  title: string;
  privacy?: TikTokPrivacy;
  disableComment?: boolean;
  disableDuet?: boolean;
  disableStitch?: boolean;
}

export async function publishToTikTok(params: TikTokPublishParams): Promise<{ publishId: string; warnings: string[]; aviso?: string }> {
  return (await readJson(
    await apiFetch("/api/tiktok-publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    }),
  )) as { publishId: string; warnings: string[]; aviso?: string };
}

export async function fetchTikTokPublishStatus(accountId: string, publishId: string) {
  return (await readJson(
    await apiFetch("/api/tiktok-publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId, publishId }),
    }),
  )) as { status: string; done: boolean; failed: boolean; failReason?: string; publiclyAvailablePostId?: string };
}
