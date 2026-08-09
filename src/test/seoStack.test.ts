import { describe, it, expect } from "vitest";
import {
  RANK_MATH_KEYS,
  YOAST_KEYS,
  buildSeoMeta,
  rankMathMetaMissing,
} from "../../cf-shared/seoMeta";
import { buildArticleJsonLd, hasFaqSchema, hasJsonLd, jsonLdScript } from "../../cf-shared/schema";
import {
  applyLinkPolicy,
  buildRelatedBlock,
  hostOf,
  hostsFromSources,
  injectContextualLinks,
  scoreRelated,
} from "../../cf-shared/internalLinks";

describe("buildSeoMeta", () => {
  it("preenche os dois plugins de uma vez — o site tem um ou outro", () => {
    const meta = buildSeoMeta({ metaTitle: "T", metaDescription: "D", focusKeyword: "K" });
    expect(meta[RANK_MATH_KEYS.title]).toBe("T");
    expect(meta[YOAST_KEYS.title]).toBe("T");
    expect(meta[RANK_MATH_KEYS.focusKeyword]).toBe("K");
  });

  it("campo em branco não vira meta vazia no site", () => {
    expect(buildSeoMeta({ metaTitle: "   ", metaDescription: "D" })[RANK_MATH_KEYS.title]).toBeUndefined();
  });

  it("sem nada, nada é enviado", () => {
    expect(buildSeoMeta({})).toEqual({});
  });
});

describe("rankMathMetaMissing", () => {
  const enviado = buildSeoMeta({ metaTitle: "T", metaDescription: "D" });

  it("acusa o que o WordPress descartou — a falha silenciosa desta integração", () => {
    // Meta não registrada com show_in_rest é ignorada e o WordPress responde
    // 201 como se tivesse gravado.
    const faltando = rankMathMetaMissing(enviado, {});
    expect(faltando).toContain(RANK_MATH_KEYS.title);
    expect(faltando).toContain(RANK_MATH_KEYS.description);
  });

  it("nada a reclamar quando grudou", () => {
    const devolvido = { [RANK_MATH_KEYS.title]: "T", [RANK_MATH_KEYS.description]: "D" };
    expect(rankMathMetaMissing(enviado, devolvido)).toEqual([]);
  });

  it("string vazia conta como perdida", () => {
    expect(rankMathMetaMissing(enviado, { [RANK_MATH_KEYS.title]: "", [RANK_MATH_KEYS.description]: "D" })).toEqual([
      RANK_MATH_KEYS.title,
    ]);
  });

  it("não cobra as chaves do Yoast num site com Rank Math", () => {
    // Cobrar as duas famílias geraria aviso falso em toda publicação.
    const devolvido = { [RANK_MATH_KEYS.title]: "T", [RANK_MATH_KEYS.description]: "D" };
    expect(rankMathMetaMissing(enviado, devolvido).some((k) => k.startsWith("_yoast"))).toBe(false);
  });

  it("meta ausente na resposta não estoura", () => {
    expect(rankMathMetaMissing(enviado, undefined).length).toBe(2);
  });
});

describe("buildArticleJsonLd", () => {
  const base = {
    url: "https://site.com/artigo",
    headline: "Título do artigo",
    description: "Resumo",
    imageUrl: "https://site.com/capa.jpg",
    datePublished: "2026-08-09T12:00:00.000Z",
    siteName: "Meu Site",
    siteUrl: "https://site.com",
    faq: [{ question: "Pergunta?", answer: "Resposta." }],
  };

  const parse = (script: string) => JSON.parse(script.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, "").replace(/\\u003c/g, "<"));

  it("traz Article, não só o FAQ solto", () => {
    const tipos = parse(buildArticleJsonLd(base))["@graph"].map((n: { "@type": string }) => n["@type"]);
    expect(tipos).toContain("Article");
    expect(tipos).toContain("FAQPage");
    expect(tipos).toContain("WebPage");
    expect(tipos).toContain("Organization");
  });

  it("data de modificação existe mesmo quando só a de publicação foi passada", () => {
    // Sem dateModified o artigo nasce sem sinal de manutenção.
    const artigo = parse(buildArticleJsonLd(base))["@graph"].find((n: { "@type": string }) => n["@type"] === "Article");
    expect(artigo.dateModified).toBe(base.datePublished);
  });

  it("os nós se referenciam por @id em vez de flutuarem soltos", () => {
    const g = parse(buildArticleJsonLd(base))["@graph"];
    const artigo = g.find((n: { "@type": string }) => n["@type"] === "Article");
    expect(artigo.mainEntityOfPage["@id"]).toBe("https://site.com/artigo#webpage");
    expect(artigo.publisher["@id"]).toBe("https://site.com#organization");
  });

  it("aponta o trecho falável para a resposta rápida", () => {
    const page = parse(buildArticleJsonLd(base))["@graph"].find((n: { "@type": string }) => n["@type"] === "WebPage");
    expect(page.speakable.cssSelector).toContain(".pmia-resposta-rapida");
  });

  it("nunca inventa nota de avaliação", () => {
    // aggregateRating sem avaliação real é o caminho rápido para uma ação
    // manual do Google.
    const bruto = buildArticleJsonLd(base);
    expect(bruto).not.toContain("aggregateRating");
    expect(bruto).not.toContain("reviewRating");
  });

  it("sem FAQ, não declara FAQPage vazio", () => {
    expect(hasFaqSchema(buildArticleJsonLd({ ...base, faq: [] }))).toBe(false);
  });

  it("headline vazia não vira bloco vazio", () => {
    expect(buildArticleJsonLd({ ...base, headline: "   " })).toBe("");
  });

  it("campo sem valor some do JSON em vez de virar null", () => {
    const g = parse(buildArticleJsonLd({ headline: "Só o título" }))["@graph"];
    const artigo = g.find((n: { "@type": string }) => n["@type"] === "Article");
    expect("image" in artigo).toBe(false);
    expect("publisher" in artigo).toBe(false);
  });
});

describe("jsonLdScript", () => {
  it("escapa o '<' — senão uma pergunta com </script> viraria HTML executável", () => {
    const s = jsonLdScript({ q: "</script><img onerror=alert(1)>" });
    expect(s).not.toContain("</script><img");
    expect(s).toContain("\\u003c");
    // A tag de fechamento legítima continua lá, uma só.
    expect(s.match(/<\/script>/g)).toHaveLength(1);
  });
});

describe("hasJsonLd", () => {
  it("detecta o bloco no HTML publicado", () => {
    expect(hasJsonLd('<p>x</p><script type="application/ld+json">{}</script>')).toBe(true);
    expect(hasJsonLd("<p>sem nada</p>")).toBe(false);
  });
});

describe("scoreRelated", () => {
  const candidatos = [
    { title: "DeepMind lança novo modelo de linguagem", url: "https://site.com/a" },
    { title: "Receita de bolo de cenoura", url: "https://site.com/b" },
    { title: "O que a DeepMind faz hoje", url: "https://site.com/c" },
  ];

  it("acha o que tem a ver e descarta o resto", () => {
    const r = scoreRelated(candidatos, { title: "Saída do CEO da DeepMind", keyword: "deepmind" });
    expect(r.map((x) => x.url)).not.toContain("https://site.com/b");
    expect(r.length).toBe(2);
  });

  it("palavra do título pesa mais que tag em comum", () => {
    // Dois posts marcados "tecnologia" não são relacionados; dois que falam de
    // "deepmind" são.
    const r = scoreRelated(
      [
        { title: "DeepMind e a corrida por talentos", url: "https://site.com/x" },
        { title: "Assunto qualquer", url: "https://site.com/y", terms: ["tecnologia"] },
      ],
      { title: "DeepMind perde executivos", tags: ["tecnologia"] },
    );
    expect(r[0].url).toBe("https://site.com/x");
  });

  it("nada em comum devolve lista vazia em vez de link aleatório", () => {
    expect(scoreRelated(candidatos, { title: "Como plantar tomate" })).toEqual([]);
  });
});

describe("buildRelatedBlock", () => {
  it("monta a lista com links internos", () => {
    const html = buildRelatedBlock([{ title: "Outro artigo", url: "https://site.com/outro" }]);
    expect(html).toContain('href="https://site.com/outro"');
    expect(html).toContain("Leia também");
  });

  it("sem relacionados, não deixa uma seção vazia no artigo", () => {
    expect(buildRelatedBlock([])).toBe("");
  });

  it("escapa o título — post com aspas não quebra o atributo", () => {
    expect(buildRelatedBlock([{ title: 'O "melhor" de 2026', url: "https://s/x" }])).toContain("&quot;melhor&quot;");
  });
});

describe("injectContextualLinks", () => {
  const links = [{ anchor: "DeepMind", url: "https://site.com/deepmind" }];

  it("liga a primeira ocorrência, e só ela", () => {
    const html = "<p>A DeepMind cresceu. A DeepMind contratou.</p>";
    const out = injectContextualLinks(html, links);
    expect(out.match(/<a /g)).toHaveLength(1);
  });

  it("não põe link dentro de cabeçalho", () => {
    // Link em <h2> some no estilo da maioria dos temas.
    const out = injectContextualLinks("<h2>DeepMind hoje</h2><p>DeepMind cresceu.</p>", links);
    expect(out).toContain("<h2>DeepMind hoje</h2>");
    expect(out).toContain('<p><a href="https://site.com/deepmind">DeepMind</a>');
  });

  it("nunca aninha um link dentro de outro", () => {
    const out = injectContextualLinks('<p><a href="/x">DeepMind</a> subiu.</p>', links);
    expect(out).toBe('<p><a href="/x">DeepMind</a> subiu.</p>');
  });

  it("não mexe dentro de atributo de tag", () => {
    const out = injectContextualLinks('<img alt="DeepMind" src="/a.jpg"><p>outro texto</p>', links);
    expect(out).toContain('alt="DeepMind"');
    expect(out).not.toContain("<a ");
  });

  it("preserva a caixa original do texto", () => {
    const out = injectContextualLinks("<p>a deepmind cresceu</p>", links);
    expect(out).toContain(">deepmind</a>");
  });
});

describe("applyLinkPolicy", () => {
  const html =
    '<p>Segundo a <a href="https://reuters.com/x">Reuters</a> e o <a href="https://fonte-inventada.com/y">Blog Falso</a>.</p>';

  it("mantém o domínio que veio do material e mata o inventado", () => {
    const r = applyLinkPolicy(html, ["reuters.com"]);
    expect(r.html).toContain('href="https://reuters.com/x"');
    expect(r.html).not.toContain("fonte-inventada.com");
    // O texto continua lá — some o link, não a informação.
    expect(r.html).toContain("Blog Falso");
    expect(r.removed).toEqual(["fonte-inventada.com"]);
  });

  it("link permitido ganha rel e nova aba", () => {
    const r = applyLinkPolicy(html, ["reuters.com"]);
    expect(r.html).toContain('rel="noopener"');
    expect(r.kept).toBe(1);
  });

  it("não sobrescreve o rel de um link de afiliado", () => {
    // "sponsored nofollow" é exigência do programa de Associados.
    const afiliado = '<a href="https://amazon.com.br/p?tag=x" rel="sponsored nofollow noopener">Ver</a>';
    const r = applyLinkPolicy(afiliado, ["amazon.com.br"]);
    expect(r.html).toContain('rel="sponsored nofollow noopener"');
    expect(r.html.match(/rel=/g)).toHaveLength(1);
  });

  it("link interno do próprio site passa intocado", () => {
    const interno = '<a href="https://site.com/outro">Outro</a>';
    const r = applyLinkPolicy(interno, [], "site.com");
    expect(r.html).toBe(interno);
    expect(r.removed).toEqual([]);
  });

  it("www não é um domínio diferente", () => {
    const r = applyLinkPolicy('<a href="https://www.reuters.com/x">R</a>', ["reuters.com"]);
    expect(r.removed).toEqual([]);
  });

  it("âncora interna e mailto não são tocados", () => {
    const html2 = '<a href="#secao">ir</a><a href="mailto:a@b.c">mail</a>';
    expect(applyLinkPolicy(html2, []).html).toBe(html2);
  });
});

describe("hostsFromSources", () => {
  it("junta os domínios do material fornecido", () => {
    const hosts = hostsFromSources("veja em https://www.reuters.com/artigo e https://theverge.com/x", undefined);
    expect(hosts).toContain("reuters.com");
    expect(hosts).toContain("theverge.com");
  });

  it("sem material, lista vazia — e aí nenhum link externo sobrevive", () => {
    expect(hostsFromSources(undefined)).toEqual([]);
  });
});

describe("hostOf", () => {
  it("tira o www e ignora relativo", () => {
    expect(hostOf("https://www.site.com/a")).toBe("site.com");
    expect(hostOf("/interno")).toBeNull();
  });
});
