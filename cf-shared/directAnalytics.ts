// Métricas lidas direto das APIs das redes, sem passar pela Zernio.
//
// Por que existe: o endpoint /analytics da Zernio responde HTTP 402 (Payment
// Required) na conta do usuário, então nenhuma métrica chega por lá. As contas
// diretas (Meta Business, YouTube, LinkedIn) já têm token próprio guardado no
// KV — e as APIs delas devolvem os números de graça.
//
// Regra de ouro deste módulo: uma conta que falha nunca derruba as outras.
// Cada fonte devolve o próprio `error`, e um erro de permissão vira uma
// mensagem que diz o que reautorizar — não um painel vazio sem explicação.
//
// Escolha deliberada de endpoints: os que exigem MENOS permissão primeiro.
// Curtidas e comentários vêm nas próprias arestas /posts e /media do Graph,
// sem precisar de insights. Alcance e impressões exigem permissões extras, e
// por isso são tentados à parte: se falharem, o resto continua valendo.

import { refreshGoogleAccessToken } from "./googleAuth";
import { GraphError, explainGraphError } from "./graphErrors";

export { GraphError, explainGraphError } from "./graphErrors";

const GRAPH = "https://graph.facebook.com/v21.0";
const YT = "https://www.googleapis.com/youtube/v3";
const LINKEDIN_VERSION = "202601";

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
  /** The account produced nothing usable — says why, in Portuguese. */
  error?: string;
  /** Partial data: the basics came through but something extra didn't. */
  warning?: string;
}

const MAX_POSTS = 25;

function emptyTotals(): DirectTotals {
  return { posts: 0, likes: 0, comments: 0, shares: 0, views: 0, reach: 0, engagement: 0 };
}

function sumTotals(posts: DirectPostMetrics[]): DirectTotals {
  const t = emptyTotals();
  t.posts = posts.length;
  for (const p of posts) {
    t.likes += p.likes;
    t.comments += p.comments;
    t.shares += p.shares;
    t.views += p.views;
    t.reach += p.reach;
    t.engagement += p.engagement;
  }
  return t;
}

function engagementOf(likes: number, comments: number, shares: number): number {
  return likes + comments + shares;
}

/** Graph errors carry the useful text in error.message — surface it verbatim. */
async function graphGet(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const url = new URL(`${GRAPH}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url.toString());
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || data.error) {
    const err = data.error as { message?: string; code?: number } | undefined;
    throw new GraphError(err?.message || `Graph API erro ${res.status}`, Number(err?.code || res.status));
  }
  return data;
}

/**
 * Nomes candidatos para cada número que a gente quer da página.
 *
 * O Meta aposenta métricas de Página de tempos em tempos, e pedir uma que não
 * existe mais devolve "(#100) The value must be a valid insights metric" — que
 * é o erro que apareceu no painel. Antes as duas métricas iam no mesmo pedido,
 * então UMA aposentada derrubava as DUAS e a página ficava sem alcance e sem
 * impressões. Agora cada uma vai sozinha e a lista dá alternativas: a primeira
 * que responder vence.
 */
const PAGE_METRIC_CANDIDATES: { field: "views" | "reach"; names: string[] }[] = [
  { field: "views", names: ["page_impressions", "page_views_total"] },
  { field: "reach", names: ["page_impressions_unique", "page_daily_follows_unique"] },
];

/** Lê uma métrica isolada. Devolve null quando o Meta não reconhece o nome. */
async function readPageMetric(
  pageId: string,
  token: string,
  metric: string,
): Promise<{ value: number } | { failure: string }> {
  try {
    const res = await graphGet(`${pageId}/insights`, {
      metric,
      period: "days_28",
      access_token: token,
    });
    const entry = ((res.data as Record<string, unknown>[]) || [])[0];
    const values = (entry?.values as Record<string, number>[]) || [];
    // A série vem em ordem cronológica; o último ponto é o número atual.
    return { value: Number(values[values.length - 1]?.value || 0) };
  } catch (e) {
    return { failure: e instanceof Error ? e.message : "erro" };
  }
}

/**
 * Lê uma métrica de conta do Instagram, somando a janela de dias pedida.
 *
 * A versão antiga do endpoint (`period=day` com `values[]`) foi aposentada
 * pelo Meta para várias métricas; a atual exige `metric_type=total_value` e
 * devolve um único `total_value.value` para o intervalo `since`/`until`. As
 * duas formas são lidas aqui porque contas antigas ainda podem responder na
 * forma antiga.
 */
async function readIgAccountMetric(
  igUserId: string,
  token: string,
  metric: string,
  sinceIso: string,
): Promise<{ value: number } | { failure: string }> {
  try {
    const res = await graphGet(`${igUserId}/insights`, {
      metric,
      period: "day",
      metric_type: "total_value",
      since: sinceIso.slice(0, 10),
      until: new Date().toISOString().slice(0, 10),
      access_token: token,
    });
    const entry = ((res.data as Record<string, unknown>[]) || [])[0];
    const totalValue = (entry?.total_value as Record<string, unknown> | undefined)?.value;
    if (totalValue !== undefined) return { value: Number(totalValue) };
    const values = (entry?.values as Record<string, number>[]) || [];
    if (values.length > 0) return { value: values.reduce((sum, v) => sum + Number(v.value || 0), 0) };
    return { value: 0 };
  } catch (e) {
    return { failure: e instanceof Error ? e.message : "erro" };
  }
}

/**
 * Candidatos de métrica de conta do Instagram, na mesma lógica da Página do
 * Facebook: o Meta aposenta nomes com o tempo, então cada campo tenta uma
 * lista, e o primeiro que responder vence.
 */
const IG_ACCOUNT_METRIC_CANDIDATES: { field: "views" | "reach"; names: string[] }[] = [
  { field: "reach", names: ["reach"] },
  { field: "views", names: ["impressions", "views"] },
];

// ---------------------------------------------------------------- Facebook

export async function fetchFacebookAnalytics(
  account: { id: string; label: string; pageId: string; pageAccessToken: string },
  sinceIso: string
): Promise<DirectAccountAnalytics> {
  const base: DirectAccountAnalytics = {
    source: "meta",
    platform: "facebook",
    accountId: account.id,
    label: account.label,
    followers: 0,
    totals: emptyTotals(),
    posts: [],
  };

  try {
    const page = await graphGet(account.pageId, {
      fields: "fan_count,followers_count",
      access_token: account.pageAccessToken,
    });
    base.followers = Number(page.followers_count || page.fan_count || 0);
  } catch (e) {
    base.warning = `Seguidores indisponíveis: ${explainGraphError(e, account.label)}`;
  }

  try {
    // likes.summary / comments.summary give the counts without the Insights
    // permission — this is the part that works on almost any Page token.
    const feed = await graphGet(`${account.pageId}/posts`, {
      fields: "id,message,created_time,permalink_url,shares,likes.summary(true),comments.summary(true)",
      limit: String(MAX_POSTS),
      since: sinceIso,
      access_token: account.pageAccessToken,
    });
    const items = (feed.data as Record<string, unknown>[]) || [];
    base.posts = items.map((it) => {
      const likes = Number(((it.likes as Record<string, unknown>)?.summary as Record<string, number>)?.total_count || 0);
      const comments = Number(((it.comments as Record<string, unknown>)?.summary as Record<string, number>)?.total_count || 0);
      const shares = Number((it.shares as Record<string, number>)?.count || 0);
      return {
        id: String(it.id || ""),
        content: String(it.message || "").slice(0, 120),
        publishedAt: String(it.created_time || ""),
        url: it.permalink_url ? String(it.permalink_url) : undefined,
        likes,
        comments,
        shares,
        views: 0,
        reach: 0,
        engagement: engagementOf(likes, comments, shares),
      };
    });
    base.totals = sumTotals(base.posts);
  } catch (e) {
    base.error = explainGraphError(e, account.label);
    return base;
  }

  // Alcance e impressões são um bônus sobre dados que já se sustentam sozinhos:
  // cada métrica é pedida à parte para que uma falha não leve a outra junto.
  const insightFailures: string[] = [];
  for (const { field, names } of PAGE_METRIC_CANDIDATES) {
    for (const name of names) {
      const r = await readPageMetric(account.pageId, account.pageAccessToken, name);
      if ("value" in r) {
        base.totals[field] = r.value;
        break;
      }
      insightFailures.push(`${name}: ${r.failure}`);
    }
  }
  if (insightFailures.length > 0 && base.totals.views === 0 && base.totals.reach === 0) {
    // Dizer QUAL nome o Meta recusou é o que permite corrigir depois — a
    // mensagem genérica de "falta permissão" escondia uma métrica aposentada.
    base.warning = [base.warning, `Sem alcance/impressões — ${insightFailures.join(" · ")}`]
      .filter(Boolean)
      .join(" · ");
  }

  return base;
}

// --------------------------------------------------------------- Instagram

export async function fetchInstagramAnalytics(
  account: { id: string; label: string; igUserId: string; pageAccessToken: string; igAccessToken?: string },
  sinceIso: string
): Promise<DirectAccountAnalytics> {
  // Quando a conta tem token próprio de Instagram, é ele que vale — o da
  // Página pode não ter alcance sobre a conta do Instagram, e vice-versa.
  const igToken = account.igAccessToken || account.pageAccessToken;
  const base: DirectAccountAnalytics = {
    source: "meta",
    platform: "instagram",
    accountId: account.id,
    label: account.label,
    followers: 0,
    totals: emptyTotals(),
    posts: [],
  };

  try {
    const profile = await graphGet(account.igUserId, {
      fields: "followers_count,media_count",
      access_token: igToken,
    });
    base.followers = Number(profile.followers_count || 0);
  } catch (e) {
    base.warning = `Seguidores indisponíveis: ${explainGraphError(e, account.label)}`;
  }

  try {
    // like_count and comments_count ride along on the media edge itself.
    const media = await graphGet(`${account.igUserId}/media`, {
      fields: "id,caption,timestamp,permalink,media_type,like_count,comments_count",
      limit: String(MAX_POSTS),
      since: sinceIso,
      access_token: igToken,
    });
    const items = (media.data as Record<string, unknown>[]) || [];
    base.posts = items.map((it) => {
      const likes = Number(it.like_count || 0);
      const comments = Number(it.comments_count || 0);
      return {
        id: String(it.id || ""),
        content: String(it.caption || "").slice(0, 120),
        publishedAt: String(it.timestamp || ""),
        url: it.permalink ? String(it.permalink) : undefined,
        likes,
        comments,
        shares: 0,
        views: 0,
        reach: 0,
        engagement: engagementOf(likes, comments, 0),
      };
    });
    base.totals = sumTotals(base.posts);
  } catch (e) {
    base.error = explainGraphError(e, account.label);
    return base;
  }

  // Alcance e impressões da conta, na mesma lógica da Página do Facebook: um
  // bônus sobre dados que já valem sozinhos, pedido à parte para uma métrica
  // aposentada não zerar as outras junto.
  const insightFailures: string[] = [];
  for (const { field, names } of IG_ACCOUNT_METRIC_CANDIDATES) {
    for (const name of names) {
      const r = await readIgAccountMetric(account.igUserId, igToken, name, sinceIso);
      if ("value" in r) {
        base.totals[field] = r.value;
        break;
      }
      insightFailures.push(`${name}: ${r.failure}`);
    }
  }
  if (insightFailures.length > 0 && base.totals.views === 0 && base.totals.reach === 0) {
    base.warning = [base.warning, `Sem alcance/impressões — ${insightFailures.join(" · ")}`]
      .filter(Boolean)
      .join(" · ");
  }

  return base;
}

// ----------------------------------------------------------------- YouTube

export async function fetchYouTubeAnalytics(
  account: { id: string; label: string; clientId: string; clientSecret: string; refreshToken: string },
  sinceIso: string
): Promise<DirectAccountAnalytics> {
  const base: DirectAccountAnalytics = {
    source: "youtube",
    platform: "youtube",
    accountId: account.id,
    label: account.label,
    followers: 0,
    totals: emptyTotals(),
    posts: [],
  };

  let accessToken: string;
  try {
    ({ accessToken } = await refreshGoogleAccessToken(account.clientId, account.clientSecret, account.refreshToken));
  } catch (e) {
    base.error = `Não foi possível renovar o acesso: ${e instanceof Error ? e.message : "erro"}`;
    return base;
  }

  const ytGet = async (path: string, params: Record<string, string>): Promise<Record<string, unknown>> => {
    const url = new URL(`${YT}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetch(url.toString(), { headers: { Authorization: `Bearer ${accessToken}` } });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = (data.error as { message?: string } | undefined)?.message;
      // The single most likely failure here, and it has a precise fix.
      if (res.status === 403) {
        throw new Error(
          `${err || "acesso negado"} — o refresh token provavelmente foi gerado só com o escopo youtube.upload. Refaça a autorização incluindo também youtube.readonly.`
        );
      }
      throw new Error(err || `YouTube API erro ${res.status}`);
    }
    return data;
  };

  let uploadsPlaylist = "";
  try {
    const channel = await ytGet("channels", { part: "statistics,contentDetails", mine: "true" });
    const item = ((channel.items as Record<string, unknown>[]) || [])[0];
    if (!item) {
      base.error = "Nenhum canal encontrado para esta autorização.";
      return base;
    }
    const stats = (item.statistics as Record<string, string>) || {};
    base.followers = Number(stats.subscriberCount || 0);
    uploadsPlaylist = String(
      (((item.contentDetails as Record<string, unknown>)?.relatedPlaylists as Record<string, string>) || {}).uploads || ""
    );
  } catch (e) {
    base.error = e instanceof Error ? e.message : "Erro ao ler o canal";
    return base;
  }

  if (!uploadsPlaylist) return base;

  try {
    const playlist = await ytGet("playlistItems", {
      part: "contentDetails,snippet",
      playlistId: uploadsPlaylist,
      maxResults: String(MAX_POSTS),
    });
    const items = ((playlist.items as Record<string, unknown>[]) || []).filter((it) => {
      const published = String(((it.contentDetails as Record<string, string>) || {}).videoPublishedAt || "");
      return !published || published >= sinceIso;
    });
    const ids = items
      .map((it) => String(((it.contentDetails as Record<string, string>) || {}).videoId || ""))
      .filter(Boolean);
    if (ids.length === 0) return base;

    const videos = await ytGet("videos", { part: "statistics,snippet", id: ids.join(",") });
    base.posts = ((videos.items as Record<string, unknown>[]) || []).map((v) => {
      const stats = (v.statistics as Record<string, string>) || {};
      const snippet = (v.snippet as Record<string, string>) || {};
      const likes = Number(stats.likeCount || 0);
      const comments = Number(stats.commentCount || 0);
      const views = Number(stats.viewCount || 0);
      return {
        id: String(v.id || ""),
        content: String(snippet.title || "").slice(0, 120),
        publishedAt: String(snippet.publishedAt || ""),
        url: `https://www.youtube.com/watch?v=${v.id}`,
        likes,
        comments,
        shares: 0,
        views,
        // YouTube's public statistics have no reach; views is the closest and
        // is reported as views, not silently duplicated into reach.
        reach: 0,
        engagement: engagementOf(likes, comments, 0),
      };
    });
    base.totals = sumTotals(base.posts);
  } catch (e) {
    base.error = e instanceof Error ? e.message : "Erro ao ler os vídeos";
  }

  return base;
}

// ---------------------------------------------------------------- LinkedIn

export async function fetchLinkedInAnalytics(
  account: { id: string; label: string; accessToken: string; authorUrn: string }
): Promise<DirectAccountAnalytics> {
  const base: DirectAccountAnalytics = {
    source: "linkedin",
    platform: "linkedin",
    accountId: account.id,
    label: account.label,
    followers: 0,
    totals: emptyTotals(),
    posts: [],
  };

  // A hard limit of LinkedIn's API, not of this app: share statistics exist
  // only for Company Pages. Personal profiles have no analytics endpoint at
  // all, so saying so is more useful than showing zeros forever.
  if (!account.authorUrn.includes(":organization:")) {
    base.error =
      "O LinkedIn só expõe métricas de Página de Empresa. Perfis pessoais não têm endpoint de analytics na API — os números teriam que ser lidos manualmente no próprio LinkedIn.";
    return base;
  }

  try {
    const url = new URL("https://api.linkedin.com/rest/organizationalEntityShareStatistics");
    url.searchParams.set("q", "organizationalEntity");
    url.searchParams.set("organizationalEntity", account.authorUrn);
    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${account.accessToken}`,
        "LinkedIn-Version": LINKEDIN_VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
      },
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(
        String((data as { message?: string }).message || `LinkedIn erro ${res.status}`) +
          (res.status === 403 ? " — o token precisa do escopo r_organization_social." : "")
      );
    }
    const stats = ((data.elements as Record<string, unknown>[]) || [])[0];
    const s = (stats?.totalShareStatistics as Record<string, number>) || {};
    base.totals = {
      posts: 0,
      likes: Number(s.likeCount || 0),
      comments: Number(s.commentCount || 0),
      shares: Number(s.shareCount || 0),
      views: Number(s.impressionCount || 0),
      reach: Number(s.uniqueImpressionsCount || 0),
      engagement: engagementOf(Number(s.likeCount || 0), Number(s.commentCount || 0), Number(s.shareCount || 0)),
    };
  } catch (e) {
    base.error = e instanceof Error ? e.message : "Erro ao ler as estatísticas";
  }

  return base;
}

/** Adds up whatever came back, ignoring the accounts that failed. */
export function aggregateDirect(accounts: DirectAccountAnalytics[]): DirectTotals & { followers: number } {
  const t = { ...emptyTotals(), followers: 0 };
  for (const a of accounts) {
    if (a.error) continue;
    t.posts += a.totals.posts;
    t.likes += a.totals.likes;
    t.comments += a.totals.comments;
    t.shares += a.totals.shares;
    t.views += a.totals.views;
    t.reach += a.totals.reach;
    t.engagement += a.totals.engagement;
    t.followers += a.followers;
  }
  return t;
}
