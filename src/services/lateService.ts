import { supabase } from "@/integrations/supabase/client";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

/** Call the late-proxy edge function instead of Late API directly */
async function lateProxy(path: string, method: "GET" | "POST" = "GET", body?: unknown): Promise<Response> {
  const url = `${SUPABASE_URL}/functions/v1/late-proxy?path=${encodeURIComponent(path)}`;
  const options: RequestInit = {
    method,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      "Content-Type": "application/json",
    },
  };
  if (body) options.body = JSON.stringify(body);
  return fetch(url, options);
}

// ---------- Accounts ----------

export interface ZernioAccount {
  _id: string;
  platform: string;
  name?: string;
  username?: string;
  picture?: string;
  status?: string;
}

/** @deprecated Use ZernioAccount instead */
export type LateAccount = ZernioAccount;

export async function fetchAccounts(): Promise<ZernioAccount[]> {
  const res = await lateProxy("accounts");
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Erro ao buscar contas: ${res.status} – ${text}`);
  }
  const data = await res.json();
  return data.accounts ?? [];
}

// ---------- Media Upload ----------

async function getPresignedUrl(
  fileName: string,
  fileType: string
): Promise<{ uploadUrl: string; publicUrl: string }> {
  const res = await lateProxy("media/presign", "POST", { fileName, fileType });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Erro presign: ${res.status} – ${text}`);
  }
  return res.json();
}

export async function uploadMedia(file: File): Promise<string> {
  const { uploadUrl, publicUrl } = await getPresignedUrl(file.name, file.type);

  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });

  if (!putRes.ok) {
    throw new Error(`Erro ao enviar mídia: ${putRes.status}`);
  }

  return publicUrl;
}

// ---------- Posts ----------

const PLATFORM_MAP: Record<string, string> = {
  Instagram: "instagram",
  Facebook: "facebook",
  TikTok: "tiktok",
  LinkedIn: "linkedin",
  YouTube: "youtube",
  X: "twitter",
  Pinterest: "pinterest",
};

interface CreatePostParams {
  content: string;
  platforms: string[];
  accounts: ZernioAccount[];
  selectedAccountIds?: string[];
  mediaFile?: File | null;
  coverUrl?: string;
  scheduledAt?: string;
  publishNow?: boolean;
}

export async function createPost(params: CreatePostParams) {
  const { content, platforms, accounts, selectedAccountIds, mediaFile, coverUrl, scheduledAt, publishNow } = params;

  let platformEntries: { platform: string; accountId: string }[];

  if (selectedAccountIds && selectedAccountIds.length > 0) {
    // Use explicitly selected accounts
    platformEntries = selectedAccountIds
      .map((id) => {
        const account = accounts.find((a) => a._id === id);
        if (!account) return null;
        return { platform: account.platform, accountId: account._id };
      })
      .filter(Boolean) as { platform: string; accountId: string }[];
  } else {
    // Legacy: match by platform name
    platformEntries = platforms
      .map((name) => {
        const apiPlatform = PLATFORM_MAP[name];
        if (!apiPlatform) return null;
        const account = accounts.find((a) => a.platform === apiPlatform);
        if (!account) return null;
        return { platform: apiPlatform, accountId: account._id };
      })
      .filter(Boolean) as { platform: string; accountId: string }[];
  }

  if (platformEntries.length === 0) {
    throw new Error(
      "Nenhuma conta conectada encontrada para as plataformas selecionadas. Conecte suas contas primeiro."
    );
  }

  let mediaItems: { url: string; type: string }[] | undefined;
  if (coverUrl) {
    mediaItems = [{ url: coverUrl, type: "image" }];
  } else if (mediaFile) {
    const publicUrl = await uploadMedia(mediaFile);
    const type = mediaFile.type.startsWith("video/") ? "video" : "image";
    mediaItems = [{ url: publicUrl, type }];
  }

  const body: Record<string, unknown> = {
    content,
    platforms: platformEntries,
  };

  if (mediaItems) body.mediaItems = mediaItems;
  if (publishNow) body.publishNow = true;
  if (scheduledAt) {
    body.scheduledFor = scheduledAt;
    body.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  const res = await lateProxy("posts", "POST", body);

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Erro ao criar post: ${res.status} – ${text}`);
  }

  return res.json();
}

export function isLateConfigured(): boolean {
  // With edge function proxy, the key is server-side — always "configured"
  return true;
}
