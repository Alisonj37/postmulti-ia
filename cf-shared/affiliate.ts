// Links de afiliado — Amazon e Mercado Livre.
//
// Este arquivo existe porque as duas lojas tratam o assunto de formas
// OPOSTAS, e misturá-las é o erro que custa a conta de afiliado:
//
// • Amazon: o link é construível. A tag de parceiro é um parâmetro comum
//   (`?tag=`) documentado no programa de Associados, então dá para pegar
//   qualquer URL de produto e montar o Link Especial localmente.
//
// • Mercado Livre: NÃO é construível. Não existe parâmetro público que
//   transforme uma URL comum em link de afiliado — o link tem que ser gerado
//   na Central de Afiliados e colado aqui. Inventar um parâmetro produziria
//   links que parecem funcionar, não rastreiam nada, e fazem o usuário
//   trabalhar meses sem comissão nenhuma. Por isso a única coisa que este
//   módulo faz com o ML é VALIDAR o link que a pessoa colou.
//
// A divulgação de afiliado não é opcional em nenhum dos dois: é exigência do
// contrato de Associados da Amazon e, no Brasil, da regra de identificar
// publicidade (CDC/CONAR). Ela entra no conteúdo por construção, não por
// escolha de quem publica.

export type Marketplace = "amazon" | "mercadolivre" | "outro";

export interface AffiliateConfig {
  /** partnerTag da Amazon, ex.: "meusite-20". */
  amazonTag?: string;
  /** Texto de divulgação. Vazio usa o padrão — nunca fica sem. */
  disclosure?: string;
}

export const DEFAULT_DISCLOSURE =
  "Este conteúdo contém links de afiliado. Ao comprar por eles, podemos receber uma comissão sem custo adicional para você. Preços e disponibilidade são consultados no momento da publicação e podem mudar — confira o valor atual na loja.";

// Hosts aceitos. A checagem é por FIM de domínio para "evil-amazon.com.br"
// não passar por ser parecido.
const AMAZON_HOST = /(^|\.)amazon\.(com\.br|com)$/i;
const AMAZON_SHORT_HOST = /(^|\.)amzn\.to$/i;
const ML_HOST = /(^|\.)(mercadolivre\.com\.br|mercadolivre\.com|mercadolibre\.com(\.[a-z]{2})?)$/i;

function hostOf(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname;
  } catch {
    return null;
  }
}

export function detectMarketplace(url: string): Marketplace {
  const host = hostOf(url);
  if (!host) return "outro";
  if (AMAZON_HOST.test(host) || AMAZON_SHORT_HOST.test(host)) return "amazon";
  if (ML_HOST.test(host)) return "mercadolivre";
  return "outro";
}

/**
 * ASIN do produto — o identificador que a Amazon usa em tudo.
 *
 * São dez caracteres alfanuméricos maiúsculos. A busca cobre os três formatos
 * de caminho que a Amazon usa hoje e o parâmetro `asin`; links encurtados
 * (amzn.to) não carregam o ASIN e por isso não são resolvíveis aqui — só
 * seguindo o redirecionamento, que é trabalho de rede, não de texto.
 */
export function extractAsin(url: string): string | null {
  const m =
    url.match(/\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})(?:[/?#]|$)/i) ||
    url.match(/[?&]asin=([A-Z0-9]{10})(?:&|$)/i);
  return m ? m[1].toUpperCase() : null;
}

/** MLB-123456789 → "MLB123456789". Cobre os sites irmãos (MLA, MLM…). Sem id, devolve null. */
export function extractMlbId(url: string): string | null {
  const m = url.match(/\b(ML[ABMCU])-?(\d{6,})\b/i);
  return m ? `${m[1].toUpperCase()}${m[2]}` : null;
}

/**
 * URL limpa do produto na Amazon: só o ASIN, sem os parâmetros de navegação
 * que a loja pendura (`ref=`, `pd_rd_*`, `th=`…). Preserva o domínio original
 * — .com.br e .com são marketplaces diferentes, com tags diferentes.
 */
export function canonicalAmazonUrl(url: string): string | null {
  const host = hostOf(url);
  const asin = extractAsin(url);
  if (!host || !asin || !AMAZON_HOST.test(host)) return null;
  return `https://${host.replace(/^www\./i, "www.")}/dp/${asin}`;
}

/**
 * Link Especial da Amazon.
 *
 * Substitui uma tag existente em vez de anexar outra: duas `tag=` na mesma URL
 * fazem a Amazon usar a primeira, e o usuário acharia que está rastreando
 * quando a comissão está indo para outra conta.
 */
export function buildAmazonAffiliateUrl(url: string, tag: string): string {
  const cleanTag = tag.trim();
  if (!cleanTag) throw new Error("Informe a tag de associado da Amazon (ex.: seusite-20).");

  const canonical = canonicalAmazonUrl(url);
  if (canonical) return `${canonical}?tag=${encodeURIComponent(cleanTag)}`;

  // Sem ASIN reconhecível (link encurtado, página de busca): mantém a URL como
  // está e só garante a tag correta.
  try {
    const u = new URL(url.trim());
    u.searchParams.set("tag", cleanTag);
    return u.toString();
  } catch {
    throw new Error(`Não reconheci "${url}" como um endereço válido.`);
  }
}

/**
 * O link do Mercado Livre precisa vir pronto da Central de Afiliados.
 *
 * Aceita tanto o encurtado oficial (mercadolivre.com/sec/…) quanto uma URL
 * completa da loja. O que NÃO é aceito é qualquer outro domínio: um link de
 * encurtador genérico esconde o destino, o que o programa proíbe e o leitor
 * merece não sofrer.
 */
export function isValidMlAffiliateLink(url: string): boolean {
  const host = hostOf(url);
  return !!host && ML_HOST.test(host);
}

export interface AffiliateTarget {
  /** URL do produto na loja, como a pessoa colou. */
  url: string;
  /** Link de afiliado já gerado (obrigatório no Mercado Livre). */
  affiliateUrl?: string;
}

export interface AffiliateResolution {
  /** O endereço a usar na CTA. */
  url: string;
  marketplace: Marketplace;
  /** Vazio quando o link não rastreia — a publicação monetizada deve parar aqui. */
  problem?: string;
}

/**
 * Decide qual endereço vai na CTA, e diz claramente quando ele NÃO rastreia.
 *
 * Devolver um link sem rastreio em silêncio é o pior resultado possível: o
 * conteúdo é publicado, gera cliques e não gera comissão — e leva semanas até
 * alguém desconfiar.
 */
export function resolveAffiliateUrl(target: AffiliateTarget, config: AffiliateConfig): AffiliateResolution {
  const marketplace = detectMarketplace(target.url);

  if (marketplace === "amazon") {
    // Um link colado que já é Especial (veio do SiteStripe) é respeitado.
    if (target.affiliateUrl && detectMarketplace(target.affiliateUrl) === "amazon") {
      return { url: target.affiliateUrl, marketplace };
    }
    if (!config.amazonTag?.trim()) {
      return {
        url: target.url,
        marketplace,
        problem: "Sem a tag de associado da Amazon, este link não rastreia. Cadastre a tag nas configurações de afiliado.",
      };
    }
    return { url: buildAmazonAffiliateUrl(target.url, config.amazonTag), marketplace };
  }

  if (marketplace === "mercadolivre") {
    if (!target.affiliateUrl?.trim()) {
      return {
        url: target.url,
        marketplace,
        problem:
          "O Mercado Livre não permite montar link de afiliado a partir da URL — gere o link na Central de Afiliados do ML e cole no campo do produto.",
      };
    }
    if (!isValidMlAffiliateLink(target.affiliateUrl)) {
      return {
        url: target.url,
        marketplace,
        problem: "O link de afiliado colado não é um endereço do Mercado Livre. Confira se copiou o link certo.",
      };
    }
    return { url: target.affiliateUrl.trim(), marketplace };
  }

  return {
    url: target.affiliateUrl?.trim() || target.url,
    marketplace,
    problem: target.affiliateUrl ? undefined : "Loja não reconhecida — o link vai sem rastreamento de afiliado.",
  };
}

/** Marcador usado para reconhecer a divulgação já inserida e não duplicá-la. */
export const DISCLOSURE_MARKER = "data-pmia-disclosure";

/**
 * Garante a divulgação no topo do conteúdo.
 *
 * No topo, e não no rodapé, porque a exigência é que ela seja vista ANTES do
 * link — uma nota no fim da página não cumpre "clara e visível" para quem
 * clicou no primeiro parágrafo.
 */
export function ensureDisclosure(html: string, disclosure?: string): string {
  if (html.includes(DISCLOSURE_MARKER)) return html;
  const text = (disclosure || "").trim() || DEFAULT_DISCLOSURE;
  const block = `<p ${DISCLOSURE_MARKER}="1"><em>${text}</em></p>`;
  return `${block}\n\n${html}`;
}
