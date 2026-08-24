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
  /**
   * Os parâmetros de rastreio do Mercado Livre, tirados de um link que VOCÊ
   * gerou na Central de Afiliados — não são inventados aqui.
   */
  mlMattWord?: string;
  mlMattTool?: string;
  /**
   * Liga a montagem automática do link do ML a partir dos parâmetros acima.
   *
   * Desligado por padrão, e de propósito: montar o link assim NÃO é o caminho
   * documentado pelo programa (o documentado é gerar na Central). Enquanto
   * estiver desligado, produto de ML fora do catálogo falha com instrução, em
   * vez de sair com um link que talvez não pague comissão.
   */
  mlAutoLink?: boolean;
  /** Texto de divulgação. Vazio usa o padrão — nunca fica sem. */
  disclosure?: string;
}

/** Onde cada programa gera link — o atalho para quando falta cadastrar um produto. */
export const AMAZON_PANEL_URL = "https://associados.amazon.com.br/";
export const ML_PANEL_URL = "https://www.mercadolivre.com.br/afiliados/linkbuilder";

export const ML_AUTO_LINK_WARNING =
  "Montar o link do Mercado Livre a partir dos seus parâmetros matt_word/matt_tool não é o caminho documentado pelo programa (o documentado é gerar o link na Central de Afiliados). Antes de publicar em série, gere UM review assim, clique no link e confirme no relatório do painel que o clique apareceu.";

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

export interface MlMattParams {
  mattWord: string;
  mattTool: string;
}

/**
 * Lê os parâmetros de rastreio de um link que o usuário gerou na Central.
 *
 * É assim, e não pedindo para ele digitar, porque `matt_tool` é um número que
 * ninguém decora e digitar errado significa comissão indo para o vazio — colar
 * o link inteiro e deixar o programa extrair não tem esse risco.
 *
 * O link encurtado (mercadolivre.com/sec/…) não carrega os parâmetros: eles só
 * aparecem depois do redirecionamento, que é trabalho de rede. Por isso devolve
 * null nesse caso, em vez de fingir que leu.
 */
export function extractMlMattParams(url: string): MlMattParams | null {
  try {
    const u = new URL(url.trim());
    if (!ML_HOST.test(u.hostname)) return null;
    const mattWord = (u.searchParams.get("matt_word") || "").trim();
    const mattTool = (u.searchParams.get("matt_tool") || "").trim();
    if (!mattWord || !mattTool) return null;
    return { mattWord, mattTool };
  } catch {
    return null;
  }
}

/**
 * Monta o link do ML com os parâmetros do próprio usuário.
 *
 * Substitui os parâmetros em vez de anexar, pela mesma razão da Amazon: dois
 * `matt_word` na mesma URL fazem o rastreio ir para o primeiro, e quem publicou
 * acharia que está rastreando.
 *
 * Só é chamado quando o usuário LIGOU a montagem automática — ver
 * ML_AUTO_LINK_WARNING.
 */
export function buildMlAffiliateUrl(url: string, params: MlMattParams): string {
  if (!params.mattWord.trim() || !params.mattTool.trim()) {
    throw new Error("Faltam os parâmetros de afiliado do Mercado Livre (matt_word e matt_tool).");
  }
  try {
    const u = new URL(url.trim());
    if (!ML_HOST.test(u.hostname)) {
      throw new Error(`"${url}" não é um endereço do Mercado Livre.`);
    }
    u.searchParams.set("matt_word", params.mattWord.trim());
    u.searchParams.set("matt_tool", params.mattTool.trim());
    return u.toString();
  } catch (e) {
    if (e instanceof Error && e.message.includes("Mercado Livre")) throw e;
    throw new Error(`Não reconheci "${url}" como um endereço válido.`);
  }
}

export interface AffiliateTarget {
  /** URL do produto na loja, como a pessoa colou. */
  url: string;
  /** Link de afiliado já gerado (o caminho oficial no Mercado Livre). */
  affiliateUrl?: string;
  /** O link veio do catálogo salvo, e não de alguém colando agora. */
  fromCatalog?: boolean;
}

export interface AffiliateResolution {
  /** O endereço a usar na CTA. */
  url: string;
  marketplace: Marketplace;
  /** Vazio quando o link não rastreia — a publicação monetizada deve parar aqui. */
  problem?: string;
  /**
   * De onde veio o link — é o que permite dizer na tela "este veio do seu
   * catálogo" ou "este foi montado automaticamente", em vez de o usuário ter
   * que adivinhar se o rastreio é o oficial.
   */
  source?: "colado" | "catalogo" | "tag" | "matt" | "sem-rastreio";
  /** Alerta que não impede publicar, mas precisa ser lido (ver ML_AUTO_LINK_WARNING). */
  warning?: string;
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
      return { url: target.affiliateUrl, marketplace, source: target.fromCatalog ? "catalogo" : "colado" };
    }
    if (!config.amazonTag?.trim()) {
      return {
        url: target.url,
        marketplace,
        source: "sem-rastreio",
        problem: "Sem a tag de associado da Amazon, este link não rastreia. Cadastre a tag nas configurações de afiliado.",
      };
    }
    return { url: buildAmazonAffiliateUrl(target.url, config.amazonTag), marketplace, source: "tag" };
  }

  if (marketplace === "mercadolivre") {
    // 1º) O link gerado na Central — o caminho oficial, sempre preferido.
    if (target.affiliateUrl?.trim()) {
      if (!isValidMlAffiliateLink(target.affiliateUrl)) {
        return {
          url: target.url,
          marketplace,
          source: "sem-rastreio",
          problem: "O link de afiliado colado não é um endereço do Mercado Livre. Confira se copiou o link certo.",
        };
      }
      return { url: target.affiliateUrl.trim(), marketplace, source: target.fromCatalog ? "catalogo" : "colado" };
    }

    // 2º) Montado com os parâmetros do próprio usuário — só se ele ligou isso.
    const mattWord = config.mlMattWord?.trim();
    const mattTool = config.mlMattTool?.trim();
    if (config.mlAutoLink && mattWord && mattTool) {
      try {
        return {
          url: buildMlAffiliateUrl(target.url, { mattWord, mattTool }),
          marketplace,
          source: "matt",
          warning: ML_AUTO_LINK_WARNING,
        };
      } catch (e) {
        return {
          url: target.url,
          marketplace,
          source: "sem-rastreio",
          problem: e instanceof Error ? e.message : "Não consegui montar o link do Mercado Livre.",
        };
      }
    }

    return {
      url: target.url,
      marketplace,
      source: "sem-rastreio",
      problem: config.mlAutoLink
        ? `Sem os parâmetros matt_word/matt_tool não dá para montar o link. Cole um link que você gerou na Central (${ML_PANEL_URL}) nas configurações para o app extrair os seus parâmetros.`
        : `Este produto do Mercado Livre não está no seu catálogo de links. Gere o link na Central de Afiliados (${ML_PANEL_URL}) e cadastre-o, ou ligue a montagem automática nas configurações.`,
    };
  }

  return {
    url: target.affiliateUrl?.trim() || target.url,
    marketplace,
    source: target.affiliateUrl ? (target.fromCatalog ? "catalogo" : "colado") : "sem-rastreio",
    problem: target.affiliateUrl ? undefined : "Loja não reconhecida — o link vai sem rastreamento de afiliado.",
  };
}

// ── Foto do produto no artigo ────────────────────────────────────────────
//
// As duas lojas tratam imagem de formas diferentes, e a diferença é de RISCO,
// não de gosto:
//
// • Amazon: o contrato de Associados exige que a imagem do produto venha de um
//   canal oficial (SiteStripe ou a API de Creators). Foto pega de um raspador
//   de terceiro — que é o que as APIs do RapidAPI são — está fora desse
//   contrato e é motivo de encerramento da conta de Associado. Como a conta é
//   a fonte de renda de quem usa isto, o padrão aqui é NÃO publicar, e o
//   usuário precisa ligar explicitamente sabendo do risco.
//
// • Mercado Livre: o programa não impõe essa restrição, e a imagem vem do CDN
//   público da própria loja. Publicar é o comportamento normal.

export const AMAZON_IMAGE_WARNING =
  "A foto do produto veio de um raspador de terceiro, não do SiteStripe nem da API oficial da Amazon. O contrato de Associados exige canal oficial para imagem de produto, e publicar assim é motivo de encerramento da conta. O caminho seguro é copiar a imagem pelo SiteStripe e colar no catálogo.";

export interface ProductImageDecision {
  /** A URL a publicar. Vazio quando a política barrou. */
  url?: string;
  /** Por que foi barrada, ou o risco de tê-la liberado. */
  warning?: string;
}

/**
 * Decide se a foto encontrada pode ir para o artigo publicado.
 *
 * `imageFromOfficialSource` marca a foto que o próprio usuário cadastrou (via
 * SiteStripe, por exemplo): essa não passa pela trava, porque o problema nunca
 * foi a imagem em si — foi a ORIGEM dela.
 */
export function decideProductImage(
  imageUrl: string | undefined,
  marketplace: Marketplace,
  opts: { allowScrapedAmazonImages?: boolean; imageFromOfficialSource?: boolean } = {},
): ProductImageDecision {
  const url = (imageUrl || "").trim();
  if (!url) return {};
  if (!/^https:\/\//i.test(url)) {
    return { warning: "A foto do produto foi ignorada: só endereço https é aceito." };
  }

  if (marketplace === "amazon" && !opts.imageFromOfficialSource) {
    if (!opts.allowScrapedAmazonImages) {
      return { warning: `Foto do produto não publicada. ${AMAZON_IMAGE_WARNING}` };
    }
    return { url, warning: AMAZON_IMAGE_WARNING };
  }

  return { url };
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
