import { describe, expect, it } from "vitest";
import {
  articleH2Headings,
  articleNarrationChunks,
  bodyImagePrompt,
  injectAudioPlaylist,
  injectBodyImages,
} from "../../cf-shared/articleMedia";

describe("mídia interna do artigo", () => {
  const html = "<p>Introdução.</p><h2>Primeira seção</h2><p>Conteúdo um.</p><h2>Segunda seção</h2><p>Conteúdo dois.</p>";

  it("extrai H2 únicos respeitando o limite", () => {
    expect(articleH2Headings(html + "<h2>Primeira seção</h2>", 2)).toEqual(["Primeira seção", "Segunda seção"]);
  });

  it("gera prompt visual contextual sem pedir texto na imagem", () => {
    const prompt = bodyImagePrompt("Guia de GEO", "Como validar respostas");
    expect(prompt).toContain("Guia de GEO");
    expect(prompt).toContain("Como validar respostas");
    expect(prompt).toContain("No text");
  });

  it("insere imagens https depois do H2 correto e escapa atributos", () => {
    const result = injectBodyImages(html, [{
      heading: "Primeira seção",
      url: "https://cdn.test/image.jpg",
      alt: 'Imagem "segura" <teste>',
    }]);
    expect(result).toContain("</h2>\n<figure class=\"pmia-context-image\">");
    expect(result).toContain("&quot;segura&quot; &lt;teste&gt;");
    expect(result).toContain('loading="lazy"');
  });

  it("ignora URLs não seguras", () => {
    expect(injectBodyImages(html, [{ heading: "Primeira seção", url: "javascript:alert(1)", alt: "x" }])).toBe(html);
  });

  it("divide narração longa sem cortar acima do teto", () => {
    const chunks = articleNarrationChunks("Título", "<p>" + "Frase completa. ".repeat(700) + "</p>", 700, 6);
    expect(chunks.length).toBe(6);
    expect(chunks.every((chunk) => chunk.length <= 700)).toBe(true);
  });

  it("publica playlist acessível e somente com áudio https", () => {
    const result = injectAudioPlaylist(html, ["https://cdn.test/a.mp3", "javascript:bad"], "Artigo");
    expect(result).toContain('class="pmia-article-audio"');
    expect(result).toContain("Parte 1 de 1");
    expect(result).not.toContain("javascript:");
  });
});
