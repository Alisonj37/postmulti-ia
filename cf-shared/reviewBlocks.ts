// Anatomia visual de um review profissional: nota por critério, tabela de
// prós e contras, para quem serve, dica de especialista e veredito.
//
// Por que isto existe separado do contentStudio: o que distingue um review que
// converte de um texto corrido não é o texto — é a ESTRUTURA escaneável. Quem
// está decidindo uma compra não lê oito parágrafos; procura a nota, a tabela de
// prós e contras e o veredito, nessa ordem. Um artigo só de prosa perde essa
// pessoa mesmo estando tecnicamente correto.
//
// Todo bloco sai com estilo embutido (inline), de propósito: o HTML é publicado
// no WordPress do usuário, onde não existe folha de estilo do PostMulti. Um
// bloco que depende de CSS externo aparece quebrado no site dele — que é o
// único lugar onde este HTML é visto de verdade.

/** Nota de um critério, de 0 a 10. A ordem das entradas é a ordem exibida. */
export interface ScoreEntry {
  label: string;
  score: number;
}

export const SCORE_MAX = 10;

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Prende a nota na faixa válida e arredonda a uma casa — a IA erra os dois. */
export function normalizeScore(value: unknown): number | null {
  const n = typeof value === "number" ? value : parseFloat(String(value ?? "").replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return Math.round(Math.min(Math.max(n, 0), SCORE_MAX) * 10) / 10;
}

/**
 * Nota geral: a média dos critérios, calculada aqui.
 *
 * Nunca a "total" que o modelo escreveu. Modelo de linguagem erra aritmética
 * com frequência, e uma média que não bate com os critérios logo acima dela é
 * exatamente o detalhe que faz o leitor desconfiar do resto do texto.
 */
export function overallScore(entries: ScoreEntry[]): number | null {
  if (entries.length === 0) return null;
  const sum = entries.reduce((acc, e) => acc + e.score, 0);
  return Math.round((sum / entries.length) * 10) / 10;
}

/** Rótulo curto do veredito, derivado da nota — não é a IA que decide isto. */
export function scoreLabel(score: number): string {
  if (score >= 9) return "Excelente";
  if (score >= 8) return "Muito bom";
  if (score >= 7) return "Bom";
  if (score >= 5) return "Regular";
  return "Fraco";
}

const BAR_BG = "#e5e7eb";
const BAR_FILL = "#f59e0b";

/**
 * Caixa de notas por critério, com barra proporcional e nota geral em destaque.
 *
 * A barra é uma div com largura em porcentagem, e não uma imagem nem um SVG:
 * é o único formato que sobrevive ao editor do WordPress, ao e-mail e ao leitor
 * de tela sem depender de nada externo.
 */
export function buildScoreBlock(entries: ScoreEntry[], total: number | null): string {
  if (entries.length === 0 || total === null) return "";

  const rows = entries
    .map((e) => {
      const pct = Math.round((e.score / SCORE_MAX) * 100);
      return [
        `<tr>`,
        `<td style="padding:6px 10px 6px 0;white-space:nowrap">${escapeHtml(e.label)}</td>`,
        `<td style="padding:6px 10px 6px 0;width:100%">`,
        `<div style="background:${BAR_BG};border-radius:4px;height:8px;width:100%">`,
        `<div style="background:${BAR_FILL};border-radius:4px;height:8px;width:${pct}%"></div>`,
        `</div></td>`,
        `<td style="padding:6px 0;text-align:right;white-space:nowrap"><strong>${e.score.toFixed(1)}</strong></td>`,
        `</tr>`,
      ].join("");
    })
    .join("\n");

  return [
    `<div class="pmia-notas" style="border:1px solid ${BAR_BG};border-radius:10px;padding:16px;margin:24px 0">`,
    `<div style="display:flex;align-items:baseline;gap:10px;margin-bottom:12px">`,
    `<span style="font-size:32px;font-weight:700;line-height:1">${total.toFixed(1)}</span>`,
    `<span style="opacity:.7">/ ${SCORE_MAX}</span>`,
    `<strong style="margin-left:auto">${escapeHtml(scoreLabel(total))}</strong>`,
    `</div>`,
    `<table style="width:100%;border-collapse:collapse;font-size:15px"><tbody>`,
    rows,
    `</tbody></table>`,
    `</div>`,
  ].join("\n");
}

/**
 * Prós e contras lado a lado.
 *
 * Em tabela, e não em duas listas seguidas, porque é a comparação visual que
 * dá a informação: uma coluna de contras visivelmente menor que a de prós
 * comunica o veredito antes de qualquer frase ser lida.
 */
export function buildProsConsTable(pros: string[], cons: string[]): string {
  if (pros.length === 0 && cons.length === 0) return "";
  const li = (items: string[]) =>
    items.length > 0
      ? `<ul style="margin:0;padding-left:20px">${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`
      : "<p style=\"margin:0;opacity:.7\">—</p>";

  return [
    `<table class="pmia-pros-contras" style="width:100%;border-collapse:collapse;margin:24px 0">`,
    `<thead><tr>`,
    `<th style="width:50%;text-align:left;padding:10px;border:1px solid ${BAR_BG}">✅ Prós</th>`,
    `<th style="width:50%;text-align:left;padding:10px;border:1px solid ${BAR_BG}">❌ Contras</th>`,
    `</tr></thead>`,
    `<tbody><tr>`,
    `<td style="vertical-align:top;padding:12px;border:1px solid ${BAR_BG}">${li(pros)}</td>`,
    `<td style="vertical-align:top;padding:12px;border:1px solid ${BAR_BG}">${li(cons)}</td>`,
    `</tr></tbody></table>`,
  ].join("\n");
}

/**
 * Para quem serve e para quem NÃO serve.
 *
 * O segundo bloco é o que dá credibilidade ao primeiro: um review que só diz
 * para quem o produto serve é publicidade, e o leitor sabe disso.
 */
export function buildAudienceBlock(forWhom: string[], notForWhom: string[]): string {
  if (forWhom.length === 0 && notForWhom.length === 0) return "";
  const col = (titulo: string, itens: string[]) =>
    itens.length > 0
      ? `<div style="flex:1 1 260px"><h3 style="margin:0 0 8px">${titulo}</h3><ul style="margin:0;padding-left:20px">${itens
          .map((i) => `<li>${escapeHtml(i)}</li>`)
          .join("")}</ul></div>`
      : "";

  return [
    `<div class="pmia-para-quem" style="display:flex;flex-wrap:wrap;gap:24px;margin:24px 0">`,
    col("👍 Vale a pena para", forWhom),
    col("👎 Não vale a pena para", notForWhom),
    `</div>`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Caixa destacada com o conselho prático de quem analisou. */
export function buildExpertTip(tip: string): string {
  const clean = tip.trim();
  if (!clean) return "";
  return [
    `<div class="pmia-dica" style="border-left:4px solid ${BAR_FILL};background:rgba(245,158,11,.08);padding:12px 16px;margin:24px 0">`,
    `<p style="margin:0 0 4px;font-weight:700">💡 Dica de quem analisou</p>`,
    `<p style="margin:0">${escapeHtml(clean)}</p>`,
    `</div>`,
  ].join("\n");
}

/** Veredito final, curto, com a nota ao lado. */
export function buildVerdictBlock(verdict: string, total: number | null): string {
  const clean = verdict.trim();
  if (!clean) return "";
  const nota =
    total !== null
      ? `<p style="margin:0 0 8px"><strong>Nota final: ${total.toFixed(1)}/${SCORE_MAX} — ${escapeHtml(scoreLabel(total))}</strong></p>`
      : "";
  return [
    `<div class="pmia-veredito" style="border:1px solid ${BAR_BG};border-radius:10px;padding:16px;margin:24px 0">`,
    `<h2 style="margin:0 0 8px">Veredito</h2>`,
    nota,
    `<p style="margin:0">${escapeHtml(clean)}</p>`,
    `</div>`,
  ]
    .filter(Boolean)
    .join("\n");
}

// ── CTAs e card do produto ──────────────────────────────────────────────
//
// Um review individual leva três chamadas para a loja, e não uma: o card no
// topo (para quem já decidiu e só quer o link), uma depois da tabela de prós e
// contras (o ponto exato em que a pessoa decide) e a final, depois do
// veredito. Uma CTA só, no fim, é vista por uma fração de quem abre a página.
//
// Todas saem com rel="sponsored nofollow noopener": link pago sem esse rel é o
// erro que faz o Google rebaixar o site inteiro, não só o artigo.

const CTA_BG = "#f59e0b";

/** Só a âncora — usada solta dentro do card e embrulhada num <p> fora dele. */
function ctaAnchor(ctaUrl: string, label: string): string {
  return [
    `<a href="${escapeHtml(ctaUrl.trim())}" rel="sponsored nofollow noopener" target="_blank"`,
    ` style="display:inline-block;background:${CTA_BG};color:#111;font-weight:700;padding:14px 28px;border-radius:8px;text-decoration:none">`,
    escapeHtml(label || "Ver na loja"),
    `</a>`,
  ].join("");
}

/** Botão de compra. É o mesmo em todas as posições — só o texto muda. */
export function buildCtaButton(ctaUrl: string, label: string): string {
  if (!ctaUrl.trim()) return "";
  return `<p class="pmia-cta" style="margin:24px 0;text-align:center">${ctaAnchor(ctaUrl, label)}</p>`;
}

export interface ProductCardInput {
  title: string;
  imageUrl?: string;
  ctaUrl?: string;
  ctaLabel?: string;
  /** Nota geral, quando já calculada — aparece ao lado do nome. */
  score?: number | null;
}

/**
 * Card do produto no topo: foto, nome, nota e botão.
 *
 * É o bloco que atende quem chegou pelo nome do produto e já decidiu comprar —
 * essa pessoa não vai rolar o artigo inteiro atrás do link.
 *
 * Sai mesmo sem foto (vira card de texto): a foto é a parte que depende de uma
 * origem externa, e sumir com o card inteiro por falta dela tiraria a CTA do
 * topo junto.
 */
export function buildProductCard(input: ProductCardInput): string {
  const title = input.title.trim();
  if (!title) return "";
  const hasLink = !!input.ctaUrl?.trim();

  const img = input.imageUrl?.trim()
    ? `<img src="${escapeHtml(input.imageUrl.trim())}" alt="${escapeHtml(title)}" loading="lazy" style="max-width:220px;height:auto;border-radius:8px" />`
    : "";
  const imgCell = img
    ? hasLink
      ? `<a href="${escapeHtml(input.ctaUrl!.trim())}" rel="sponsored nofollow noopener" target="_blank">${img}</a>`
      : img
    : "";

  const nota =
    input.score !== null && input.score !== undefined
      ? `<p style="margin:0 0 10px"><strong>Nota ${input.score.toFixed(1)}/${SCORE_MAX}</strong> — ${escapeHtml(scoreLabel(input.score))}</p>`
      : "";

  return [
    `<div class="pmia-product-card" style="display:flex;flex-wrap:wrap;gap:20px;align-items:center;border:1px solid ${BAR_BG};border-radius:10px;padding:16px;margin:24px 0">`,
    imgCell ? `<div style="flex:0 0 auto">${imgCell}</div>` : "",
    `<div style="flex:1 1 240px">`,
    `<h2 style="margin:0 0 8px;font-size:20px">${escapeHtml(title)}</h2>`,
    nota,
    hasLink ? ctaAnchor(input.ctaUrl!, input.ctaLabel || "Ver preço atual") : "",
    `</div></div>`,
  ]
    .filter(Boolean)
    .join("\n");
}

// ── Comparativo de vários produtos ──────────────────────────────────────
//
// A tabela é o formato certo aqui por dois motivos que se somam: é como quem
// compara realmente lê (varrendo a coluna, não o parágrafo), e é o formato que
// os mecanismos de resposta extraem com mais confiança — dado em <table> é
// citado onde a mesma informação em prosa é ignorada.
//
// Cada linha leva a CTA do SEU produto. Um comparativo com um botão só manda
// todo mundo para o mesmo item, o que desperdiça a comparação inteira e
// costuma mandar o leitor para o produto errado.

export interface ComparedProduct {
  name: string;
  /** O que este item ganha dos outros — a razão de alguém escolher ele. */
  bestFor?: string;
  score?: number | null;
  imageUrl?: string;
  ctaUrl?: string;
  ctaLabel?: string;
  /** Destaques curtos: preço-referência, spec decisiva, o que quiser na coluna. */
  highlights?: string[];
}

/** Tabela comparativa, com uma chamada para a loja por produto. */
export function buildComparisonTable(products: ComparedProduct[]): string {
  const usable = products.filter((p) => p.name.trim());
  if (usable.length < 2) return "";

  const rows = usable
    .map((p) => {
      const nome = escapeHtml(p.name.trim());
      const foto = p.imageUrl?.trim()
        ? `<img src="${escapeHtml(p.imageUrl.trim())}" alt="${nome}" loading="lazy" style="max-width:90px;height:auto;border-radius:6px;display:block;margin-bottom:6px" />`
        : "";
      const nota =
        p.score !== null && p.score !== undefined
          ? `<strong>${p.score.toFixed(1)}</strong><br /><span style="opacity:.7">${escapeHtml(scoreLabel(p.score))}</span>`
          : "—";
      const destaques = p.highlights?.length
        ? `<ul style="margin:0;padding-left:18px">${p.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join("")}</ul>`
        : "";
      const melhorPara = p.bestFor?.trim() ? `<p style="margin:0 0 6px"><strong>${escapeHtml(p.bestFor.trim())}</strong></p>` : "";
      const botao = p.ctaUrl?.trim() ? ctaAnchor(p.ctaUrl, p.ctaLabel || "Ver preço") : "—";

      return [
        `<tr>`,
        `<td style="vertical-align:top;padding:12px;border:1px solid ${BAR_BG}">${foto}<strong>${nome}</strong></td>`,
        `<td style="vertical-align:top;padding:12px;border:1px solid ${BAR_BG};text-align:center;white-space:nowrap">${nota}</td>`,
        `<td style="vertical-align:top;padding:12px;border:1px solid ${BAR_BG}">${melhorPara}${destaques}</td>`,
        `<td style="vertical-align:top;padding:12px;border:1px solid ${BAR_BG};text-align:center">${botao}</td>`,
        `</tr>`,
      ].join("");
    })
    .join("\n");

  return [
    `<div style="overflow-x:auto">`,
    `<table class="pmia-comparativo" style="width:100%;border-collapse:collapse;margin:24px 0">`,
    `<thead><tr>`,
    `<th style="text-align:left;padding:10px;border:1px solid ${BAR_BG}">Produto</th>`,
    `<th style="padding:10px;border:1px solid ${BAR_BG}">Nota</th>`,
    `<th style="text-align:left;padding:10px;border:1px solid ${BAR_BG}">Melhor para</th>`,
    `<th style="padding:10px;border:1px solid ${BAR_BG}">Onde comprar</th>`,
    `</tr></thead>`,
    `<tbody>`,
    rows,
    `</tbody></table></div>`,
  ].join("\n");
}

export interface ReviewSchemaInput {
  productName: string;
  brand?: string;
  /** Nota geral já calculada — a mesma que aparece na página. */
  score: number;
  /** Quem assina o review (o site). */
  publisher?: string;
  reviewBody?: string;
}

/**
 * Dados estruturados de Review.
 *
 * Usa `Review` + `reviewRating`, e NUNCA `aggregateRating`. A diferença não é
 * cosmética: `reviewRating` é a nota que o próprio autor deu, que é exatamente
 * o que este artigo é e o que o Google aceita de um site editorial.
 * `aggregateRating` afirma uma média de avaliações de terceiros que o site
 * coletou — dado que este artigo não tem. Declará-lo mesmo assim é o caminho
 * mais rápido para uma ação manual por dados estruturados enganosos, e foi por
 * isso que buildFaqJsonLd também se recusa a emiti-lo.
 */
export function buildReviewJsonLd(input: ReviewSchemaInput): string {
  const name = input.productName.trim();
  if (!name || !Number.isFinite(input.score)) return "";

  const payload: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Review",
    itemReviewed: {
      "@type": "Product",
      name,
      ...(input.brand?.trim() ? { brand: { "@type": "Brand", name: input.brand.trim() } } : {}),
    },
    reviewRating: {
      "@type": "Rating",
      ratingValue: input.score,
      bestRating: SCORE_MAX,
      worstRating: 0,
    },
    ...(input.publisher?.trim()
      ? { author: { "@type": "Organization", name: input.publisher.trim() } }
      : {}),
    ...(input.reviewBody?.trim() ? { reviewBody: input.reviewBody.trim().slice(0, 500) } : {}),
  };

  // Mesmo cuidado do buildFaqJsonLd: "</script>" dentro de um texto fecharia a
  // tag mais cedo e o resto viraria HTML executável na página publicada.
  return `<script type="application/ld+json">${JSON.stringify(payload).replace(/</g, "\\u003c")}</script>`;
}
