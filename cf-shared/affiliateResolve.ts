// Como o link do produto é descoberto quando ninguém passa URL nenhuma.
//
// POR QUE ISTO EXISTE:
//
// "Faz um review do Fone XYZ Pro" tem que virar um review COM link de afiliado
// sem a pessoa abrir a Amazon nem o Mercado Livre. Com a automação por MCP
// rodando sozinha em vários sites, não existe ninguém para abrir painel e
// copiar link — se o link não for descoberto aqui, o artigo sai sem monetizar.
//
// A ORDEM IMPORTA, e é esta:
//
// 1. URL passada na mão vence tudo. Quem passou sabe o que quer.
// 2. O catálogo do usuário. É o link que ELE gerou, no programa oficial —
//    o mais confiável que existe, e o único caminho do Mercado Livre.
// 3. Busca na Amazon pelo nome. Só a Amazon, porque só lá o link é montável a
//    partir da URL (`?tag=`). Buscar produto no ML não ajudaria: achar a URL
//    não gera o link de afiliado.
//
// E o que NÃO acontece: escolher um produto parecido. Um review publicado com
// o link do produto errado manda o leitor para outra coisa e vende o item
// errado — devolver "não achei" com instrução é melhor em todos os cenários.

import { resolveAffiliateUrl, type AffiliateConfig, type AffiliateResolution } from "./affiliate";
import { ambiguousMatches, findInCatalog, tokenize, type AffiliateLink } from "./affiliateCatalog";

export type ProductOrigin = "informado" | "catalogo" | "busca-amazon" | "nao-encontrado";

export interface AmazonSearchHit {
  title: string;
  url: string;
  brand?: string;
  /** Foto devolvida pela busca. Raspada — ver decideProductImage antes de publicar. */
  imageUrl?: string;
}

export interface ResolveProductInput {
  /** O nome do produto — no MCP, é o próprio `topic` do review. */
  productName: string;
  /** URL passada na mão, quando houver. */
  productUrl?: string;
  affiliateUrl?: string;
  catalog: AffiliateLink[];
  config: AffiliateConfig;
  /** Busca na Amazon, injetada para este módulo continuar puro e testável. */
  searchAmazon?: (query: string) => Promise<AmazonSearchHit[]>;
}

export interface ResolvedProduct {
  origin: ProductOrigin;
  productUrl?: string;
  /** Já resolvido para o link que vai na CTA. */
  resolution?: AffiliateResolution;
  /** Ficha do catálogo — entra no artigo como fato verificado. */
  notes?: string;
  /** Impede a publicação monetizada seguir. */
  problem?: string;
  /** Não impede, mas precisa ser lido. */
  warning?: string;
  /** Quando o pedido foi ambíguo, quem eram os candidatos. */
  candidates?: AffiliateLink[];
  /** Foto do produto encontrada. Ainda NÃO passou pela política de publicação. */
  imageUrl?: string;
  /**
   * A foto veio do cadastro do próprio usuário (SiteStripe, por exemplo), e
   * não de um raspador — é o que libera imagem da Amazon no artigo.
   */
  imageFromOfficialSource?: boolean;
}

/**
 * O resultado da busca é mesmo o produto pedido?
 *
 * A busca devolve o que se parece com a consulta, não o que é a consulta —
 * pedir "Fone XYZ Pro" pode trazer "Capa para Fone XYZ Pro" em primeiro. Sem
 * esta conferência, o review sairia com o link da capa.
 *
 * A regra: o título tem que conter todas as palavras que distinguem o pedido.
 */
export function searchHitMatches(title: string, query: string): boolean {
  const pedidos = tokenize(query);
  if (pedidos.length === 0) return false;
  const doTitulo = new Set(tokenize(title));
  return pedidos.every((p) => doTitulo.has(p));
}

export async function resolveProductForReview(input: ResolveProductInput): Promise<ResolvedProduct> {
  const { productName, catalog, config } = input;

  // 1) Passada na mão.
  const informada = input.productUrl?.trim();
  if (informada) {
    return {
      origin: "informado",
      productUrl: informada,
      resolution: resolveAffiliateUrl({ url: informada, affiliateUrl: input.affiliateUrl }, config),
    };
  }

  // 2) Catálogo do usuário.
  const achado = findInCatalog(catalog, productName);
  if (achado) {
    const resolution = resolveAffiliateUrl(
      { url: achado.entry.productUrl, affiliateUrl: achado.entry.affiliateUrl, fromCatalog: true },
      config,
    );
    return {
      origin: "catalogo",
      productUrl: achado.entry.productUrl,
      resolution,
      notes: achado.entry.notes,
      problem: resolution.problem,
      warning: resolution.warning,
      imageUrl: achado.entry.imageUrl,
      imageFromOfficialSource: true,
    };
  }

  const ambiguos = ambiguousMatches(catalog, productName);
  if (ambiguos.length > 0) {
    return {
      origin: "nao-encontrado",
      candidates: ambiguos,
      problem: `"${productName}" pode ser mais de um produto do seu catálogo: ${ambiguos
        .map((c) => c.name)
        .join(", ")}. Peça pelo nome completo.`,
    };
  }

  // 3) Busca na Amazon — o único marketplace em que achar a URL basta.
  if (input.searchAmazon) {
    let hits: AmazonSearchHit[] = [];
    try {
      hits = await input.searchAmazon(productName);
    } catch (e) {
      return {
        origin: "nao-encontrado",
        problem: `A busca de produto falhou: ${e instanceof Error ? e.message : "erro"}. Cadastre o link no catálogo ou passe a URL do produto.`,
      };
    }

    const bom = hits.find((h) => searchHitMatches(h.title, productName));
    if (bom) {
      const resolution = resolveAffiliateUrl({ url: bom.url }, config);
      return {
        origin: "busca-amazon",
        productUrl: bom.url,
        resolution,
        problem: resolution.problem,
        warning: resolution.warning,
        imageUrl: bom.imageUrl,
      };
    }

    if (hits.length > 0) {
      return {
        origin: "nao-encontrado",
        problem: `A busca trouxe resultados, mas nenhum bate com "${productName}" (o mais próximo foi "${hits[0].title}"). Confira o nome ou cadastre o link no catálogo.`,
      };
    }
  }

  return {
    origin: "nao-encontrado",
    problem: `Não encontrei "${productName}" no seu catálogo de links nem na busca. Cadastre o link do produto no catálogo — depois disso, basta pedir pelo nome.`,
  };
}
