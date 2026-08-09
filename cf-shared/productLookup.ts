// Busca de produto — descoberta e ficha técnica, não preço.
//
// POR QUE A FONTE É PLUGÁVEL E POR QUE ELA NÃO ALIMENTA PREÇO:
//
// A PA-API da Amazon foi desligada em maio de 2026 e a sucessora (Creators
// API) exige conta de Associado elegível, o que depende de já ter vendido.
// Quem está começando não tem nenhuma das duas. As APIs de dados da Amazon no
// RapidAPI resolvem esse impasse: são raspadores de terceiros, funcionam sem
// elegibilidade, e servem muito bem para ACHAR o produto e montar a ficha
// técnica que vira o texto.
//
// O que elas NÃO podem alimentar é preço, disponibilidade e imagem publicada.
// Não por preciosismo: o contrato de Associados exige que preço exibido seja
// atual e venha da fonte oficial, e preço raspado envelhece em horas. Imagem
// de produto da Amazon fora dos canais oficiais é risco de conta. Por isso o
// normalizador abaixo separa explicitamente o que é utilizável no conteúdo
// (`usableInContent`) do que é só referência para quem está escolhendo o
// produto na tela.
//
// A fonte é uma configuração e não uma dependência: quando a conta ficar
// elegível, entra um adaptador da Creators API sem que a tela mude.

export type ProductSourceId = "rapidapi" | "manual";

export interface ProductCandidate {
  externalId: string;
  title: string;
  brand?: string;
  url: string;
  imageUrl?: string;
  /** Só para escolher na tela — NÃO entra no artigo. */
  priceLabel?: string;
  rating?: number;
  ratingCount?: number;
  marketplace: string;
}

export interface ProductDetails extends ProductCandidate {
  specs: Record<string, string>;
  description?: string;
  /** Campos que podem ir para o texto publicado. Preço e imagem ficam de fora. */
  usableInContent: { title: string; brand?: string; specs: Record<string, string>; description?: string };
}

/** Host padrão. Fica configurável porque cada assinatura no RapidAPI tem o seu. */
export const DEFAULT_RAPIDAPI_HOST = "real-time-amazon-data.p.rapidapi.com";

export interface RapidApiConfig {
  key: string;
  host?: string;
  /** Domínio da Amazon: BR, US… */
  country?: string;
}

function hostOf(config: RapidApiConfig): string {
  return (config.host || DEFAULT_RAPIDAPI_HOST).trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

export function searchRequest(config: RapidApiConfig, query: string): { url: string; headers: Record<string, string> } {
  const host = hostOf(config);
  const params = new URLSearchParams({ query: query.trim(), country: config.country || "BR", page: "1" });
  return {
    url: `https://${host}/search?${params}`,
    headers: { "x-rapidapi-key": config.key, "x-rapidapi-host": host },
  };
}

export function detailsRequest(config: RapidApiConfig, asin: string): { url: string; headers: Record<string, string> } {
  const host = hostOf(config);
  const params = new URLSearchParams({ asin: asin.trim().toUpperCase(), country: config.country || "BR" });
  return {
    url: `https://${host}/product-details?${params}`,
    headers: { "x-rapidapi-key": config.key, "x-rapidapi-host": host },
  };
}

/** Primeiro valor presente entre vários nomes possíveis do mesmo campo. */
function firstOf(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

function numberOf(obj: Record<string, unknown>, keys: string[]): number | undefined {
  const raw = firstOf(obj, keys);
  if (raw === undefined) return undefined;
  const n = Number(String(raw).replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Converte um item da resposta num candidato.
 *
 * Aceita variações de nome de propósito: as APIs de dados da Amazon no
 * RapidAPI são de fornecedores diferentes e usam `product_title`, `title` ou
 * `name` para a mesma coisa. Amarrar num único nome faria a integração quebrar
 * ao trocar de assinatura — e trocar de assinatura é comum quando uma sai do ar.
 */
export function normalizeCandidate(raw: unknown, marketplace = "amazon"): ProductCandidate | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;

  const title = firstOf(o, ["product_title", "title", "name", "product_name"]);
  const externalId = firstOf(o, ["asin", "product_id", "id"]);
  if (!title || !externalId) return null;

  return {
    externalId,
    title,
    brand: firstOf(o, ["product_byline", "brand", "manufacturer"])?.replace(/^(Marca:|Visite a loja|by)\s*/i, ""),
    url: firstOf(o, ["product_url", "url", "link"]) || `https://www.amazon.com.br/dp/${externalId}`,
    imageUrl: firstOf(o, ["product_photo", "image", "thumbnail", "main_image"]),
    priceLabel: firstOf(o, ["product_price", "price", "current_price"]),
    rating: numberOf(o, ["product_star_rating", "rating", "stars"]),
    ratingCount: numberOf(o, ["product_num_ratings", "ratings_total", "reviews_count"]),
    marketplace,
  };
}

/** Extrai a lista de itens, cobrindo os formatos de envelope mais comuns. */
export function parseSearchResults(payload: unknown, marketplace = "amazon"): ProductCandidate[] {
  const root = (payload ?? {}) as Record<string, unknown>;
  const data = (root.data ?? root) as Record<string, unknown>;
  const list =
    (Array.isArray(data.products) && data.products) ||
    (Array.isArray(data.results) && data.results) ||
    (Array.isArray(root.products) && root.products) ||
    (Array.isArray(root) ? (root as unknown[]) : []);

  return (list as unknown[]).map((i) => normalizeCandidate(i, marketplace)).filter((c): c is ProductCandidate => !!c);
}

/** Ficha técnica: aceita objeto {chave: valor} ou lista de pares. */
function parseSpecs(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      const k = firstOf(o, ["name", "key", "label"]);
      const v = firstOf(o, ["value", "val", "text"]);
      if (k && v) out[k] = v;
    }
    return out;
  }

  if (typeof raw === "object") {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) out[k] = v.trim();
      else if (typeof v === "number") out[k] = String(v);
    }
  }
  return out;
}

export function parseProductDetails(payload: unknown, marketplace = "amazon"): ProductDetails | null {
  const root = (payload ?? {}) as Record<string, unknown>;
  const data = (root.data ?? root) as Record<string, unknown>;
  const base = normalizeCandidate(data, marketplace);
  if (!base) return null;

  const specs = {
    ...parseSpecs(data.product_information),
    ...parseSpecs(data.product_details),
    ...parseSpecs(data.specifications),
  };
  const description = firstOf(data, ["product_description", "description", "about_product"]);

  return {
    ...base,
    specs,
    description,
    // A separação que protege a conta: preço e foto ficam fora do que vira texto.
    usableInContent: { title: base.title, brand: base.brand, specs, description },
  };
}

/**
 * Texto de ficha para o motor de conteúdo.
 *
 * Sai como pares "campo: valor" porque é assim que o prompt do Content Studio
 * espera receber fatos verificados — e porque um bloco assim é fácil de o
 * usuário conferir e corrigir antes de gerar.
 */
export function factsToNotes(details: ProductDetails): string {
  const lines: string[] = [];
  if (details.brand) lines.push(`Marca: ${details.brand}`);
  for (const [k, v] of Object.entries(details.usableInContent.specs)) lines.push(`${k}: ${v}`);
  if (details.description) lines.push("", details.description);
  return lines.join("\n").slice(0, 6000);
}
