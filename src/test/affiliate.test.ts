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
  extractMlMattParams,
  buildMlAffiliateUrl,
  decideProductImage,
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

describe("extractMlMattParams", () => {
  it("lê os parâmetros de um link gerado na Central", () => {
    // Colar o link inteiro em vez de digitar matt_tool: é um número que
    // ninguém decora, e digitar errado manda a comissão para o vazio.
    const r = extractMlMattParams("https://www.mercadolivre.com.br/p/MLB123?matt_word=meunome&matt_tool=78793736");
    expect(r).toEqual({ mattWord: "meunome", mattTool: "78793736" });
  });

  it("link encurtado não carrega os parâmetros — devolve nada em vez de fingir", () => {
    expect(extractMlMattParams("https://mercadolivre.com/sec/1AbCdEf")).toBeNull();
  });

  it("link de outro domínio não vale, mesmo trazendo os parâmetros", () => {
    expect(extractMlMattParams("https://loja.com/p?matt_word=x&matt_tool=1")).toBeNull();
  });

  it("faltando um dos dois, não serve", () => {
    expect(extractMlMattParams("https://www.mercadolivre.com.br/p/MLB1?matt_word=so-esse")).toBeNull();
  });
});

describe("buildMlAffiliateUrl", () => {
  const params = { mattWord: "meunome", mattTool: "78793736" };

  it("põe os parâmetros na URL do produto", () => {
    const r = buildMlAffiliateUrl("https://www.mercadolivre.com.br/p/MLB123456789", params);
    expect(r).toContain("matt_word=meunome");
    expect(r).toContain("matt_tool=78793736");
  });

  it("SUBSTITUI parâmetros existentes em vez de duplicar", () => {
    // Dois matt_word na mesma URL fazem o rastreio ir para o primeiro, e quem
    // publicou acharia que está rastreando.
    const r = buildMlAffiliateUrl("https://www.mercadolivre.com.br/p/MLB1?matt_word=outro&matt_tool=999", params);
    expect((r.match(/matt_word=/g) || []).length).toBe(1);
    expect(r).toContain("matt_word=meunome");
    expect(r).not.toContain("matt_word=outro");
  });

  it("recusa URL que não é do Mercado Livre", () => {
    expect(() => buildMlAffiliateUrl("https://www.amazon.com.br/dp/B0ABCDEFGH", params)).toThrow(/Mercado Livre/i);
  });

  it("sem os parâmetros, erra em vez de montar link que não rastreia", () => {
    expect(() => buildMlAffiliateUrl("https://www.mercadolivre.com.br/p/MLB1", { mattWord: "", mattTool: "" })).toThrow(/matt_word/i);
  });
});

describe("resolveAffiliateUrl — Mercado Livre automático", () => {
  const produto = "https://produto.mercadolivre.com.br/MLB-123456789-fone";
  const config = { mlMattWord: "meunome", mlMattTool: "78793736" };

  it("desligado, NÃO monta link — avisa e manda para o catálogo/Central", () => {
    // O padrão é o caminho oficial. Montar sozinho sem o usuário ter pedido
    // seria publicar em série apoiado num mecanismo não documentado.
    const r = resolveAffiliateUrl({ url: produto }, config);
    expect(r.source).toBe("sem-rastreio");
    expect(r.problem).toBeTruthy();
    expect(r.url).not.toContain("matt_word");
  });

  it("ligado, monta o link com os parâmetros do próprio usuário", () => {
    const r = resolveAffiliateUrl({ url: produto }, { ...config, mlAutoLink: true });
    expect(r.source).toBe("matt");
    expect(r.url).toContain("matt_word=meunome");
    expect(r.problem).toBeUndefined();
  });

  it("ligado, o link montado vem com o aviso de conferir no painel", () => {
    const r = resolveAffiliateUrl({ url: produto }, { ...config, mlAutoLink: true });
    expect(r.warning).toMatch(/relatório do painel/i);
  });

  it("o link do catálogo ganha do automático — o oficial vem primeiro", () => {
    const r = resolveAffiliateUrl(
      { url: produto, affiliateUrl: "https://mercadolivre.com/sec/1AbCdEf", fromCatalog: true },
      { ...config, mlAutoLink: true },
    );
    expect(r.url).toBe("https://mercadolivre.com/sec/1AbCdEf");
    expect(r.source).toBe("catalogo");
    expect(r.warning).toBeUndefined();
  });

  it("ligado mas sem parâmetros cadastrados: avisa, não inventa", () => {
    const r = resolveAffiliateUrl({ url: produto }, { mlAutoLink: true });
    expect(r.source).toBe("sem-rastreio");
    expect(r.problem).toMatch(/matt_word/i);
  });
});

describe("resolveAffiliateUrl — origem do link", () => {
  it("diz que o link da Amazon veio da tag", () => {
    expect(resolveAffiliateUrl({ url: "https://www.amazon.com.br/dp/B0ABCDEFGH" }, { amazonTag: "x-20" }).source).toBe("tag");
  });

  it("distingue link do catálogo de link colado agora", () => {
    const especial = "https://www.amazon.com.br/dp/B0ABCDEFGH?tag=x-20";
    expect(resolveAffiliateUrl({ url: especial, affiliateUrl: especial, fromCatalog: true }, {}).source).toBe("catalogo");
    expect(resolveAffiliateUrl({ url: especial, affiliateUrl: especial }, {}).source).toBe("colado");
  });
});

describe("decideProductImage", () => {
  it("Mercado Livre publica normalmente — o programa não restringe imagem", () => {
    const d = decideProductImage("https://http2.mlstatic.com/x.jpg", "mercadolivre");
    expect(d.url).toBe("https://http2.mlstatic.com/x.jpg");
    expect(d.warning).toBeUndefined();
  });

  it("Amazon vinda de raspador é BARRADA por padrão", () => {
    // O contrato de Associados exige canal oficial para imagem de produto, e
    // publicar fora dele é motivo de encerramento da conta — que é a fonte de
    // renda de quem usa isto. Por isso o padrão é não publicar.
    const d = decideProductImage("https://m.media-amazon.com/x.jpg", "amazon");
    expect(d.url).toBeUndefined();
    expect(d.warning).toMatch(/canal oficial|SiteStripe/i);
  });

  it("Amazon passa quando o dono ligou — mas o aviso vai junto", () => {
    const d = decideProductImage("https://m.media-amazon.com/x.jpg", "amazon", {
      allowScrapedAmazonImages: true,
    });
    expect(d.url).toBe("https://m.media-amazon.com/x.jpg");
    expect(d.warning).toBeTruthy();
  });

  it("foto cadastrada pelo usuário (SiteStripe) passa sem trava e sem aviso", () => {
    // O problema nunca foi a imagem — foi a ORIGEM dela.
    const d = decideProductImage("https://m.media-amazon.com/x.jpg", "amazon", {
      imageFromOfficialSource: true,
    });
    expect(d.url).toBe("https://m.media-amazon.com/x.jpg");
    expect(d.warning).toBeUndefined();
  });

  it("http é recusado — quebraria o cadeado do site publicado", () => {
    const d = decideProductImage("http://loja/x.jpg", "mercadolivre");
    expect(d.url).toBeUndefined();
    expect(d.warning).toMatch(/https/i);
  });

  it("sem foto nenhuma não vira aviso à toa", () => {
    expect(decideProductImage(undefined, "amazon")).toEqual({});
  });
});
