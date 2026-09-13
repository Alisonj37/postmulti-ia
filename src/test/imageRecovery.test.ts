import { describe, expect, it } from "vitest";
import { inspectPostImages, isTemporaryImageUrl, replaceImageUrlInHtml } from "../../cf-shared/imageRecovery";

describe("image recovery", () => {
  it("identifica hosts de imagem temporários", () => {
    expect(isTemporaryImageUrl("https://replicate.delivery/pbxt/token/image.webp")).toBe(true);
    expect(isTemporaryImageUrl("https://tempfile.aiquickdraw.com/image.jpg")).toBe(true);
    expect(isTemporaryImageUrl("https://meusite.com/wp-content/uploads/imagem.jpg")).toBe(false);
  });

  it("reporta capa ausente e imagens temporárias no corpo", () => {
    const result = inspectPostImages({
      contentHtml: '<p>Texto</p><img src="https://replicate.delivery/pbxt/test.webp" alt="teste">',
    });
    expect(result.issues.map((issue) => issue.code)).toEqual(["missing_featured", "temporary_body_image"]);
    expect(result.bodyImages[0].temporary).toBe(true);
  });

  it("substitui apenas a URL da imagem no HTML", () => {
    const oldUrl = "https://replicate.delivery/pbxt/test.webp";
    const html = '<img src="' + oldUrl + '" alt="imagem"><p>' + oldUrl + "</p>";
    const result = replaceImageUrlInHtml(html, oldUrl, "https://site.com/wp-content/uploads/local.jpg");
    expect(result).toContain('src="https://site.com/wp-content/uploads/local.jpg"');
    expect(result).toContain("<p>" + oldUrl + "</p>");
  });
});
