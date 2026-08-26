// Linkagem: interna (artigos relacionados do próprio site) e externa (fontes).
//
// POR QUE ISTO EXISTE:
//
// Um artigo publicado sem nenhum link é uma página órfã: o rastreador chega
// nela e não tem para onde ir, e nenhuma autoridade circula entre os textos do
// site. Com mais de cem artigos, isso significa cem páginas isoladas em vez de
// um site.
//
// O PERIGO DO LINK EXTERNO, QUE É O MOTIVO DA METADE DESTE ARQUIVO:
//
// Pedir "cite fontes" a um modelo produz URLs que PARECEM certas e não existem.
// Um artigo com link quebrado para uma fonte inventada é pior do que um artigo
// sem fonte nenhuma — é uma afirmação falsa de procedência. Por isso link
// externo aqui não é gerado: é FILTRADO contra uma lista de domínios que
// vieram do material de pesquisa real. O que não estiver na lista perde o
// link e vira texto comum, em vez de virar uma promessa quebrada.

export interface RelatedCandidate {
  title: string;
  url: string;
  /** Tags/categorias do post, quando conhecidas. */
  terms?: string[];
}

export interface ScoredRelated extends RelatedCandidate {
  score: number;
}

const STOPWORDS = new Set([
  "a","o","as","os","de","da","do","das","dos","e","em","no","na","nos","nas","um","uma","uns","umas",
  "para","por","com","sem","que","como","mais","menos","ao","aos","à","às","se","ou","the","of","and","to","in",
  "é","ser","seu","sua","seus","suas","este","esta","isso","pelo","pela","entre","sobre","até","já","não",
]);

export function keywords(text: string): string[] {
  return (text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 3 && !STOPWORDS.has(w));
}

/**
 * Ordena os candidatos por quanto têm a ver com o artigo novo.
 *
 * Palavra em comum no título vale mais que tag em comum: dois posts marcados
 * com "tecnologia" não são relacionados, dois posts que falam de "deepmind"
 * são.
 */
export function scoreRelated(
  candidates: RelatedCandidate[],
  about: { title: string; keyword?: string; tags?: string[] },
): ScoredRelated[] {
  const alvo = new Set([...keywords(about.title), ...keywords(about.keyword || "")]);
  const tags = new Set((about.tags || []).map((t) => t.toLowerCase().trim()).filter(Boolean));

  return candidates
    .map((c) => {
      const doTitulo = keywords(c.title).filter((w) => alvo.has(w)).length * 3;
      const dasTags = (c.terms || []).filter((t) => tags.has(t.toLowerCase().trim())).length;
      return { ...c, score: doTitulo + dasTags };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Bloco "Leia também" com os relacionados escolhidos. */
export function buildRelatedBlock(posts: RelatedCandidate[], heading = "Leia também"): string {
  if (posts.length === 0) return "";
  const items = posts
    .map((p) => `<li><a href="${escapeHtml(p.url)}">${escapeHtml(p.title)}</a></li>`)
    .join("\n");
  return `<div class="pmia-relacionados">\n<h2>${escapeHtml(heading)}</h2>\n<ul>\n${items}\n</ul>\n</div>`;
}

/** Divide o HTML em pedaços, marcando onde NÃO se pode mexer. */
function segments(html: string): { text: string; editable: boolean }[] {
  const out: { text: string; editable: boolean }[] = [];
  // Cabeçalhos, âncoras existentes, scripts e tags não podem receber link novo:
  // um <a> dentro de outro <a> é HTML inválido, e link em <h2> some no estilo
  // da maioria dos temas.
  const re = /(<a\b[^>]*>[\s\S]*?<\/a>|<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>|<script[\s\S]*?<\/script>|<[^>]+>)/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (m.index > last) out.push({ text: html.slice(last, m.index), editable: true });
    out.push({ text: m[0], editable: false });
    last = m.index + m[0].length;
  }
  if (last < html.length) out.push({ text: html.slice(last), editable: true });
  return out;
}

export interface ContextualLink {
  /** Trecho de texto que deve virar link. */
  anchor: string;
  url: string;
}

/**
 * Transforma a primeira ocorrência de cada âncora num link interno.
 *
 * Uma ocorrência por destino, e nunca dentro de cabeçalho, de outro link ou de
 * uma tag: link repetido em todo parágrafo é o que faz um texto parecer spam.
 */
export function injectContextualLinks(html: string, links: ContextualLink[]): string {
  let out = html;
  for (const link of links) {
    const anchor = link.anchor.trim();
    if (!anchor || anchor.length < 3) continue;

    const partes = segments(out);
    let feito = false;
    for (let i = 0; i < partes.length; i++) {
      if (feito || !partes[i].editable) continue;
      const idx = partes[i].text.toLowerCase().indexOf(anchor.toLowerCase());
      if (idx === -1) continue;
      const original = partes[i].text.slice(idx, idx + anchor.length);
      partes[i].text =
        partes[i].text.slice(0, idx) +
        `<a href="${escapeHtml(link.url)}">${original}</a>` +
        partes[i].text.slice(idx + anchor.length);
      feito = true;
    }
    if (feito) out = partes.map((p) => p.text).join("");
  }
  return out;
}

/** Domínio de uma URL, sem "www." — null quando não é absoluta. */
export function hostOf(url: string): string | null {
  const m = /^https?:\/\/([^/?#]+)/i.exec(url.trim());
  return m ? m[1].toLowerCase().replace(/^www\./, "") : null;
}

export interface LinkPolicyResult {
  html: string;
  /** Domínios cujos links foram removidos por não estarem na lista. */
  removed: string[];
  /** Quantos links externos permitidos receberam rel/target. */
  kept: number;
}

/**
 * Aplica a política de links externos.
 *
 * Link para domínio permitido ganha `rel="noopener"` e abre em nova aba. Link
 * para qualquer outro domínio PERDE a âncora e vira texto: é assim que uma URL
 * inventada pelo modelo deixa de ser publicada como se fosse fonte.
 *
 * Links internos (mesmo host do site) e âncoras relativas passam intocados.
 */
// siteHost aceita null porque quem o calcula (hostOf) devolve null para URL
// inválida — e o filtro logo abaixo já descarta vazio.
export function applyLinkPolicy(
  html: string,
  allowedHosts: string[],
  siteHost?: string | null,
): LinkPolicyResult {
  const permitidos = new Set(
    [...allowedHosts, ...(siteHost ? [siteHost] : [])]
      .map((h) => (h || "").trim().toLowerCase().replace(/^www\./, ""))
      .filter(Boolean),
  );
  const removed: string[] = [];
  let kept = 0;

  const out = html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (full, attrs: string, inner: string) => {
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] || "";
    const host = hostOf(href);
    // Relativo, âncora, mailto: nada a decidir — é do próprio site.
    if (!host) return full;

    if (!permitidos.has(host)) {
      if (!removed.includes(host)) removed.push(host);
      return inner;
    }

    if (siteHost && host === siteHost.toLowerCase().replace(/^www\./, "")) return full;

    kept++;
    // rel já existente é respeitado — um link de afiliado já vem com
    // "sponsored nofollow" e sobrescrever isso quebraria a conformidade.
    const temRel = /\brel\s*=/i.test(attrs);
    const temTarget = /\btarget\s*=/i.test(attrs);
    const extra = `${temRel ? "" : ' rel="noopener"'}${temTarget ? "" : ' target="_blank"'}`;
    return `<a${attrs}${extra}>${inner}</a>`;
  });

  return { html: out, removed, kept };
}

/** Domínios citáveis extraídos do material de pesquisa que a pessoa forneceu. */
// Aceita null junto de undefined: os campos que chegam aqui vêm de registros
// guardados, onde "não tem" às vezes é null. O laço já ignora os dois.
export function hostsFromSources(...sources: (string | undefined | null)[]): string[] {
  const hosts = new Set<string>();
  for (const src of sources) {
    if (!src) continue;
    for (const m of src.matchAll(/https?:\/\/([^/?#\s"'<>)]+)/gi)) {
      hosts.add(m[1].toLowerCase().replace(/^www\./, ""));
    }
  }
  return [...hosts];
}
