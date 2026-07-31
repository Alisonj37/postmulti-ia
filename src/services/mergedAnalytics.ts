// Junta as duas fontes de métricas do aplicativo numa forma só.
//
// O Dashboard e a página de Analytics sempre leram /api/fetch-analytics, que
// passa pela Zernio — e o /analytics da Zernio responde HTTP 402 nesta conta.
// Resultado: os painéis mostravam zero mesmo com as contas diretas (Meta,
// YouTube, LinkedIn) devolvendo números de verdade em /api/direct-analytics.
//
// Aqui as duas respostas viram o mesmo formato e uma escolha explícita decide
// qual aparece.

import type { DirectAnalyticsResponse, DirectAccountAnalytics } from "./directAnalyticsService";

export interface AnalyticsTotals {
  impressions: number;
  reach: number;
  engagement: number;
  followers: number;
  followersGained: number;
  clicks: number;
  totalPosts: number;
}

export interface DailyPoint {
  date: string;
  reach: number;
  engagement: number;
  impressions: number;
}

export interface PlatformTotals {
  impressions: number;
  reach: number;
  engagement: number;
  followers: number;
  posts: number;
}

export interface TopPost {
  id: string;
  content: string;
  platform: string;
  publishedAt: string;
  reach: number;
  engagement: number;
  url?: string;
}

export interface AnalyticsShape {
  totals: AnalyticsTotals;
  daily: DailyPoint[];
  platforms: Record<string, PlatformTotals>;
  topPosts: TopPost[];
}

export type AnalyticsSource = "zernio" | "direct" | "none";

function emptyTotals(): AnalyticsTotals {
  return { impressions: 0, reach: 0, engagement: 0, followers: 0, followersGained: 0, clicks: 0, totalPosts: 0 };
}

/** Algum número diferente de zero? É o que decide se a fonte tem o que mostrar. */
export function hasNumbers(t?: Partial<AnalyticsTotals> | null): boolean {
  if (!t) return false;
  return [t.impressions, t.reach, t.engagement, t.followers, t.totalPosts].some((v) => Number(v || 0) > 0);
}

/** Só a data (YYYY-MM-DD) — é a chave da série diária. */
function dayOf(iso: string): string {
  return (iso || "").slice(0, 10);
}

/**
 * Converte a resposta das contas diretas para o formato das telas.
 *
 * A série diária é montada a partir dos posts, porque as APIs das redes não
 * devolvem histórico por dia sem permissões de insights que essas contas não
 * têm. É menos do que a Zernio prometia, mas é real — e um gráfico com o
 * engajamento verdadeiro vale mais que uma linha reta em zero.
 */
export function directToAnalyticsShape(direct: DirectAnalyticsResponse): AnalyticsShape {
  const accounts: DirectAccountAnalytics[] = direct.accounts || [];
  const totals = emptyTotals();
  const platforms: Record<string, PlatformTotals> = {};
  const byDay = new Map<string, DailyPoint>();
  const posts: TopPost[] = [];

  for (const acc of accounts) {
    const t = acc.totals;
    totals.impressions += t.views;
    totals.reach += t.reach;
    totals.engagement += t.engagement;
    totals.followers += acc.followers;
    totals.totalPosts += t.posts;

    const p = (platforms[acc.platform] ||= { impressions: 0, reach: 0, engagement: 0, followers: 0, posts: 0 });
    p.impressions += t.views;
    p.reach += t.reach;
    p.engagement += t.engagement;
    p.followers += acc.followers;
    p.posts += t.posts;

    for (const post of acc.posts || []) {
      const day = dayOf(post.publishedAt);
      if (day) {
        const point = byDay.get(day) || { date: day, reach: 0, engagement: 0, impressions: 0 };
        point.reach += post.reach;
        point.engagement += post.engagement;
        point.impressions += post.views;
        byDay.set(day, point);
      }
      posts.push({
        id: post.id,
        content: post.content,
        platform: acc.platform,
        publishedAt: post.publishedAt,
        reach: post.reach,
        engagement: post.engagement,
        url: post.url,
      });
    }
  }

  return {
    totals,
    daily: [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
    platforms,
    topPosts: posts.sort((a, b) => b.engagement - a.engagement).slice(0, 10),
  };
}

/**
 * Escolhe qual fonte mostrar.
 *
 * Somar as duas seria errado: as mesmas redes costumam estar ligadas nos dois
 * caminhos, e o total sairia dobrado. A regra é simples e defensável — a Zernio
 * manda quando tem números; sem eles, entram as contas diretas.
 */
export function pickAnalytics(
  zernioTotals: Partial<AnalyticsTotals> | undefined,
  direct: DirectAnalyticsResponse | null,
): { source: AnalyticsSource; fallback: AnalyticsShape | null } {
  if (hasNumbers(zernioTotals)) return { source: "zernio", fallback: null };
  if (!direct) return { source: "none", fallback: null };
  const shape = directToAnalyticsShape(direct);
  return hasNumbers(shape.totals) ? { source: "direct", fallback: shape } : { source: "none", fallback: null };
}
