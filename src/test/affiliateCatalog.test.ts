import { describe, it, expect } from "vitest";
import {
  ambiguousMatches,
  findInCatalog,
  normalizeName,
  scoreEntry,
  tokenize,
  validateLink,
  type AffiliateLink,
} from "../../cf-shared/affiliateCatalog";

const link = (over: Partial<AffiliateLink>): AffiliateLink => ({
  id: over.id || Math.random().toString(36),
  name: "Fone XYZ Pro",
  marketplace: "amazon",
  productUrl: "https://www.amazon.com.br/dp/B0ABCDEFGH",
  ...over,
});

describe("normalizeName", () => {
  it("tira acento, caixa e pontuação", () => {
    expect(normalizeName("Cafeteira Expressa Inox!")).toBe("cafeteira expressa inox");
    expect(normalizeName("FONE XYZ-Pro")).toBe("fone xyz pro");
  });
});

describe("tokenize", () => {
  it("descarta as palavras que não distinguem um produto de outro", () => {
    // Sem isso, "review do fone" casaria com qualquer cadastro que tivesse "do".
    expect(tokenize("review do Fone XYZ")).toEqual(["fone", "xyz"]);
  });
});

describe("scoreEntry", () => {
  const fone = link({ name: "Fone XYZ Pro" });

  it("o cadastro certo pontua mais que o parecido", () => {
    // É o que impede o review do "Fone XYZ" sair com o link do "Fone ABC".
    const abc = link({ name: "Fone ABC Studio" });
    expect(scoreEntry(fone, "fone xyz pro")).toBeGreaterThan(scoreEntry(abc, "fone xyz pro"));
  });

  it("casa quando todas as palavras pedidas estão no nome", () => {
    expect(scoreEntry(fone, "fone xyz")).toBeGreaterThan(0);
    expect(scoreEntry(fone, "Fone XYZ Pro")).toBeGreaterThan(0);
  });

  it("o encaixe mais justo pontua mais que o mais folgado", () => {
    const exato = link({ name: "Fone XYZ Pro" });
    const maior = link({ name: "Fone XYZ Pro Max Edição Especial" });
    expect(scoreEntry(exato, "fone xyz pro")).toBeGreaterThan(scoreEntry(maior, "fone xyz pro"));
  });

  it("apelido conta tanto quanto o nome", () => {
    const comApelido = link({ name: "Fone XYZ Pro", aliases: ["fone da jbl"] });
    expect(scoreEntry(comApelido, "fone da jbl")).toBeGreaterThan(0);
  });

  it("pedido em frase natural encontra o produto no meio dela", () => {
    // O pedido vem como "faz um review do Fone XYZ Pro", não como nome limpo.
    expect(scoreEntry(fone, "faz um review do Fone XYZ Pro")).toBeGreaterThan(0);
  });

  it("busca vazia não casa com nada", () => {
    expect(scoreEntry(fone, "   ")).toBe(0);
    expect(scoreEntry(fone, "review de")).toBe(0);
  });
});

describe("findInCatalog", () => {
  const catalogo = [
    link({ id: "1", name: "Fone XYZ Pro" }),
    link({ id: "2", name: "Cafeteira Expressa Inox" }),
    link({ id: "3", name: "Fone ABC Studio" }),
  ];

  it("acha o produto pelo nome, sem ninguém passar URL", () => {
    expect(findInCatalog(catalogo, "faz um review do Fone XYZ Pro")?.entry.id).toBe("1");
  });

  it("acha com o nome escrito diferente", () => {
    expect(findInCatalog(catalogo, "cafeteira expressa inox")?.entry.id).toBe("2");
  });

  it("produto que não está no catálogo devolve nada, não o mais parecido", () => {
    expect(findInCatalog(catalogo, "Aspirador Robô")).toBeNull();
  });

  it("uma palavra genérica não escolhe entre dois produtos parecidos", () => {
    // "fone" sozinho serve para o XYZ Pro e para o ABC Studio — escolher um
    // seria publicar o link do outro metade das vezes.
    expect(findInCatalog(catalogo, "review do fone")).toBeNull();
    expect(ambiguousMatches(catalogo, "review do fone").map((e) => e.id).sort()).toEqual(["1", "3"]);
  });

  it("uma palavra solta não basta nem com um cadastro só", () => {
    // "Panela Que Não Existe" e "Panela Elétrica Turbo" dividem "panela" e são
    // produtos diferentes. Aceitar publicaria o review apontando para o errado.
    const so = [link({ id: "u", name: "Panela Elétrica Turbo" })];
    expect(findInCatalog(so, "Panela Que Não Existe")).toBeNull();
    expect(findInCatalog(so, "review do fone")).toBeNull();
  });

  it("mas nome de uma palavra só casa com essa palavra", () => {
    // Um cadastro chamado "Airfryer" não teria como atingir duas palavras.
    const so = [link({ id: "u", name: "Airfryer", aliases: [] })];
    expect(findInCatalog(so, "faz um review da Airfryer")?.entry.id).toBe("u");
  });

  it("quem encostou e não foi escolhido vira sugestão", () => {
    const so = [link({ id: "u", name: "Panela Elétrica Turbo" })];
    expect(ambiguousMatches(so, "review da panela").map((e) => e.id)).toEqual(["u"]);
  });

  it("empate devolve nada em vez de chutar entre dois produtos", () => {
    // Publicar o link do produto errado é pior do que não achar link nenhum.
    const dois = [link({ id: "a", name: "Fone XYZ" }), link({ id: "b", name: "Fone XYZ" })];
    expect(findInCatalog(dois, "fone xyz")).toBeNull();
  });

  it("no empate, diz QUAIS são os candidatos", () => {
    const dois = [link({ id: "a", name: "Fone XYZ" }), link({ id: "b", name: "Fone XYZ" })];
    expect(ambiguousMatches(dois, "fone xyz").map((e) => e.id)).toEqual(["a", "b"]);
  });

  it("sem empate não há ambiguidade a relatar", () => {
    expect(ambiguousMatches(catalogo, "fone xyz pro")).toEqual([]);
  });

  it("catálogo vazio não quebra", () => {
    expect(findInCatalog([], "qualquer coisa")).toBeNull();
  });
});

describe("validateLink", () => {
  it("sem nome não dá para encontrar depois", () => {
    expect(validateLink({ productUrl: "https://x.com/p" })).toMatch(/nome/i);
  });

  it("sem URL do produto não há o que cadastrar", () => {
    expect(validateLink({ name: "Fone" })).toMatch(/URL do produto/i);
  });

  it("URL inválida é recusada na hora de salvar, não na hora de publicar", () => {
    expect(validateLink({ name: "Fone", productUrl: "não é url" })).toMatch(/endereço válido/i);
    expect(validateLink({ name: "Fone", productUrl: "javascript:alert(1)" })).toBeTruthy();
  });

  it("link de afiliado quebrado também é recusado", () => {
    expect(validateLink({ name: "F", productUrl: "https://x.com/p", affiliateUrl: "quebrado" })).toMatch(/endereço válido/i);
  });

  it("cadastro completo passa", () => {
    expect(validateLink({ name: "Fone", productUrl: "https://www.amazon.com.br/dp/B0ABCDEFGH" })).toBeNull();
  });

  it("Mercado Livre sem link de afiliado é aceito no cadastro", () => {
    // O cadastro serve para ACHAR o produto; a falta do link vira aviso na
    // hora de publicar, não impedimento de salvar.
    expect(
      validateLink({ name: "Panela", productUrl: "https://www.mercadolivre.com.br/p/MLB123456789", marketplace: "mercadolivre" }),
    ).toBeNull();
  });
});
