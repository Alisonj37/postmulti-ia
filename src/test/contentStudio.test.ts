import { describe, it, expect } from "vitest";
import {
  META_DESCRIPTION_MAX,
  META_TITLE_MAX,
  assembleArticleHtml,
  buildContentPrompt,
  buildFaqJsonLd,
  findFirsthandClaims,
  parseGeneratedContent,
  slugify,
  type GeneratedContent,
} from "../../cf-shared/contentStudio";

describe("buildContentPrompt", () => {
  it("modo review pede as seções de review e proíbe teste pessoal por padrão", () => {
    const p = buildContentPrompt({ mode: "review", topic: "Fone XYZ" });
    expect(p).toContain("Fone XYZ");
    expect(p).toContain("Pontos fracos");
    expect(p).toContain("ANÁLISE BASEADA EM PESQUISA");
  });

  it("modo review com produto testado libera relato de uso", () => {
    const p = buildContentPrompt({ mode: "review", topic: "Fone XYZ", experience: "hands_on" });
    expect(p).not.toContain("ANÁLISE BASEADA EM PESQUISA");
    expect(p).toContain("testado pessoalmente");
  });

  it("modo artigo não carrega seções de produto", () => {
    const p = buildContentPrompt({ mode: "article", topic: "Como economizar energia em casa" });
    expect(p).not.toContain("Pontos fracos");
    expect(p).toContain("dúvida real");
  });

  it("sempre carrega as três otimizações e a proibição de inventar dado", () => {
    const p = buildContentPrompt({ mode: "article", topic: "x" });
    expect(p).toContain("SEO");
    expect(p).toContain("AEO");
    expect(p).toContain("GEO");
    expect(p).toContain("NUNCA invente");
  });

  it("passa só as especificações fornecidas, marcando quando não há nenhuma", () => {
    const comSpecs = buildContentPrompt({
      mode: "review",
      topic: "Fone",
      product: { name: "Fone XYZ", specs: { Bateria: "30 h", Peso: "250 g" } },
    });
    expect(comSpecs).toContain("- Bateria: 30 h");

    const semSpecs = buildContentPrompt({ mode: "review", topic: "Fone", product: { name: "Fone XYZ" } });
    expect(semSpecs).toContain("nenhuma especificação verificada");
  });

  it("corta material de pesquisa gigante para o prompt não estourar", () => {
    const p = buildContentPrompt({ mode: "article", topic: "x", sourceMaterial: "a".repeat(20000) });
    expect(p.length).toBeLessThan(15000);
  });
});

describe("findFirsthandClaims", () => {
  it("pega as formas que o modelo realmente escreve", () => {
    expect(findFirsthandClaims("Eu testei o fone por duas semanas.")).toContain("testei/testamos");
    expect(findFirsthandClaims("Nos meus testes, a bateria durou menos.")).toContain("nos meus testes");
    expect(findFirsthandClaims("Comprovei que o som é limpo.")).toContain("comprovei");
    expect(findFirsthandClaims("Na minha experiência, incomoda.")).toContain("na minha experiência");
    expect(findFirsthandClaims("Depois de 10 dias de uso, soltou.")).toContain("depois de X dias de uso");
  });

  it("enxerga a frase mesmo dentro de HTML", () => {
    // O texto chega como artigo montado; sem tirar as tags, "<p>Eu testei"
    // passaria batido.
    expect(findFirsthandClaims("<p>Eu <strong>testei</strong> bastante.</p>").length).toBeGreaterThan(0);
  });

  it("não acusa análise escrita corretamente por pesquisa", () => {
    const ok = "Segundo as especificações, a bateria dura 30 h. Usuários relatam bom conforto.";
    expect(findFirsthandClaims(ok)).toEqual([]);
  });

  it("não acusa nada quando o produto foi mesmo testado", () => {
    expect(findFirsthandClaims("Eu testei por duas semanas.", "hands_on")).toEqual([]);
  });
});

const RESPOSTA = [
  "TITULO: Fone XYZ vale a pena em 2026?",
  "META_TITLE: Fone XYZ vale a pena? Análise completa",
  "META_DESCRIPTION: Ficha técnica, pontos fortes e limitações do Fone XYZ.",
  "SLUG: fone-xyz-vale-a-pena",
  "TAGS: fone, bluetooth, review, audio",
  "RESPOSTA_RAPIDA: O Fone XYZ entrega 30 horas de bateria e cancelamento de ruído.",
  "CORPO_HTML:",
  "<p>Introdução do artigo.</p>",
  "<h2>Visão geral</h2>",
  "<p>Detalhes.</p>",
  "FAQ:",
  "P: O fone tem cancelamento de ruído?",
  "R: Sim, segundo a ficha técnica.",
  "P: Quanto dura a bateria?",
  "R: A especificação indica 30 horas.",
].join("\n");

describe("parseGeneratedContent", () => {
  it("separa metadados, corpo HTML e FAQ", () => {
    const c = parseGeneratedContent(RESPOSTA);
    expect(c.title).toBe("Fone XYZ vale a pena em 2026?");
    expect(c.slug).toBe("fone-xyz-vale-a-pena");
    expect(c.tags).toEqual(["fone", "bluetooth", "review", "audio"]);
    expect(c.quickAnswer).toContain("30 horas");
    expect(c.bodyHtml).toContain("<h2>Visão geral</h2>");
    // O corpo para antes do FAQ — senão as perguntas apareceriam duas vezes.
    expect(c.bodyHtml).not.toContain("P:");
    expect(c.faq).toHaveLength(2);
    expect(c.faq[1].answer).toBe("A especificação indica 30 horas.");
  });

  it("respeita os limites de meta title e description", () => {
    const c = parseGeneratedContent(
      `TITULO: t\nMETA_TITLE: ${"a".repeat(120)}\nMETA_DESCRIPTION: ${"b".repeat(300)}\nCORPO_HTML:\n<p>x</p>`,
    );
    expect(c.metaTitle).toHaveLength(META_TITLE_MAX);
    expect(c.metaDescription).toHaveLength(META_DESCRIPTION_MAX);
  });

  it("sem SLUG, deriva do título", () => {
    const c = parseGeneratedContent("TITULO: Como economizar energia à noite\nCORPO_HTML:\n<p>x</p>");
    expect(c.slug).toBe("como-economizar-energia-a-noite");
  });

  it("erra claro quando o modelo saiu do formato", () => {
    expect(() => parseGeneratedContent("Claro! Aqui está o artigo que você pediu.")).toThrow(/título/i);
  });

  it("resposta vazia não vira artigo vazio", () => {
    expect(() => parseGeneratedContent("   ")).toThrow(/não devolveu nada/i);
  });
});

describe("slugify", () => {
  it("tira acento, pontuação e limita o tamanho", () => {
    expect(slugify("Promoção: fone à prova d'água!")).toBe("promocao-fone-a-prova-d-agua");
    expect(slugify("a".repeat(200)).length).toBeLessThanOrEqual(70);
  });
});

const CONTENT: GeneratedContent = {
  title: "Fone XYZ",
  metaTitle: "Fone XYZ",
  metaDescription: "d",
  slug: "fone-xyz",
  quickAnswer: "Resposta direta em uma frase.",
  bodyHtml: "<p>Corpo</p>",
  faq: [{ question: "Pergunta?", answer: "Resposta." }],
  tags: [],
  focusKeyword: "",
  keyTakeaways: [],
  imagePrompt: "",
  imageAlt: "",
};

describe("assembleArticleHtml", () => {
  it("monta resposta rápida, corpo, CTA e FAQ na ordem certa", () => {
    const html = assembleArticleHtml(CONTENT, { ctaUrl: "https://amzn/x?tag=a-20", ctaLabel: "Ver na Amazon" });
    expect(html.indexOf("Resposta rápida")).toBeLessThan(html.indexOf("Corpo"));
    expect(html.indexOf("Corpo")).toBeLessThan(html.indexOf("Ver na Amazon"));
    expect(html.indexOf("Ver na Amazon")).toBeLessThan(html.indexOf("Perguntas frequentes"));
  });

  it("o link pago sai com rel=sponsored nofollow", () => {
    // Link de afiliado sem esse rel é o erro que faz o Google rebaixar o site
    // inteiro, não só o artigo.
    const html = assembleArticleHtml(CONTENT, { ctaUrl: "https://amzn/x?tag=a-20" });
    expect(html).toContain('rel="sponsored nofollow noopener"');
  });

  it("não monta CTA quando o link não rastreia", () => {
    const html = assembleArticleHtml(CONTENT, { ctaUrl: "https://loja/x", ctaProblem: "sem tag" });
    expect(html).not.toContain("<a href");
  });

  it("inclui o JSON-LD de FAQ, e nenhum aggregateRating", () => {
    const html = assembleArticleHtml(CONTENT);
    expect(html).toContain('"@type":"FAQPage"');
    // aggregateRating sem avaliação real coletada é motivo de ação manual.
    expect(html).not.toContain("aggregateRating");
  });

  it("escapa HTML vindo do modelo nos campos de texto", () => {
    const perigoso = { ...CONTENT, faq: [{ question: "<script>alert(1)</script>", answer: "ok" }] };
    expect(assembleArticleHtml(perigoso)).not.toContain("<script>alert(1)</script>");
  });
});

describe("buildFaqJsonLd", () => {
  it("sem perguntas, não emite bloco vazio", () => {
    expect(buildFaqJsonLd([])).toBe("");
  });

  it("gera JSON válido no formato do schema.org", () => {
    const raw = buildFaqJsonLd([{ question: "P?", answer: "R." }]);
    const json = JSON.parse(raw.replace(/^<script[^>]*>|<\/script>$/g, ""));
    expect(json["@type"]).toBe("FAQPage");
    expect(json.mainEntity[0].acceptedAnswer.text).toBe("R.");
  });
});
