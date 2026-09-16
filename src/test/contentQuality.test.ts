import { describe, expect, it } from "vitest";
import { evaluateContentQuality, qualityAsPreflightIssues } from "../../cf-shared/contentQuality";

const quickAnswer = Array.from({ length: 40 }, (_, i) => `resposta${i}`).join(" ");
const body = `<h2>O que é energia solar?</h2><p>Segundo a ficha técnica, energia solar transforma luz em eletricidade com dados concretos e contexto suficiente para a decisão do leitor.</p>
<h2>Como funciona energia solar?</h2><p>Este parágrafo explica o funcionamento com clareza, limites, exemplos e critérios para evitar afirmações genéricas.</p>
<h2>Quanto custa energia solar?</h2><p>O valor depende do projeto, da região, da instalação e das condições informadas pela fonte; consulte os dados atuais antes de decidir.</p>
<h2>Energia solar vale a pena?</h2><p>A resposta depende do consumo, do espaço e do objetivo. Compare os critérios, confirme as informações e escolha com segurança.</p>
<table><tr><th>Critério</th><th>Resultado</th></tr><tr><td>Exemplo</td><td>Verificado</td></tr></table>
<p><a href="https://fonte.example/dados">Fonte dos dados</a></p>
<p>${"conteúdo detalhado ".repeat(260)}</p>`;

describe("Content Studio quality gate", () => {
  it("aprova um artigo estruturado com SEO, AEO, GEO e schema", () => {
    const report = evaluateContentQuality({
      mode: "article",
      title: "Energia solar: guia prático",
      metaTitle: "Energia solar: guia prático",
      metaDescription: "Entenda energia solar, funcionamento, custos e critérios para decidir.",
      focusKeyword: "energia solar",
      quickAnswer,
      keyTakeaways: ["Conclusão objetiva um", "Conclusão objetiva dois", "Conclusão objetiva três"],
      faq: [{ question: "Energia solar vale a pena?", answer: "Depende do consumo e do projeto." }],
      bodyHtml: body,
      finalHtml: `<script type="application/ld+json">{"@type":"Article"}</script><script type="application/ld+json">{"@type":"FAQPage"}</script>${body}`,
      featuredImageUrl: "https://cdn.example/capa.jpg",
      imageAlt: "Painéis solares em uma casa",
      sourceMaterial: "Ficha técnica do projeto",
    });

    expect(report.status).toBe("ready");
    expect(report.score).toBe(100);
    expect(report.metrics.hasArticleSchema).toBe(true);
    expect(report.metrics.hasFaqSchema).toBe(true);
  });

  it("bloqueia afirmação de teste pessoal em análise por pesquisa", () => {
    const report = evaluateContentQuality({
      mode: "review",
      experience: "research",
      title: "Review do produto",
      bodyHtml: "<p>Eu testei o produto durante a semana.</p>",
    });

    expect(report.status).toBe("blocked");
    expect(report.blockers.some((message) => message.includes("teste pessoal"))).toBe(true);
    expect(qualityAsPreflightIssues(report).some((issue) => issue.level === "block")).toBe(true);
  });
});
