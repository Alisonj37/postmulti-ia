const BASE_URL = "https://api.getlate.dev/api/v1";

function getApiKey(): string | undefined {
  return (
    import.meta.env.VITE_LATE_API_KEY ||
    localStorage.getItem("multipost_late_key") ||
    undefined
  );
}

function headers(): Record<string, string> {
  const key = getApiKey();
  if (!key) throw new Error("Late API key não configurada. Vá em Configurações para adicionar.");
  return {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
}

// ---------- Accounts ----------

export interface LateAccount {
  _id: string;
  platform: string;
  name?: string;
  username?: string;
  picture?: string;
  status?: string;
}

export async function fetchAccounts(): Promise<LateAccount[]> {
  const res = await fetch(`${BASE_URL}/accounts`, { headers: headers() });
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
  const res = await fetch(`${BASE_URL}/media/presign`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ fileName, fileType }),
  });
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
  accounts: LateAccount[];
  mediaFile?: File | null;
  coverUrl?: string;
  scheduledAt?: string; // ISO string
  publishNow?: boolean;
}

export async function createPost(params: CreatePostParams) {
  const { content, platforms, accounts, mediaFile, coverUrl, scheduledAt, publishNow } = params;

  // Map selected platform names to API account entries
  const platformEntries = platforms
    .map((name) => {
      const apiPlatform = PLATFORM_MAP[name];
      if (!apiPlatform) return null;
      const account = accounts.find((a) => a.platform === apiPlatform);
      if (!account) return null;
      return { platform: apiPlatform, accountId: account._id };
    })
    .filter(Boolean);

  if (platformEntries.length === 0) {
    throw new Error(
      "Nenhuma conta conectada encontrada para as plataformas selecionadas. Conecte suas contas primeiro."
    );
  }

  // Build media items: prefer coverUrl from MarkupGo, fallback to file upload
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

  const res = await fetch(`${BASE_URL}/posts`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Erro ao criar post: ${res.status} – ${text}`);
  }

  return res.json();
}

export function isLateConfigured(): boolean {
  return !!getApiKey();
}
