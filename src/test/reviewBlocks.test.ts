import { describe, it, expect } from "vitest";
import {
  SCORE_MAX,
  buildAudienceBlock,
  buildComparisonTable,
  buildCtaButton,
  buildExpertTip,
  buildProductCard,
  buildProsConsTable,
  buildReviewJsonLd,
  buildScoreBlock,
  buildVerdictBlock,
  normalizeScore,
  overallScore,
  scoreLabel,
} from "../../cf-shared/reviewBlocks";

describe("normalizeScore", () => {
  it("aceita número e texto, inclusive com vírgula decimal", () => {
    // O modelo escreve em português e alterna "8.5" e "8,5" na mesma resposta.
    expect(normalizeScore(8.5)).toBe(8.5);
    expect(normalizeScore("8,5")).toBe(8.5);
    expect(normalizeScore("8.5")).toBe(8.5);
  });

  it("prende na faixa 0–10 em vez de aceitar nota impossível", () => {
    expect(normalizeScore(42)).toBe(SCORE_MAX);
    expect(normalizeScore(-3)).toBe(0);
  });

  it("texto que não é número devolve null, não NaN", () => {
    expect(normalizeScore("ótimo")).toBeNull();
    expect(normalizeScore(undefined)).toBeNull();
  });
});

describe("overallScore", () => {
  it("é a média dos critérios, calculada aqui e não pelo modelo", () => {
    // Modelo erra aritmética, e uma média que não bate com os critérios logo
    // acima dela é o detalhe que faz o leitor desconfiar do resto do texto.
    expect(overallScore([{ label: "a", score: 8 }, { label: "b", score: 7 }])).toBe(7.5);
  });

  it("arredonda a uma casa", () => {
    expect(overallScore([{ label: "a", score: 8 }, { label: "b", score: 7 }, { label: "c", score: 9 }])).toBe(8);
    expect(overallScore([{ label: "a", score: 7 }, { label: "b", score: 8 }, { label: "c", score: 8.5 }])).toBe(7.8);
  });

  it("sem critério nenhum não inventa nota", () => {
    expect(overallScore([])).toBeNull();
  });
});

describe("scoreLabel", () => {
  it("traduz a nota em veredito curto", () => {
    expect(scoreLabel(9.2)).toBe("Excelente");
    expect(scoreLabel(8.0)).toBe("Muito bom");
    expect(scoreLabel(7.0)).toBe("Bom");
    expect(scoreLabel(5.5)).toBe("Regular");
    expect(scoreLabel(3.0)).toBe("Fraco");
  });
});

describe("buildScoreBlock", () => {
  const entries = [
    { label: "Qualidade", score: 8 },
    { label: "Custo-benefício", score: 6 },
  ];

  it("mostra a nota geral e cada critério com a barra proporcional", () => {
    const html = buildScoreBlock(entries, 7);
    expect(html).toContain("7.0");
    expect(html).toContain("Qualidade");
    expect(html).toContain("Custo-benefício");
    expect(html).toContain("width:80%"); // 8/10
    expect(html).toContain("width:60%"); // 6/10
  });

  it("usa estilo embutido — o HTML é publicado onde não existe CSS do app", () => {
    expect(buildScoreBlock(entries, 7)).toContain("style=");
  });

  it("sem critérios ou sem nota, não sai bloco vazio na página", () => {
    expect(buildScoreBlock([], 7)).toBe("");
    expect(buildScoreBlock(entries, null)).toBe("");
  });

  it("escapa o rótulo vindo do modelo", () => {
    const html = buildScoreBlock([{ label: '<img onerror="x">', score: 8 }], 8);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});

describe("buildProsConsTable", () => {
  it("põe prós e contras lado a lado", () => {
    const html = buildProsConsTable(["Bateria dura 30 h"], ["Não tem cancelamento de ruído"]);
    expect(html).toContain("Prós");
    expect(html).toContain("Contras");
    expect(html).toContain("Bateria dura 30 h");
    expect(html).toContain("Não tem cancelamento de ruído");
  });

  it("uma coluna vazia vira travessão, não some a tabela", () => {
    // A ausência de contras é informação; a tabela sem a coluna esconderia isso.
    const html = buildProsConsTable(["Leve"], []);
    expect(html).toContain("Leve");
    expect(html).toContain("—");
  });

  it("sem nada dos dois lados não gera tabela", () => {
    expect(buildProsConsTable([], [])).toBe("");
  });

  it("escapa o conteúdo", () => {
    expect(buildProsConsTable(["<script>alert(1)</script>"], [])).not.toContain("<script>alert");
  });
});

describe("buildAudienceBlock", () => {
  it("mostra os dois lados quando existem", () => {
    const html = buildAudienceBlock(["Quem viaja muito"], ["Quem precisa de microfone profissional"]);
    expect(html).toContain("Quem viaja muito");
    expect(html).toContain("Quem precisa de microfone profissional");
  });

  it("só um lado ainda gera bloco", () => {
    expect(buildAudienceBlock(["Quem viaja"], [])).toContain("Quem viaja");
  });

  it("sem nenhum dos dois, não gera bloco", () => {
    expect(buildAudienceBlock([], [])).toBe("");
  });
});

describe("buildExpertTip / buildVerdictBlock", () => {
  it("a dica sai numa caixa destacada", () => {
    expect(buildExpertTip("Compre a capa junto.")).toContain("Compre a capa junto.");
  });

  it("dica vazia não vira caixa vazia", () => {
    expect(buildExpertTip("   ")).toBe("");
  });

  it("o veredito leva a nota final junto", () => {
    const html = buildVerdictBlock("Vale pelo preço.", 7.5);
    expect(html).toContain("Vale pelo preço.");
    expect(html).toContain("7.5");
    expect(html).toContain("Bom");
  });

  it("veredito sem nota ainda sai — só sem a linha da nota", () => {
    const html = buildVerdictBlock("Vale pelo preço.", null);
    expect(html).toContain("Vale pelo preço.");
    expect(html).not.toContain("Nota final");
  });
});

describe("buildReviewJsonLd", () => {
  it("declara reviewRating com a nota do próprio artigo", () => {
    const ld = buildReviewJsonLd({ productName: "Fone XYZ", score: 8.2, publisher: "Meu Site" });
    const json = JSON.parse(ld.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, "").replace(/\\u003c/g, "<"));
    expect(json["@type"]).toBe("Review");
    expect(json.itemReviewed.name).toBe("Fone XYZ");
    expect(json.reviewRating.ratingValue).toBe(8.2);
    expect(json.reviewRating.bestRating).toBe(SCORE_MAX);
    expect(json.author.name).toBe("Meu Site");
  });

  it("NUNCA emite aggregateRating — o artigo não coletou avaliação de terceiros", () => {
    // aggregateRating falso é o caminho mais rápido para uma ação manual do
    // Google por dados estruturados enganosos.
    const ld = buildReviewJsonLd({ productName: "Fone XYZ", score: 8.2 });
    expect(ld).not.toContain("aggregateRating");
  });

  it("sem nome de produto ou sem nota, não emite schema nenhum", () => {
    expect(buildReviewJsonLd({ productName: "  ", score: 8 })).toBe("");
    expect(buildReviewJsonLd({ productName: "Fone", score: Number.NaN })).toBe("");
  });

  it("escapa '<' para um nome com </script> não fechar a tag mais cedo", () => {
    const ld = buildReviewJsonLd({ productName: "Fone </script><img>", score: 8 });
    expect(ld).not.toContain("</script><img>");
    expect(ld).toContain("\\u003c");
  });
});

describe("buildCtaButton", () => {
  it("sai com rel=sponsored nofollow noopener", () => {
    // Link pago sem esse rel é o erro que faz o Google rebaixar o site inteiro.
    expect(buildCtaButton("https://amzn/x?tag=a-20", "Ver na Amazon")).toContain(
      'rel="sponsored nofollow noopener"',
    );
  });

  it("URL vazia não vira botão morto", () => {
    expect(buildCtaButton("  ", "Ver")).toBe("");
  });

  it("escapa o texto e a URL", () => {
    const html = buildCtaButton('https://x/?a="b', "<script>alert(1)</script>");
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain('?a="b"');
  });
});

describe("buildProductCard", () => {
  it("mostra foto, nome, nota e botão", () => {
    const html = buildProductCard({
      title: "Fone XYZ",
      imageUrl: "https://img/fone.jpg",
      ctaUrl: "https://amzn/x?tag=a-20",
      ctaLabel: "Ver preço",
      score: 8.2,
    });
    expect(html).toContain("https://img/fone.jpg");
    expect(html).toContain("Fone XYZ");
    expect(html).toContain("8.2");
    expect(html).toContain("Ver preço");
  });

  it("a foto também leva ao link — quem clica na imagem espera ir para a loja", () => {
    const html = buildProductCard({ title: "Fone", imageUrl: "https://img/f.jpg", ctaUrl: "https://amzn/x" });
    expect(html).toMatch(/<a href="https:\/\/amzn\/x"[^>]*><img/);
  });

  it("sem foto ainda sai o card — a CTA do topo não pode sumir por falta de imagem", () => {
    const html = buildProductCard({ title: "Fone", ctaUrl: "https://amzn/x", ctaLabel: "Ver" });
    expect(html).toContain("Fone");
    expect(html).toContain("Ver");
    expect(html).not.toContain("<img");
  });

  it("sem nome não há card", () => {
    expect(buildProductCard({ title: "  ", imageUrl: "https://img/f.jpg" })).toBe("");
  });
});

describe("buildComparisonTable", () => {
  const produtos = [
    { name: "Fone A", score: 8.5, bestFor: "Melhor autonomia", highlights: ["30 h"], ctaUrl: "https://amzn/a?tag=t", imageUrl: "https://img/a.jpg" },
    { name: "Fone B", score: 7, bestFor: "Melhor preço", highlights: ["Mais leve"], ctaUrl: "https://amzn/b?tag=t" },
  ];

  it("dá uma CTA para CADA produto — não um botão só para todos", () => {
    // Um comparativo com um botão só desperdiça a comparação e costuma mandar
    // o leitor para o produto errado.
    const html = buildComparisonTable(produtos);
    expect(html).toContain("https://amzn/a?tag=t");
    expect(html).toContain("https://amzn/b?tag=t");
  });

  it("todo link da tabela sai com rel=sponsored nofollow", () => {
    expect(buildComparisonTable(produtos).match(/rel="sponsored nofollow noopener"/g)).toHaveLength(2);
  });

  it("mostra nota, 'melhor para' e destaques de cada um", () => {
    const html = buildComparisonTable(produtos);
    expect(html).toContain("8.5");
    expect(html).toContain("Melhor autonomia");
    expect(html).toContain("30 h");
  });

  it("produto sem link entra na tabela mesmo assim, só sem botão", () => {
    // Sumir com a linha esconderia do leitor que o produto foi comparado.
    const html = buildComparisonTable([produtos[0], { name: "Fone C", score: 6 }]);
    expect(html).toContain("Fone C");
  });

  it("menos de dois produtos não é comparativo", () => {
    expect(buildComparisonTable([produtos[0]])).toBe("");
  });

  it("escapa nome e destaques", () => {
    const html = buildComparisonTable([
      { name: "<script>alert(1)</script>", score: 8 },
      { name: "Fone B", score: 7 },
    ]);
    expect(html).not.toContain("<script>alert(1)</script>");
  });
});
