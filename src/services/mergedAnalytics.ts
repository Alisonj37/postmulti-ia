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
  /**
   * Curtidas somadas — existe separado de `engagement` (que já soma
   * likes+comments+shares) porque o Dashboard troca o card "Cliques" por
   * "Curtidas" quando a fonte é "direct": nenhuma API de rede grátis expõe
   * clique de verdade, mas curtida sim, e mostrar clique zerado ali parecia
   * o aplicativo quebrado.
   */
  likes: number;
}

export interface DailyPoint {
  date: string;
  reach: number;
  engagement: number;
  impressions: number;
}

/**
 * Um post no formato que a tela de Analytics espera na tabela de melhores
 * posts e nas abas por rede.
 *
 * Existe porque a forma anterior (`TopPost`, sem `likes`/`impressions`/
 * `comments`/`shares`/`engagementRate`) deixava a tabela renderizar
 * `formatNumber(post.likes)` com `likes` undefined — isso lança
 * `TypeError` em `n.toLocaleString()`, e como não há error boundary na
 * aplicação a página inteira ficava em branco a partir dali.
 */
export interface AnalyticsPost {
  id: string;
  content: string;
  platform: string;
  publishedAt: string;
  reach: number;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  engagement: number;
  engagementRate: number;
  url?: string;
}

/**
 * Uma rede na aba por plataforma — precisa ter `posts` (lista) e `daily`
 * (série), porque a tela lê `activeData.daily.length` e
 * `activeData.posts.length` sem checar se existem primeiro.
 */
export interface PlatformTotals {
  platform: string;
  accountName: string;
  impressions: number;
  reach: number;
  engagement: number;
  followers: number;
  followersGained: number;
  clicks: number;
  posts: AnalyticsPost[];
  daily: DailyPoint[];
}

export interface AnalyticsShape {
  totals: AnalyticsTotals;
  daily: DailyPoint[];
  platforms: Record<string, PlatformTotals>;
  topPosts: AnalyticsPost[];
}

export type AnalyticsSource = "zernio" | "direct" | "none";

function emptyTotals(): AnalyticsTotals {
  return { impressions: 0, reach: 0, engagement: 0, followers: 0, followersGained: 0, clicks: 0, totalPosts: 0, likes: 0 };
}

/**
 * Algum número diferente de zero? É o que decide se a fonte tem o que mostrar.
 *
 * `totalPosts` fica de fora de propósito: quando a Zernio cai no fallback do
 * endpoint /posts (sem métrica nenhuma), ela ainda devolve uma contagem real
 * de posts — só impressions/reach/engagement/followers é que ficam zerados.
 * Contar `totalPosts` aqui fazia `pickAnalytics` escolher a Zernio zerada só
 * porque havia posts sincronizados, e as contas diretas — que tinham os
 * números de verdade — nunca entravam. Um post existir não é a mesma coisa
 * que ter métrica sobre ele.
 */
export function hasNumbers(t?: Partial<AnalyticsTotals> | null): boolean {
  if (!t) return false;
  return [t.impressions, t.reach, t.engagement, t.followers].some((v) => Number(v || 0) > 0);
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
  const posts: AnalyticsPost[] = [];

  for (const acc of accounts) {
    const t = acc.totals;
    totals.impressions += t.views;
    totals.reach += t.reach;
    totals.engagement += t.engagement;
    totals.followers += acc.followers;
    totals.totalPosts += t.posts;
    totals.likes += t.likes;

    const p = (platforms[acc.platform] ||= {
      platform: acc.platform,
      accountName: acc.label,
      impressions: 0,
      reach: 0,
      engagement: 0,
      followers: 0,
      followersGained: 0,
      clicks: 0,
      posts: [],
      daily: [],
    });
    if (p.accountName !== acc.label && !p.accountName.includes(acc.label)) {
      p.accountName = `${p.accountName}, ${acc.label}`;
    }
    p.impressions += t.views;
    p.reach += t.reach;
    p.engagement += t.engagement;
    p.followers += acc.followers;

    const platformByDay = new Map<string, DailyPoint>(p.daily.map((d) => [d.date, d]));

    for (const post of acc.posts || []) {
      const shaped: AnalyticsPost = {
        id: post.id,
        content: post.content,
        platform: acc.platform,
        publishedAt: post.publishedAt,
        reach: post.reach,
        impressions: post.views,
        likes: post.likes,
        comments: post.comments,
        shares: post.shares,
        engagement: post.engagement,
        engagementRate: post.reach > 0 ? (post.engagement / post.reach) * 100 : 0,
        url: post.url,
      };
      posts.push(shaped);
      p.posts.push(shaped);

      const day = dayOf(post.publishedAt);
      if (day) {
        const point = byDay.get(day) || { date: day, reach: 0, engagement: 0, impressions: 0 };
        point.reach += post.reach;
        point.engagement += post.engagement;
        point.impressions += post.views;
        byDay.set(day, point);

        const platformPoint = platformByDay.get(day) || { date: day, reach: 0, engagement: 0, impressions: 0 };
        platformPoint.reach += post.reach;
        platformPoint.engagement += post.engagement;
        platformPoint.impressions += post.views;
        platformByDay.set(day, platformPoint);
      }
    }

    p.daily = [...platformByDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  for (const p of Object.values(platforms)) {
    p.posts.sort((a, b) => b.engagement - a.engagement);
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
