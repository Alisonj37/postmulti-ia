export type ContentBatchKind = "news" | "article" | "review";
export type ContentBatchPublishMode = "draft" | "publish";
export type ContentBatchStatus = "queued" | "running" | "completed" | "partial" | "failed" | "cancelled";
export type ContentBatchItemStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface ContentBatchItem {
  id: string;
  topic: string;
  keyword?: string;
  status: ContentBatchItemStatus;
  attempts: number;
  lastError?: string | null;
  postUrl?: string | null;
  createdAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
}

export interface ContentBatch {
  id: string;
  siteId: string;
  siteLabel?: string;
  kind: ContentBatchKind;
  publishMode: ContentBatchPublishMode;
  categories: string[];
  audience?: string;
  sourceMaterial?: string;
  items: ContentBatchItem[];
  status: ContentBatchStatus;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  lastError?: string | null;
}

export const CONTENT_BATCHES_KEY = "content_studio:bulk_batches:v1";
export const MAX_BATCH_ITEMS = 20;
export const MAX_BATCH_SOURCE_CHARS = 12000;
export const MAX_BATCH_ATTEMPTS = 3;

export function validateContentBatch(input: Partial<ContentBatch>): string | null {
  if (!input.siteId?.trim()) return "Escolha o site de destino.";
  if (!input.kind || !["news", "article", "review"].includes(input.kind)) return "Tipo de conteúdo inválido.";
  if (!input.publishMode || !["draft", "publish"].includes(input.publishMode)) return "Modo de publicação inválido.";
  if (!Array.isArray(input.items) || input.items.length === 0) return "Adicione pelo menos um tema.";
  if (input.items.length > MAX_BATCH_ITEMS) return `O lote aceita no máximo ${MAX_BATCH_ITEMS} temas por vez.`;
  if (input.items.some((item) => !item.topic?.trim())) return "Todos os temas precisam ter texto.";
  return null;
}

export function batchStatusFromItems(items: ContentBatchItem[], cancelled = false): ContentBatchStatus {
  if (cancelled) return "cancelled";
  if (items.some((item) => item.status === "running")) return "running";
  if (items.some((item) => item.status === "queued")) return "queued";
  const succeeded = items.filter((item) => item.status === "succeeded").length;
  const failed = items.filter((item) => item.status === "failed").length;
  if (succeeded > 0 && failed > 0) return "partial";
  if (succeeded > 0) return "completed";
  return "failed";
}
