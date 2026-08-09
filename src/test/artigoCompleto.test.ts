// O artigo montado do jeito que ele chega no WordPress.
//
// Os testes por módulo garantem cada peça; este garante a peça montada — que é
// onde o usuário viu o buraco: publicou e faltou capa, faltou FAQ estruturado,
// faltaram links.

import { describe, it, expect } from "vitest";
import { assembleArticleHtml, parseGeneratedContent } from "../../cf-shared/contentStudio";
import { buildArticleJsonLd, hasFaqSchema, hasJsonLd } from "../../cf-shared/schema";
import { applyLinkPolicy, buildRelatedBlock, injectContextualLinks } from "../../cf-shared/internalLinks";

const RESPOSTA_DA_IA = `TITULO: Saída de Demis Hassabis da DeepMind
META_TITLE: Saída de Hassabis da DeepMind: o que muda
META_DESCRIPTION: O que a saída do CEO da DeepMind significa para a corrida por talentos em IA.
PALAVRA_CHAVE: saída de demis hassabis
SLUG: saida-demis-hassabis-deepmind
TAGS: deepmind, inteligência artificial, google
RESPOSTA_RAPIDA: A DeepMind confirmou a mudança de comando em 2026. O laboratório segue dentro do Google, e a disputa por pesquisadores sênior continua sendo o principal gargalo do setor.
PONTOS_CHAVE:
- A DeepMind foi fundada em 2010 e comprada pelo Google em 2014.
- A troca de comando não altera a estrutura societária do laboratório.
- A retenção de pesquisadores sênior segue como o gargalo do setor.
IMAGEM_PROMPT: wide editorial photo of a modern AI research laboratory at dusk
IMAGEM_ALT: Corredor de um laboratório de pesquisa em inteligência artificial
CORPO_HTML:
<p>A DeepMind anunciou a mudança. Segundo o comunicado da empresa, a transição é gradual.</p>
<h2>O que é a DeepMind hoje?</h2>
<p>A DeepMind é o laboratório de IA do Google. Leia mais em <a href="https://fonte-inventada.com/x">um blog qualquer</a> e na <a href="https://reuters.com/artigo">Reuters</a>.</p>
FAQ:
P: A DeepMind continua no Google?
R: Sim. A estrutura societária não muda com a troca de comando.
P: Quando a DeepMind foi comprada?
R: Em 2014, pelo Google.`;

const content = parseGeneratedContent(RESPOSTA_DA_IA);

const RELACIONADOS = [
  { title: "DeepMind e a corrida por talentos", url: "https://geometodo.ia.br/deepmind-talentos/" },
  { title: "O que o Google fez com a DeepMind", url: "https://geometodo.ia.br/google-deepmind/" },
];

function montarComoNaPublicacao() {
  const comLinks = injectContextualLinks(
    content.bodyHtml,
    RELACIONADOS.map((r) => ({ anchor: r.title, url: r.url })),
  );
  const html = assembleArticleHtml(
    { ...content, bodyHtml: comLinks },
    {
      relatedHtml: buildRelatedBlock(RELACIONADOS),
      jsonLd: buildArticleJsonLd({
        url: "https://geometodo.ia.br/saida-demis-hassabis-deepmind/",
        headline: content.title,
        description: content.metaDescription,
        imageUrl: "https://cdn/capa.jpg",
        datePublished: "2026-08-09T12:00:00.000Z",
        siteName: "Geo Método",
        siteUrl: "https://geometodo.ia.br",
        keywords: content.tags,
        faq: content.faq,
      }),
    },
  );
  return applyLinkPolicy(html, ["reuters.com"], "geometodo.ia.br");
}

describe("o que a IA devolveu foi lido inteiro", () => {
  it("os campos que o plugin de SEO precisa não são mais descartados", () => {
    expect(content.metaTitle).toBe("Saída de Hassabis da DeepMind: o que muda");
    expect(content.focusKeyword).toBe("saída de demis hassabis");
  });

  it("os pontos-chave viram lista, não texto solto", () => {
    expect(content.keyTakeaways).toHaveLength(3);
    expect(content.keyTakeaways[0]).toContain("2010");
  });

  it("a capa tem prompt e texto alternativo", () => {
    expect(content.imagePrompt).toContain("laboratory");
    expect(content.imageAlt).toContain("laboratório");
  });

  it("o corpo não foi cortado no primeiro parágrafo", () => {
    expect(content.bodyHtml).toContain("<h2>");
    expect(content.faq).toHaveLength(2);
  });
});

describe("o artigo montado", () => {
  const { html, removed } = montarComoNaPublicacao();

  it("tem dados estruturados de verdade, com Article e FAQPage", () => {
    expect(hasJsonLd(html)).toBe(true);
    expect(hasFaqSchema(html)).toBe(true);
    expect(html).toContain('"Article"');
  });

  it("a FAQ visível usa as classes que o Rank Math reconhece", () => {
    expect(html).toContain("rank-math-question");
    expect(html).toContain("rank-math-answer");
  });

  it("tem o bloco de pontos-chave antes do corpo", () => {
    expect(html).toContain("pmia-pontos-chave");
    expect(html.indexOf("pmia-pontos-chave")).toBeLessThan(html.indexOf("<h2>O que é a DeepMind hoje?</h2>"));
  });

  it("tem resposta rápida antes de tudo — é o que a busca lê", () => {
    expect(html.indexOf("pmia-resposta-rapida")).toBeLessThan(html.indexOf("pmia-pontos-chave"));
  });

  it("tem artigos relacionados e link interno dentro do texto", () => {
    expect(html).toContain("pmia-relacionados");
    expect(html).toContain('href="https://geometodo.ia.br/deepmind-talentos/"');
  });

  it("manteve a fonte real e removeu a inventada", () => {
    expect(html).toContain('href="https://reuters.com/artigo"');
    expect(html).not.toContain("fonte-inventada.com");
    expect(removed).toEqual(["fonte-inventada.com"]);
    // O texto do link some junto? Não: só o link.
    expect(html).toContain("um blog qualquer");
  });

  it("o link externo permitido abre em nova aba, o interno não", () => {
    const externo = /<a[^>]*reuters\.com[^>]*>/.exec(html)?.[0] || "";
    expect(externo).toContain('rel="noopener"');
    const interno = /<a[^>]*deepmind-talentos[^>]*>/.exec(html)?.[0] || "";
    expect(interno).not.toContain("target=");
  });

  it("nada de nota de avaliação inventada", () => {
    expect(html).not.toContain("aggregateRating");
  });
});
