// Cliques nos links de afiliado — o único número que diz se o review funciona.
//
// TRÊS RESTRIÇÕES QUE MOLDARAM ESTE ARQUIVO:
//
// 1. Nada de cloaking. O contrato de Associados proíbe esconder o destino do
//    link, e o Google trata redirecionamento disfarçado como manipulação. Por
//    isso o clique NÃO passa por um redirecionador nosso: o href continua
//    sendo o Link Especial da loja, e o evento é disparado em paralelo por
//    sendBeacon. Se o registro falhar, o visitante vai para a loja do mesmo
//    jeito — a compra nunca depende do nosso servidor estar de pé.
//
// 2. O artigo mora no site do usuário, não no nosso domínio. O evento chega
//    de origem desconhecida e sem sessão, então a rota de ingestão é pública
//    por necessidade. O que a protege é ser pobre: aceita só um punhado de
//    campos curtos, descarta o resto, e não guarda nada que identifique
//    pessoa.
//
// 3. LGPD. Nenhum IP, nenhum user agent, nenhum identificador de visitante.
//    O que se guarda é o que o artigo já sabia sobre si mesmo — qual produto,
//    qual loja, qual site, quando. Isso responde "que produto dá clique" sem
//    saber quem clicou.

export interface ReviewEvent {
  /** "click" é o único hoje; o campo existe para não quebrar ao somar outros. */
  type: "click";
  /** Id do site WordPress de onde veio. */
  siteId: string;
  /** Slug do artigo — junta o clique ao texto que o gerou. */
  slug: string;
  /** Identificador do produto na loja (ASIN, MLB). */
  productId?: string;
  marketplace?: string;
  /** Etiqueta livre de campanha. */
  campaign?: string;
  /** ISO, gravado pelo servidor — não pelo cliente, que pode mentir. */
  at: string;
}

export const EVENTS_KEY = "review_events";

/**
 * Teto de eventos guardados.
 *
 * Como o resto do app, isto é uma lista única no KV, lida e escrita inteira.
 * 5000 cliques cobrem meses de um site em crescimento e mantêm o JSON em
 * poucas centenas de KB. Ao estourar, os mais antigos saem.
 */
export const EVENTS_LIMIT = 5000;

const MAX_FIELD = 120;

function shortString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = value.trim().slice(0, MAX_FIELD);
  return clean || undefined;
}

/**
 * Converte o que chegou pela rede num evento — ou em nada.
 *
 * A rota é pública, então tudo que não está nesta lista é descartado em
 * silêncio: campos extras não viram colunas novas, e strings longas não
 * viram um KV inflado por quem resolveu brincar com o endpoint.
 */
export function sanitizeEvent(raw: unknown, now = new Date()): ReviewEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;

  const siteId = shortString(o.siteId);
  const slug = shortString(o.slug);
  // Sem os dois, o clique não se liga a nada e só ocuparia espaço.
  if (!siteId || !slug) return null;

  return {
    type: "click",
    siteId,
    slug,
    productId: shortString(o.productId),
    marketplace: shortString(o.marketplace),
    campaign: shortString(o.campaign),
    // A data vem do servidor: relógio de visitante erra, e às vezes de
    // propósito.
    at: now.toISOString(),
  };
}

export function addEvent(existing: ReviewEvent[], event: ReviewEvent): ReviewEvent[] {
  return [event, ...existing].slice(0, EVENTS_LIMIT);
}

export interface EventSummary {
  totalClicks: number;
  /** Cliques nos últimos 30 dias — o número que mostra se está melhorando. */
  clicksLast30Days: number;
  byProduct: { productId: string; marketplace?: string; clicks: number }[];
  bySite: { siteId: string; clicks: number }[];
  byArticle: { slug: string; siteId: string; clicks: number }[];
}

function rank<T extends { clicks: number }>(map: Map<string, T>): T[] {
  return [...map.values()].sort((a, b) => b.clicks - a.clicks);
}

export function summarize(events: ReviewEvent[], now = new Date()): EventSummary {
  const cutoff = now.getTime() - 30 * 24 * 60 * 60 * 1000;

  const byProduct = new Map<string, { productId: string; marketplace?: string; clicks: number }>();
  const bySite = new Map<string, { siteId: string; clicks: number }>();
  const byArticle = new Map<string, { slug: string; siteId: string; clicks: number }>();
  let clicksLast30Days = 0;

  for (const e of events) {
    if (new Date(e.at).getTime() >= cutoff) clicksLast30Days++;

    if (e.productId) {
      const key = `${e.marketplace || "?"}:${e.productId}`;
      const cur = byProduct.get(key) || { productId: e.productId, marketplace: e.marketplace, clicks: 0 };
      cur.clicks++;
      byProduct.set(key, cur);
    }

    const s = bySite.get(e.siteId) || { siteId: e.siteId, clicks: 0 };
    s.clicks++;
    bySite.set(e.siteId, s);

    const aKey = `${e.siteId}:${e.slug}`;
    const a = byArticle.get(aKey) || { slug: e.slug, siteId: e.siteId, clicks: 0 };
    a.clicks++;
    byArticle.set(aKey, a);
  }

  return {
    totalClicks: events.length,
    clicksLast30Days,
    byProduct: rank(byProduct),
    bySite: rank(bySite),
    byArticle: rank(byArticle),
  };
}

/**
 * Artigos publicados que nunca receberam clique.
 *
 * É a métrica mais acionável do conjunto: um artigo com tráfego e zero clique
 * tem problema de CTA ou de escolha de produto, e é onde mexer primeiro.
 */
export function articlesWithoutClicks(
  published: { slug: string; siteId: string; title?: string }[],
  events: ReviewEvent[],
): { slug: string; siteId: string; title?: string }[] {
  const clicked = new Set(events.map((e) => `${e.siteId}:${e.slug}`));
  return published.filter((p) => !clicked.has(`${p.siteId}:${p.slug}`));
}

export interface TrackingPayload {
  endpoint: string;
  siteId: string;
  slug: string;
  productId?: string;
  marketplace?: string;
  campaign?: string;
}

function jsString(value: string): string {
  return JSON.stringify(value);
}

/**
 * Script que registra o clique sem tocar no link.
 *
 * Escutado no documento inteiro (delegação) porque o CTA pode estar em mais de
 * um lugar do artigo, e sendBeacon porque ele sobrevive à navegação que o
 * próprio clique inicia — um fetch comum seria cancelado ao sair da página, e
 * metade dos cliques sumiria.
 */
export function buildTrackingScript(p: TrackingPayload): string {
  const payload = {
    siteId: p.siteId,
    slug: p.slug,
    ...(p.productId ? { productId: p.productId } : {}),
    ...(p.marketplace ? { marketplace: p.marketplace } : {}),
    ...(p.campaign ? { campaign: p.campaign } : {}),
  };

  return `<script>(function(){var d=${JSON.stringify(payload)},u=${jsString(p.endpoint)};document.addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest('a[rel~="sponsored"]'):null;if(!a)return;try{navigator.sendBeacon(u,new Blob([JSON.stringify(d)],{type:"application/json"}))}catch(_){}},true);})();</script>`;
}
