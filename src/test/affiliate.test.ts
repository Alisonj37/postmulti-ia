import { describe, it, expect } from "vitest";
import {
  DEFAULT_DISCLOSURE,
  DISCLOSURE_MARKER,
  buildAmazonAffiliateUrl,
  canonicalAmazonUrl,
  detectMarketplace,
  ensureDisclosure,
  extractAsin,
  extractMlbId,
  isValidMlAffiliateLink,
  resolveAffiliateUrl,
} from "../../cf-shared/affiliate";

describe("detectMarketplace", () => {
  it("reconhece Amazon, inclusive o encurtado oficial", () => {
    expect(detectMarketplace("https://www.amazon.com.br/dp/B0ABCDEFGH")).toBe("amazon");
    expect(detectMarketplace("https://amzn.to/3xYzAbC")).toBe("amazon");
  });

  it("reconhece Mercado Livre, inclusive o encurtado /sec/", () => {
    expect(detectMarketplace("https://produto.mercadolivre.com.br/MLB-123456789-fone")).toBe("mercadolivre");
    expect(detectMarketplace("https://mercadolivre.com/sec/1AbCdEf")).toBe("mercadolivre");
  });

  it("não cai em domínio parecido — a checagem é pelo fim do host", () => {
    // "amazon.com.br.golpe.com" não é a Amazon; aceitar isso mandaria o
    // leitor para um site qualquer com a cara de link de afiliado.
    expect(detectMarketplace("https://amazon.com.br.golpe.com/dp/B0ABCDEFGH")).toBe("outro");
    expect(detectMarketplace("https://naoemercadolivre.com/MLB-123456789")).toBe("outro");
  });

  it("texto que não é URL não vira loja", () => {
    expect(detectMarketplace("fone bluetooth barato")).toBe("outro");
    expect(detectMarketplace("javascript:alert(1)")).toBe("outro");
  });
});

describe("extractAsin", () => {
  it("acha o ASIN nos formatos de caminho que a Amazon usa", () => {
    expect(extractAsin("https://www.amazon.com.br/dp/B0ABCDEFGH")).toBe("B0ABCDEFGH");
    expect(extractAsin("https://www.amazon.com.br/gp/product/B0ABCDEFGH?th=1")).toBe("B0ABCDEFGH");
    expect(extractAsin("https://www.amazon.com.br/Fone-Bluetooth-XYZ/dp/B0ABCDEFGH/ref=sr_1_3")).toBe("B0ABCDEFGH");
  });

  it("acha no parâmetro asin", () => {
    expect(extractAsin("https://www.amazon.com.br/x?asin=B0ABCDEFGH")).toBe("B0ABCDEFGH");
  });

  it("devolve null quando não há ASIN — link encurtado não carrega o código", () => {
    expect(extractAsin("https://amzn.to/3xYzAbC")).toBeNull();
    expect(extractAsin("https://www.amazon.com.br/s?k=fone")).toBeNull();
  });
});

describe("canonicalAmazonUrl", () => {
  it("limpa os parâmetros de navegação e mantém o domínio do marketplace", () => {
    expect(canonicalAmazonUrl("https://www.amazon.com.br/Fone/dp/B0ABCDEFGH/ref=sr_1_3?pd_rd_w=abc&th=1")).toBe(
      "https://www.amazon.com.br/dp/B0ABCDEFGH",
    );
    // .com e .com.br são marketplaces distintos, com tags distintas.
    expect(canonicalAmazonUrl("https://www.amazon.com/dp/B0ABCDEFGH")).toBe("https://www.amazon.com/dp/B0ABCDEFGH");
  });

  it("sem ASIN, não inventa uma URL canônica", () => {
    expect(canonicalAmazonUrl("https://amzn.to/3xYzAbC")).toBeNull();
  });
});

describe("buildAmazonAffiliateUrl", () => {
  it("monta o Link Especial a partir da URL do produto", () => {
    expect(buildAmazonAffiliateUrl("https://www.amazon.com.br/Fone/dp/B0ABCDEFGH/ref=sr_1_3", "meusite-20")).toBe(
      "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=meusite-20",
    );
  });

  it("SUBSTITUI uma tag existente em vez de anexar outra", () => {
    // Duas tags na mesma URL: a Amazon usa a primeira, e a comissão iria para
    // a conta errada sem ninguém perceber.
    const out = buildAmazonAffiliateUrl("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=outro-20", "meusite-20");
    expect(out).toBe("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=meusite-20");
    expect(out.match(/tag=/g)).toHaveLength(1);
  });

  it("sem ASIN, preserva a URL e só acerta a tag", () => {
    const out = buildAmazonAffiliateUrl("https://www.amazon.com.br/s?k=fone&tag=velha-20", "meusite-20");
    expect(out).toContain("k=fone");
    expect(out).toContain("tag=meusite-20");
    expect(out).not.toContain("velha-20");
  });

  it("recusa tag vazia em vez de gerar link que não rastreia", () => {
    expect(() => buildAmazonAffiliateUrl("https://www.amazon.com.br/dp/B0ABCDEFGH", "  ")).toThrow(/tag de associado/i);
  });
});

describe("extractMlbId", () => {
  it("lê o id com e sem hífen", () => {
    expect(extractMlbId("https://produto.mercadolivre.com.br/MLB-123456789-fone-bluetooth")).toBe("MLB123456789");
    expect(extractMlbId("https://www.mercadolivre.com.br/p/MLB987654321")).toBe("MLB987654321");
  });

  it("devolve null quando não há id", () => {
    expect(extractMlbId("https://mercadolivre.com/sec/1AbCdEf")).toBeNull();
  });
});

describe("resolveAffiliateUrl", () => {
  it("Amazon: monta o link com a tag configurada", () => {
    const r = resolveAffiliateUrl({ url: "https://www.amazon.com.br/dp/B0ABCDEFGH" }, { amazonTag: "meusite-20" });
    expect(r.url).toBe("https://www.amazon.com.br/dp/B0ABCDEFGH?tag=meusite-20");
    expect(r.problem).toBeUndefined();
  });

  it("Amazon: respeita um Link Especial colado do SiteStripe", () => {
    const especial = "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=doSiteStripe-20&linkCode=ll1";
    const r = resolveAffiliateUrl({ url: "https://www.amazon.com.br/dp/B0ABCDEFGH", affiliateUrl: especial }, {});
    expect(r.url).toBe(especial);
  });

  it("Amazon sem tag: avisa em vez de devolver link sem rastreio em silêncio", () => {
    const r = resolveAffiliateUrl({ url: "https://www.amazon.com.br/dp/B0ABCDEFGH" }, {});
    expect(r.problem).toMatch(/não rastreia/i);
  });

  it("Mercado Livre: exige o link gerado na Central de Afiliados", () => {
    // O ML não tem parâmetro público que transforme URL comum em link de
    // afiliado — inventar um produziria meses de trabalho sem comissão.
    const r = resolveAffiliateUrl({ url: "https://produto.mercadolivre.com.br/MLB-123456789-fone" }, {});
    expect(r.problem).toMatch(/Central de Afiliados/i);
    expect(r.url).not.toContain("tag=");
  });

  it("Mercado Livre: usa o link colado quando ele é do ML", () => {
    const r = resolveAffiliateUrl(
      { url: "https://produto.mercadolivre.com.br/MLB-123456789-fone", affiliateUrl: "https://mercadolivre.com/sec/1AbCdEf" },
      {},
    );
    expect(r.url).toBe("https://mercadolivre.com/sec/1AbCdEf");
    expect(r.problem).toBeUndefined();
  });

  it("Mercado Livre: recusa link colado de outro domínio", () => {
    const r = resolveAffiliateUrl(
      { url: "https://produto.mercadolivre.com.br/MLB-123456789-fone", affiliateUrl: "https://bit.ly/abc" },
      {},
    );
    expect(r.problem).toMatch(/não é um endereço do Mercado Livre/i);
  });

  it("loja desconhecida: entrega o link, mas diz que não há rastreamento", () => {
    const r = resolveAffiliateUrl({ url: "https://loja-qualquer.com/produto" }, { amazonTag: "meusite-20" });
    expect(r.marketplace).toBe("outro");
    expect(r.problem).toMatch(/sem rastreamento/i);
  });
});

describe("isValidMlAffiliateLink", () => {
  it("aceita domínios do Mercado Livre e recusa encurtador genérico", () => {
    expect(isValidMlAffiliateLink("https://mercadolivre.com/sec/1AbCdEf")).toBe(true);
    expect(isValidMlAffiliateLink("https://bit.ly/abc")).toBe(false);
  });
});

describe("ensureDisclosure", () => {
  it("põe a divulgação no topo — antes do primeiro link, não no rodapé", () => {
    const out = ensureDisclosure("<p>Primeiro parágrafo</p>");
    expect(out.indexOf(DEFAULT_DISCLOSURE)).toBeLessThan(out.indexOf("Primeiro parágrafo"));
  });

  it("não duplica quando já existe", () => {
    const once = ensureDisclosure("<p>Texto</p>");
    expect(ensureDisclosure(once)).toBe(once);
    expect(once.match(new RegExp(DISCLOSURE_MARKER, "g"))).toHaveLength(1);
  });

  it("usa o texto do usuário quando ele configurou um", () => {
    expect(ensureDisclosure("<p>Texto</p>", "Contém links pagos.")).toContain("Contém links pagos.");
  });

  it("texto em branco cai no padrão em vez de publicar sem aviso", () => {
    expect(ensureDisclosure("<p>Texto</p>", "   ")).toContain(DEFAULT_DISCLOSURE);
  });
});
