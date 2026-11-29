// Fila de agendamentos diretos — permite agendar em TODOS os canais diretos
// (Instagram, Facebook, Stories, LinkedIn e YouTube) mesmo quando a API oficial
// da rede não possui agendamento nativo (caso do Instagram, LinkedIn e Stories).
//
// Cada conta tem sua própria chave no KV (`scheduled_direct_posts`), e o cron
// que já roda em `/api/process-comment-queue` varre todas as contas liberadas e
// publica os itens vencidos na hora certa.

import { readList, writeList, type KVNamespace } from "./kvStore";
import { publishToMetaTargets, type MetaPostType } from "./metaGraph";
import { publishToLinkedIn } from "./linkedinApi";
import { publishToYouTube } from "./youtubeApi";
import { recordHistory as appendHistory } from "./historyStore";
import { recordServerActivity } from "./activityLog";

export const SCHEDULED_DIRECT_POSTS_KEY = "scheduled_direct_posts";
const MAX_STORED_ITEMS = 120;

export type ScheduledDirectPlatform = "meta" | "linkedin" | "youtube";
export type ScheduledDirectStatus = "pending" | "published" | "failed";

export interface ScheduledDirectMediaItem {
  url: string;
  type: "image" | "video";
}

export interface ScheduledDirectPost {
  id: string;
  platform: ScheduledDirectPlatform;
  accountId: string;
  accountLabel: string;
  /** Destinos da Meta quando platform === "meta". */
  targets?: ("facebook" | "instagram")[];
  postType?: MetaPostType;
  message: string;
  title?: string;
  tags?: string[];
  mediaUrls?: ScheduledDirectMediaItem[];
  scheduledAt: string; // ISO UTC
  status: ScheduledDirectStatus;
  error?: string;
  createdAt: string;
  processedAt?: string;
}

export interface EnqueueScheduledDirectInput {
  platform: ScheduledDirectPlatform;
  accountId: string;
  accountLabel?: string;
  targets?: ("facebook" | "instagram")[];
  postType?: MetaPostType;
  message?: string;
  title?: string;
  tags?: string[];
  mediaUrls?: ScheduledDirectMediaItem[];
  scheduledAt: string;
}

interface StoredMetaAccount {
  id: string;
  label: string;
  pageId: string;
  pageAccessToken: string;
  igAccessToken?: string;
  igUserId?: string;
}

interface StoredLinkedInAccount {
  id: string;
  label: string;
  accessToken: string;
  authorUrn: string;
}

interface StoredYouTubeAccount {
  id: string;
  label: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export function normalizeScheduledIso(raw: string): string | null {
  const trimmed = (raw || "").trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export async function listScheduledDirectPosts(kv: KVNamespace | undefined): Promise<ScheduledDirectPost[]> {
  const list = await readList<ScheduledDirectPost>(kv, SCHEDULED_DIRECT_POSTS_KEY);
  return list.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

export async function enqueueScheduledDirectPost(
  kv: KVNamespace | undefined,
  input: EnqueueScheduledDirectInput,
  now = new Date(),
): Promise<ScheduledDirectPost> {
  if (!kv) throw new Error("Armazenamento (KV) não configurado no Cloudflare");
  const iso = normalizeScheduledIso(input.scheduledAt);
  if (!iso) throw new Error("A data de agendamento é inválida.");
  if (new Date(iso).getTime() <= now.getTime()) {
    throw new Error("O horário do agendamento já passou. Escolha um horário no futuro.");
  }
  if (!input.accountId?.trim()) {
    throw new Error("accountId é obrigatório para agendar.");
  }

  const item: ScheduledDirectPost = {
    id: `sched-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    platform: input.platform,
    accountId: input.accountId,
    accountLabel: (input.accountLabel || input.platform).trim(),
    targets: input.targets?.length ? input.targets : undefined,
    postType: input.postType,
    message: input.message || "",
    title: input.title,
    tags: input.tags,
    mediaUrls: input.mediaUrls?.length ? input.mediaUrls : undefined,
    scheduledAt: iso,
    status: "pending",
    createdAt: now.toISOString(),
  };

  const existing = await readList<ScheduledDirectPost>(kv, SCHEDULED_DIRECT_POSTS_KEY);
  const next = [...existing, item].slice(-MAX_STORED_ITEMS);
  await writeList(kv, SCHEDULED_DIRECT_POSTS_KEY, next);

  const channelDesc =
    input.platform === "meta"
      ? (input.targets?.length ? input.targets.join(", ") : "meta")
      : input.platform;

  await recordServerActivity(kv, {
    category: "post_creation",
    action: "post_scheduled",
    title: `Post agendado na fila (${item.accountLabel})`,
    detail: `${(item.message || item.title || "").slice(0, 100)} · ${iso}`,
    status: "success",
    actor: "user",
    platform: channelDesc,
  });

  return item;
}

export async function cancelScheduledDirectPost(
  kv: KVNamespace | undefined,
  id: string,
): Promise<{ removed: boolean; items: ScheduledDirectPost[] }> {
  if (!kv) throw new Error("Armazenamento (KV) não configurado no Cloudflare");
  const list = await readList<ScheduledDirectPost>(kv, SCHEDULED_DIRECT_POSTS_KEY);
  const next = list.filter((item) => item.id !== id);
  const removed = next.length !== list.length;
  if (removed) {
    await writeList(kv, SCHEDULED_DIRECT_POSTS_KEY, next);
  }
  return { removed, items: next.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)) };
}

async function executeScheduledItem(kv: KVNamespace, item: ScheduledDirectPost): Promise<void> {
  if (item.platform === "meta") {
    const accounts = await readList<StoredMetaAccount>(kv, "meta_accounts");
    const account = accounts.find((a) => a.id === item.accountId);
    if (!account) throw new Error("Conta Meta não encontrada para publicar o agendamento.");
    const targets: ("facebook" | "instagram")[] =
      item.targets && item.targets.length > 0 ? item.targets : ["facebook"];

    const { results, errors } = await publishToMetaTargets(
      {
        pageId: account.pageId,
        pageAccessToken: account.pageAccessToken,
        igUserId: account.igUserId,
        igAccessToken: account.igAccessToken,
        label: account.label,
        message: item.message,
        mediaUrls: item.mediaUrls,
        postType: item.postType ?? "feed",
      },
      targets,
    );

    const hasResults = Object.keys(results).length > 0;
    const hasErrors = Object.keys(errors).length > 0;
    await appendHistory(kv, "meta_post_history", {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: item.accountId,
      accountLabel: account.label,
      message: item.message.slice(0, 280),
      targets,
      postType: item.postType ?? "feed",
      provider: "meta",
      mediaUrls: item.mediaUrls,
      scheduledAt: item.scheduledAt,
      success: Object.fromEntries(targets.map((t) => [t, !!results[t]])),
      errors: hasErrors ? errors : undefined,
      createdAt: new Date().toISOString(),
    });

    if (!hasResults || hasErrors) {
      const detail = Object.entries(errors)
        .map(([k, v]) => `${k}: ${v}`)
        .join(" · ");
      throw new Error(detail || "Falha ao publicar post agendado na Meta.");
    }
    return;
  }

  if (item.platform === "linkedin") {
    const accounts = await readList<StoredLinkedInAccount>(kv, "linkedin_accounts");
    const account = accounts.find((a) => a.id === item.accountId);
    if (!account) throw new Error("Conta do LinkedIn não encontrada para publicar o agendamento.");
    const imageUrls = (item.mediaUrls || []).filter((m): m is { url: string; type: "image" } => m.type === "image");
    const result = await publishToLinkedIn({
      accessToken: account.accessToken,
      authorUrn: account.authorUrn,
      message: item.message,
      mediaUrls: imageUrls.length > 0 ? imageUrls : undefined,
    });

    await appendHistory(kv, "linkedin_post_history", {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: item.accountId,
      accountLabel: account.label,
      message: item.message.slice(0, 280),
      postId: result.id,
      createdAt: new Date().toISOString(),
    });
    return;
  }

  if (item.platform === "youtube") {
    const accounts = await readList<StoredYouTubeAccount>(kv, "youtube_accounts");
    const account = accounts.find((a) => a.id === item.accountId);
    if (!account) throw new Error("Conta do YouTube não encontrada para publicar o agendamento.");
    const video = (item.mediaUrls || []).find((m) => m.type === "video");
    if (!video) throw new Error("Vídeo ausente para publicar o agendamento no YouTube.");
    const result = await publishToYouTube(
      { clientId: account.clientId, clientSecret: account.clientSecret, refreshToken: account.refreshToken },
      {
        videoUrl: video.url,
        title: (item.title || item.message.split("\n")[0] || "Vídeo").slice(0, 100),
        description: item.message,
        tags: item.tags,
        privacyStatus: "public",
      },
    );
    await appendHistory(kv, "youtube_post_history", {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: item.accountId,
      accountLabel: account.label,
      title: (item.title || item.message.split("\n")[0] || "Vídeo").slice(0, 100),
      scheduledAt: item.scheduledAt,
      videoId: result.videoId,
      url: result.url,
      createdAt: new Date().toISOString(),
    });
  }
}

export async function processDueScheduledPosts(
  kv: KVNamespace | undefined,
  now = new Date(),
): Promise<{ processed: number; failed: number; remaining: number }> {
  if (!kv) return { processed: 0, failed: 0, remaining: 0 };
  const list = await readList<ScheduledDirectPost>(kv, SCHEDULED_DIRECT_POSTS_KEY);
  if (list.length === 0) return { processed: 0, failed: 0, remaining: 0 };

  let processed = 0;
  let failed = 0;
  let changed = false;
  const nowMs = now.getTime();
  const updated: ScheduledDirectPost[] = [];

  for (const item of list) {
    if (item.status !== "pending") {
      updated.push(item);
      continue;
    }
    const dueMs = new Date(item.scheduledAt).getTime();
    if (!Number.isFinite(dueMs) || dueMs > nowMs) {
      updated.push(item);
      continue;
    }

    changed = true;
    try {
      await executeScheduledItem(kv, item);
      processed++;
      updated.push({ ...item, status: "published", processedAt: now.toISOString(), error: undefined });
      await recordServerActivity(kv, {
        category: "post_creation",
        action: "post_published",
        title: `Post agendado publicado (${item.accountLabel})`,
        detail: (item.message || item.title || "").slice(0, 110),
        status: "success",
        actor: "automation",
        platform: item.platform,
      });
    } catch (err) {
      failed++;
      const message = err instanceof Error ? err.message : "Erro desconhecido";
      updated.push({ ...item, status: "failed", processedAt: now.toISOString(), error: message });
      await recordServerActivity(kv, {
        category: "post_creation",
        action: "post_failed",
        title: `Falha no post agendado (${item.accountLabel})`,
        detail: message.slice(0, 140),
        status: "error",
        actor: "automation",
        platform: item.platform,
      });
    }
  }

  if (changed) {
    await writeList(kv, SCHEDULED_DIRECT_POSTS_KEY, updated.slice(-MAX_STORED_ITEMS));
  }

  const remaining = updated.filter((item) => item.status === "pending").length;
  return { processed, failed, remaining };
}
