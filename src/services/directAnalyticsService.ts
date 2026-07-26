// Métricas lidas direto das APIs das redes, sem a Zernio.
// O servidor faz as chamadas (os tokens ficam no KV, nunca no navegador).

import { apiFetch } from "@/lib/apiClient";

export interface DirectPostMetrics {
  id: string;
  content: string;
  publishedAt: string;
  url?: string;
  likes: number;
  comments: number;
  shares: number;
  views: number;
  reach: number;
  engagement: number;
}

export interface DirectTotals {
  posts: number;
  likes: number;
  comments: number;
  shares: number;
  views: number;
  reach: number;
  engagement: number;
}

export interface DirectAccountAnalytics {
  source: "meta" | "youtube" | "linkedin";
  platform: string;
  accountId: string;
  label: string;
  followers: number;
  totals: DirectTotals;
  posts: DirectPostMetrics[];
  error?: string;
  warning?: string;
}

export interface DirectAnalyticsResponse {
  accounts: DirectAccountAnalytics[];
  totals: (DirectTotals & { followers: number }) | null;
  days?: number;
  profileId?: string;
  cachedAt?: string;
  reason?: string;
}

export async function fetchDirectAnalytics(
  opts: { days?: number; refresh?: boolean } = {}
): Promise<DirectAnalyticsResponse> {
  const params = new URLSearchParams();
  if (opts.days) params.set("days", String(opts.days));
  if (opts.refresh) params.set("refresh", "true");
  const qs = params.toString();
  const res = await apiFetch(`/api/direct-analytics${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(`Erro ${res.status} ao buscar métricas diretas`);
  return res.json();
}
