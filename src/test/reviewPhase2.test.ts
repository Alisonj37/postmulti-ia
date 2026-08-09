import { describe, it, expect } from "vitest";
import {
  DEFAULT_RAPIDAPI_HOST,
  detailsRequest,
  factsToNotes,
  normalizeCandidate,
  parseProductDetails,
  parseSearchResults,
  searchRequest,
} from "../../cf-shared/productLookup";
import { hasBlockers, runPreflight } from "../../cf-shared/preflight";
import { CHANNEL_CTA, buildSocialPostPrompt, checkChannelRules, trimToChannel } from "../../cf-shared/socialPost";
import { DISCLOSURE_MARKER, ensureDisclosure } from "../../cf-shared/affiliate";

// ─────────────────────────────────────────── busca de produto

describe("requisições ao provedor de dados", () => {
  it("busca por termo manda a chave no cabeçalho e o país", () => {
    const r = searchRequest({ key: "abc" }, "fone bluetooth");
    expect(r.url).toContain(DEFAULT_RAPIDAPI_HOST);
    expect(r.url).toContain("query=fone+bluetooth");
    expect(r.url).toContain("country=BR");
    expect(r.headers["x-rapidapi-key"]).toBe("abc");
  });

  it("aceita host próprio — cada assinatura no RapidAPI tem o seu", () => {
    const r = searchRequest({ key: "abc", host: "https://outra-api.p.rapidapi.com/" }, "x");
    expect(r.url.startsWith("https://outra-api.p.rapidapi.com/search?")).toBe(true);
    expect(r.headers["x-rapidapi-host"]).toBe("outra-api.p.rapidapi.com");
  });

  it("detalhe por ASIN normaliza para maiúsculas", () => {
    expect(detailsRequest({ key: "abc" }, "b0abcdefgh").url).toContain("asin=B0ABCDEFGH");
  });
});

describe("normalizeCandidate", () => {
  it("lê o formato da Real-Time Amazon Data", () => {
    const c = normalizeCandidate({
      asin: "B0ABCDEFGH",
      product_title: "Fone XYZ Pro",
      product_byline: "Marca: XYZ",
      product_url: "https://www.amazon.com.br/dp/B0ABCDEFGH",
      product_photo: "https://m.media-amazon.com/x.jpg",
      product_price: "R$ 199,90",
      product_star_rating: "4.5",
      product_num_ratings: 1200,
    });
    expect(c?.externalId).toBe("B0ABCDEFGH");
    expect(c?.title).toBe("Fone XYZ Pro");
    expect(c?.brand).toBe("XYZ");
    expect(c?.rating).toBe(4.5);
    expect(c?.ratingCount).toBe(1200);
  });

  it("aceita nomes alternativos — trocar de assinatura não pode quebrar tudo", () => {
    const c = normalizeCandidate({ id: "X1", title: "Produto", url: "https://loja/x", image: "https://loja/x.jpg" });
    expect(c?.externalId).toBe("X1");
    expect(c?.title).toBe("Produto");
    expect(c?.imageUrl).toBe("https://loja/x.jpg");
  });

  it("item sem título ou sem id é descartado em vez de virar produto vazio", () => {
    expect(normalizeCandidate({ asin: "B0ABCDEFGH" })).toBeNull();
    expect(normalizeCandidate({ product_title: "Só o nome" })).toBeNull();
    expect(normalizeCandidate("texto")).toBeNull();
  });

  it("monta a URL do produto quando o provedor não manda uma", () => {
    expect(normalizeCandidate({ asin: "B0ABCDEFGH", title: "X" })?.url).toBe("https://www.amazon.com.br/dp/B0ABCDEFGH");
  });
});

describe("parseSearchResults", () => {
  it("acha a lista nos formatos de envelope mais comuns", () => {
    const item = { asin: "A1", product_title: "P" };
    expect(parseSearchResults({ data: { products: [item] } })).toHaveLength(1);
    expect(parseSearchResults({ products: [item] })).toHaveLength(1);
    expect(parseSearchResults({ data: { results: [item] } })).toHaveLength(1);
  });

  it("resposta inesperada devolve lista vazia em vez de estourar", () => {
    expect(parseSearchResults({ mensagem: "nada" })).toEqual([]);
    expect(parseSearchResults(null)).toEqual([]);
  });
});

describe("parseProductDetails", () => {
  const payload = {
    data: {
      asin: "B0ABCDEFGH",
      product_title: "Fone XYZ Pro",
      product_price: "R$ 199,90",
      product_photo: "https://m.media-amazon.com/x.jpg",
      product_information: { Bateria: "30 horas", Peso: "250 g" },
      product_description: "Fone com cancelamento de ruído.",
    },
  };

  it("junta a ficha técnica de onde ela estiver", () => {
    const d = parseProductDetails(payload);
    expect(d?.specs.Bateria).toBe("30 horas");
    expect(d?.description).toContain("cancelamento");
  });

  it("preço e foto NÃO entram no que é utilizável em conteúdo", () => {
    // O contrato de Associados exige preço atual da fonte oficial, e imagem da
    // Amazon fora dos canais oficiais é risco de conta.
    const d = parseProductDetails(payload);
    expect(d?.priceLabel).toBe("R$ 199,90");
    expect(JSON.stringify(d?.usableInContent)).not.toContain("199,90");
    expect(JSON.stringify(d?.usableInContent)).not.toContain("media-amazon");
  });

  it("aceita ficha em lista de pares", () => {
    const d = parseProductDetails({ data: { asin: "A1", title: "P", specifications: [{ name: "Cor", value: "Preto" }] } });
    expect(d?.specs.Cor).toBe("Preto");
  });

  it("factsToNotes sai em pares prontos para o prompt, sem preço", () => {
    const notes = factsToNotes(parseProductDetails(payload)!);
    expect(notes).toContain("Bateria: 30 horas");
    expect(notes).not.toContain("199,90");
  });
});

// ─────────────────────────────────────────── preflight

const baseHtml = ensureDisclosure(`<p>${"conteúdo do artigo ".repeat(60)}</p>`);

const okInput = {
  mode: "review" as const,
  experience: "research" as const,
  title: "Review do Fone XYZ",
  html: baseHtml,
  siteId: "s1",
  monetized: true,
  metaDescription: "resumo",
};

describe("runPreflight", () => {
  it("artigo correto passa sem bloqueio", () => {
    expect(hasBlockers(runPreflight(okInput))).toBe(false);
  });

  it("bloqueia publicação monetizada com link que não rastreia", () => {
    const issues = runPreflight({ ...okInput, affiliateProblem: "sem tag da Amazon" });
    expect(hasBlockers(issues)).toBe(true);
    expect(issues.find((i) => i.level === "block")?.message).toMatch(/Link de afiliado/);
  });

  it("bloqueia conteúdo monetizado sem a divulgação", () => {
    const semAviso = { ...okInput, html: baseHtml.replace(DISCLOSURE_MARKER, "x") };
    expect(runPreflight(semAviso).some((i) => i.level === "block" && /divulgação/i.test(i.message))).toBe(true);
  });

  it("bloqueia 'eu testei' num review por pesquisa", () => {
    const mentira = { ...okInput, html: `${baseHtml}<p>Eu testei por duas semanas.</p>` };
    expect(runPreflight(mentira).some((i) => i.level === "block" && /teste pessoal/i.test(i.message))).toBe(true);
  });

  it("aceita 'eu testei' quando o produto foi mesmo testado", () => {
    const honesto = { ...okInput, experience: "hands_on" as const, html: `${baseHtml}<p>Eu testei por duas semanas.</p>` };
    expect(hasBlockers(runPreflight(honesto))).toBe(false);
  });

  it("bloqueia sem site escolhido e sem título", () => {
    expect(runPreflight({ ...okInput, siteId: undefined }).some((i) => i.level === "block")).toBe(true);
    expect(runPreflight({ ...okInput, title: "  " }).some((i) => i.level === "block")).toBe(true);
  });

  it("avisa (sem bloquear) sobre artigo curto, meta ausente e preço no texto", () => {
    const curto = runPreflight({ ...okInput, html: ensureDisclosure("<p>curto</p>"), metaDescription: "" });
    expect(hasBlockers(curto)).toBe(false);
    expect(curto.filter((i) => i.level === "warn").length).toBeGreaterThanOrEqual(2);

    const comPreco = runPreflight({ ...okInput, html: `${baseHtml}<p>Por apenas R$ 199,90</p>` });
    expect(comPreco.some((i) => i.level === "warn" && /preço/i.test(i.message))).toBe(true);
  });

  it("artigo comum não exige divulgação nem link", () => {
    const artigo = { ...okInput, mode: "article" as const, monetized: false, html: `<p>${"texto ".repeat(200)}</p>` };
    expect(hasBlockers(runPreflight(artigo))).toBe(false);
  });
});

// ─────────────────────────────────────────── posts por rede

describe("buildSocialPostPrompt", () => {
  it("Instagram: proíbe URL e manda para o link da bio", () => {
    const p = buildSocialPostPrompt({
      channel: "instagram",
      articleTitle: "Review do Fone XYZ",
      summary: "resumo",
      ctaUrl: "https://amzn/x?tag=a-20",
    });
    expect(p).toContain("link da bio");
    expect(p).toContain("Não inclua nenhuma URL");
    expect(p).not.toContain("https://amzn/x");
  });

  it("Facebook: passa o link para ser usado no texto", () => {
    const p = buildSocialPostPrompt({
      channel: "facebook",
      articleTitle: "t",
      summary: "s",
      ctaUrl: "https://amzn/x?tag=a-20",
    });
    expect(p).toContain("https://amzn/x?tag=a-20");
  });

  it("link que não rastreia não vai para o post", () => {
    const p = buildSocialPostPrompt({
      channel: "facebook",
      articleTitle: "t",
      summary: "s",
      ctaUrl: "https://loja/x",
      ctaProblem: "sem rastreamento",
    });
    expect(p).toContain("Não inclua nenhuma URL");
  });

  it("pede marcação de publicidade", () => {
    expect(buildSocialPostPrompt({ channel: "x", articleTitle: "t", summary: "s" })).toContain("publicidade");
  });
});

describe("checkChannelRules", () => {
  it("acusa URL colada onde ela não é clicável", () => {
    expect(checkChannelRules("Confira: https://amzn.to/x", "instagram")[0]).toMatch(/não tem link clicável/);
    expect(checkChannelRules("Confira: https://amzn.to/x", "tiktok").length).toBe(1);
  });

  it("aceita URL onde o canal permite", () => {
    expect(checkChannelRules("Confira: https://amzn.to/x", "facebook")).toEqual([]);
  });

  it("acusa texto acima do limite do canal", () => {
    expect(checkChannelRules("a".repeat(400), "x")[0]).toMatch(/limite/);
  });
});

describe("trimToChannel", () => {
  it("corta no limite sem partir palavra", () => {
    const texto = `${"palavra ".repeat(60)}fim`;
    const out = trimToChannel(texto, "x");
    expect(out.length).toBeLessThanOrEqual(CHANNEL_CTA.x.maxChars);
    expect(out.endsWith("palavr")).toBe(false);
  });

  it("texto dentro do limite passa intacto", () => {
    expect(trimToChannel("curto", "x")).toBe("curto");
  });
});
