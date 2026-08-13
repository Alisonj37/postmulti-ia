import { describe, it, expect, vi } from "vitest";
import { resolveProductForReview, searchHitMatches } from "../../cf-shared/affiliateResolve";
import type { AffiliateLink } from "../../cf-shared/affiliateCatalog";

const AMAZON = "https://www.amazon.com.br/dp/B0ABCDEFGH";
const ML = "https://produto.mercadolivre.com.br/MLB-123456789-fone";

const catalogo: AffiliateLink[] = [
  { id: "1", name: "Fone XYZ Pro", marketplace: "amazon", productUrl: AMAZON, notes: "Bluetooth 5.3" },
  {
    id: "2",
    name: "Panela Elétrica Turbo",
    marketplace: "mercadolivre",
    productUrl: ML,
    affiliateUrl: "https://mercadolivre.com/sec/1AbCdEf",
  },
];

const config = { amazonTag: "meusite-20" };

describe("searchHitMatches", () => {
  it("aceita o título que contém o produto pedido", () => {
    expect(searchHitMatches("Fone de Ouvido XYZ Pro Bluetooth", "Fone XYZ Pro")).toBe(true);
  });

  it("recusa o acessório que veio junto na busca", () => {
    // Pedir "Fone XYZ Pro" e receber "Capa para Fone XYZ Pro" em primeiro é o
    // caso normal da busca — sem esta trava, o review sairia com o link da capa.
    expect(searchHitMatches("Capa para Fone ABC", "Fone XYZ Pro")).toBe(false);
  });

  it("pedido vazio não casa com nada", () => {
    expect(searchHitMatches("qualquer coisa", "  ")).toBe(false);
  });
});

describe("resolveProductForReview", () => {
  it("URL passada na mão vence tudo", async () => {
    const r = await resolveProductForReview({
      productName: "Fone XYZ Pro",
      productUrl: "https://www.amazon.com.br/dp/B0OUTROOO1",
      catalog: catalogo,
      config,
    });
    expect(r.origin).toBe("informado");
    expect(r.productUrl).toBe("https://www.amazon.com.br/dp/B0OUTROOO1");
  });

  it("sem URL, acha no catálogo pelo nome e monta o link com a tag", async () => {
    // É este o pedido: "faz um review do Fone XYZ Pro" sem passar link nenhum.
    const r = await resolveProductForReview({ productName: "faz um review do Fone XYZ Pro", catalog: catalogo, config });
    expect(r.origin).toBe("catalogo");
    expect(r.resolution?.url).toBe(`${AMAZON}?tag=meusite-20`);
    expect(r.problem).toBeUndefined();
  });

  it("traz a ficha do catálogo para o artigo usar como fato", async () => {
    const r = await resolveProductForReview({ productName: "Fone XYZ Pro", catalog: catalogo, config });
    expect(r.notes).toBe("Bluetooth 5.3");
  });

  it("Mercado Livre: usa o link oficial guardado no catálogo", async () => {
    const r = await resolveProductForReview({ productName: "Panela Elétrica Turbo", catalog: catalogo, config });
    expect(r.origin).toBe("catalogo");
    expect(r.resolution?.url).toBe("https://mercadolivre.com/sec/1AbCdEf");
    expect(r.resolution?.source).toBe("catalogo");
  });

  it("pedido ambíguo não escolhe — devolve os candidatos", async () => {
    const dois: AffiliateLink[] = [
      { id: "a", name: "Fone XYZ", marketplace: "amazon", productUrl: AMAZON },
      { id: "b", name: "Fone XYZ", marketplace: "amazon", productUrl: AMAZON },
    ];
    const r = await resolveProductForReview({ productName: "Fone XYZ", catalog: dois, config });
    expect(r.origin).toBe("nao-encontrado");
    expect(r.candidates).toHaveLength(2);
    expect(r.problem).toMatch(/nome completo/i);
  });

  it("fora do catálogo, busca na Amazon e monta o link sozinho", async () => {
    const searchAmazon = vi.fn().mockResolvedValue([
      { title: "Cafeteira Expressa Inox 220v", url: "https://www.amazon.com.br/dp/B0CAFETEIR" },
    ]);
    const r = await resolveProductForReview({ productName: "Cafeteira Expressa Inox", catalog: catalogo, config, searchAmazon });
    expect(r.origin).toBe("busca-amazon");
    expect(r.resolution?.url).toContain("tag=meusite-20");
  });

  it("a busca é conferida: resultado que não bate não vira link", async () => {
    const searchAmazon = vi.fn().mockResolvedValue([
      { title: "Suporte para Cafeteira", url: "https://www.amazon.com.br/dp/B0SUPORTEE" },
    ]);
    const r = await resolveProductForReview({ productName: "Cafeteira Expressa Inox", catalog: [], config, searchAmazon });
    expect(r.origin).toBe("nao-encontrado");
    expect(r.problem).toMatch(/nenhum bate/i);
  });

  it("o catálogo vem ANTES da busca — o link do usuário é mais confiável", async () => {
    const searchAmazon = vi.fn().mockResolvedValue([{ title: "Fone XYZ Pro", url: "https://www.amazon.com.br/dp/B0OUTRO123" }]);
    const r = await resolveProductForReview({ productName: "Fone XYZ Pro", catalog: catalogo, config, searchAmazon });
    expect(r.origin).toBe("catalogo");
    expect(searchAmazon).not.toHaveBeenCalled();
  });

  it("busca que falha vira instrução, não artigo sem link em silêncio", async () => {
    const searchAmazon = vi.fn().mockRejectedValue(new Error("429 sem cota"));
    const r = await resolveProductForReview({ productName: "Aspirador Robô", catalog: [], config, searchAmazon });
    expect(r.problem).toMatch(/429 sem cota/);
    expect(r.problem).toMatch(/catálogo/i);
  });

  it("sem busca configurada, diz o que fazer em vez de só falhar", async () => {
    const r = await resolveProductForReview({ productName: "Aspirador Robô", catalog: catalogo, config });
    expect(r.origin).toBe("nao-encontrado");
    expect(r.problem).toMatch(/Cadastre o link do produto/i);
  });

  it("produto do ML fora do catálogo NÃO é buscado na Amazon por engano", async () => {
    // Achar a URL do produto no ML não geraria link de afiliado — buscar lá
    // daria a falsa impressão de ter resolvido.
    const searchAmazon = vi.fn().mockResolvedValue([]);
    const r = await resolveProductForReview({ productName: "Panela Que Não Existe", catalog: catalogo, config, searchAmazon });
    expect(r.origin).toBe("nao-encontrado");
  });

  it("Amazon sem tag configurada: o problema chega a quem chamou", async () => {
    const r = await resolveProductForReview({ productName: "Fone XYZ Pro", catalog: catalogo, config: {} });
    expect(r.problem).toMatch(/não rastreia/i);
  });
});
