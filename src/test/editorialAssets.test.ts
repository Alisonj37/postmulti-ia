import { describe, expect, it } from "vitest";
import {
  buildAuthorBox,
  normalizeAuthorProfile,
  normalizeTemplateSections,
  parseGeneratedTitles,
  templateInstructions,
  type ArticleTemplate,
} from "../../cf-shared/editorialAssets";
import { buildArticleJsonLd } from "../../cf-shared/schema";
import { recursoDaRota } from "../../cf-shared/recursosDoPlano";

describe("ativos editoriais GEO", () => {
  it("interpreta JSON e lista numerada de títulos sem duplicar", () => {
    expect(parseGeneratedTitles('{"titles":["Guia completo de SEO para IA","Guia completo de SEO para IA","Como otimizar conteúdo para respostas de IA"]}')).toEqual([
      "Guia completo de SEO para IA",
      "Como otimizar conteúdo para respostas de IA",
    ]);
    expect(parseGeneratedTitles("1. Primeiro título editorial válido\n2) Segundo título editorial válido")).toHaveLength(2);
  });

  it("limita e limpa seções de template", () => {
    const sections = normalizeTemplateSections([
      { heading: "Introdução", prompt: "Contextualize" },
      { heading: " " },
    ]);
    expect(sections).toHaveLength(1);
    expect(sections[0].heading).toBe("Introdução");
  });

  it("aplica keyword e ordem do template ao briefing", () => {
    const template: ArticleTemplate = {
      id: "t1",
      name: "Guia",
      sections: [
        { id: "s1", heading: "O que é {{keyword}}" },
        { id: "s2", heading: "Como usar", prompt: "Dê exemplos de {{keyword}}" },
      ],
      createdAt: "2026-09-14T00:00:00.000Z",
      updatedAt: "2026-09-14T00:00:00.000Z",
    };
    const result = templateInstructions(template, "GEO");
    expect(result).toContain("1. H2: O que é GEO");
    expect(result).toContain("2. H2: Como usar — Dê exemplos de GEO");
  });

  it("sanitiza perfil e caixa do autor", () => {
    const profile = normalizeAuthorProfile({
      name: "<Admin>",
      expertise: "SEO",
      yearsExperience: 999,
      linkedinUrl: "https://linkedin.com/in/exemplo",
      bio: "<script>alert(1)</script>",
    });
    expect(profile.yearsExperience).toBe(80);
    const html = buildAuthorBox(profile);
    expect(html).toContain("&lt;Admin&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain('rel="author noopener noreferrer"');
  });

  it("enriquece o schema Person sem inventar credenciais", () => {
    const html = buildArticleJsonLd({
      url: "https://site.test/artigo",
      headline: "Artigo",
      authorName: "Ana",
      authorUrl: "https://linkedin.com/in/ana",
      authorJobTitle: "Especialista em SEO",
      authorCredentials: "Certificação verificável",
    });
    expect(html).toContain('"@type":"Person"');
    expect(html).toContain('"jobTitle":"Especialista em SEO"');
    expect(html).toContain('"EducationalOccupationalCredential"');
  });

  it("protege a API de ativos no Content Studio Agency", () => {
    expect(recursoDaRota("/api/content-editorial-assets")).toBe("contentStudio");
  });
});
