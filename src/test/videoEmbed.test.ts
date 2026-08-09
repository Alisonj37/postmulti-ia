import { describe, it, expect } from "vitest";
import { VIDEO_PENDING_MARKER, buildVideoEmbed, vimeoId, youtubeId } from "../../cf-shared/videoEmbed";
import { assembleArticleHtml, type GeneratedContent } from "../../cf-shared/contentStudio";

describe("youtubeId", () => {
  it("cobre as quatro formas que as pessoas colam", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });

  it("ignora os parâmetros extras que vêm junto ao compartilhar", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PL123")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://youtu.be/dQw4w9WgXcQ?si=abc123")).toBe("dQw4w9WgXcQ");
  });

  it("não cai em domínio parecido", () => {
    // Um iframe apontando para um site qualquer entrega um retângulo em
    // branco no meio do artigo.
    expect(youtubeId("https://youtube.com.golpe.net/watch?v=dQw4w9WgXcQ")).toBeNull();
  });

  it("devolve null para link que não é vídeo", () => {
    expect(youtubeId("https://www.youtube.com/@canal")).toBeNull();
    expect(youtubeId("https://exemplo.com/pagina")).toBeNull();
    expect(youtubeId("texto qualquer")).toBeNull();
  });
});

describe("vimeoId", () => {
  it("lê o id do link normal e do player", () => {
    expect(vimeoId("https://vimeo.com/123456789")).toBe("123456789");
    expect(vimeoId("https://player.vimeo.com/video/123456789")).toBe("123456789");
  });

  it("devolve null fora do Vimeo", () => {
    expect(vimeoId("https://exemplo.com/123456789")).toBeNull();
  });
});

describe("buildVideoEmbed", () => {
  it("YouTube vira iframe sem cookie, com lazy e proporção reservada", () => {
    const e = buildVideoEmbed("https://youtu.be/dQw4w9WgXcQ")!;
    expect(e.provider).toBe("youtube");
    expect(e.html).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(e.html).toContain('loading="lazy"');
    // Sem a altura reservada, o texto pula quando o player carrega — e o
    // salto de layout pesa no ranqueamento que o artigo está buscando.
    expect(e.html).toContain("padding-top:56.25%");
  });

  it("Vimeo usa o player oficial", () => {
    expect(buildVideoEmbed("https://vimeo.com/123456789")!.html).toContain("player.vimeo.com/video/123456789");
  });

  it("arquivo .mp4 vira player nativo, sem iframe nem terceiros", () => {
    const e = buildVideoEmbed("https://cdn.exemplo/videos/review.mp4")!;
    expect(e.provider).toBe("file");
    expect(e.html).toContain("<video");
    expect(e.html).not.toContain("<iframe");
  });

  it("link que não é vídeo devolve null em vez de bloco quebrado", () => {
    expect(buildVideoEmbed("https://exemplo.com/artigo")).toBeNull();
    expect(buildVideoEmbed("")).toBeNull();
    expect(buildVideoEmbed("javascript:alert(1)")).toBeNull();
  });

  it("escapa aspas na URL do arquivo", () => {
    const e = buildVideoEmbed('https://cdn.exemplo/a".mp4');
    expect(e?.html).not.toContain('src="https://cdn.exemplo/a".mp4"');
  });
});

const CONTENT: GeneratedContent = {
  title: "Fone XYZ",
  metaTitle: "Fone XYZ",
  metaDescription: "d",
  slug: "fone-xyz",
  quickAnswer: "Resposta direta.",
  bodyHtml: "<p>Corpo do artigo</p>",
  faq: [],
  tags: [],
  focusKeyword: "",
  keyTakeaways: [],
  imagePrompt: "",
  imageAlt: "",
};

describe("vídeo dentro do artigo", () => {
  it("entra depois da resposta rápida e antes do corpo", () => {
    // É onde ele é visto sem rolagem por quem chegou da busca. No fim do
    // artigo, quase ninguém chega.
    const video = buildVideoEmbed("https://youtu.be/dQw4w9WgXcQ")!;
    const html = assembleArticleHtml(CONTENT, { videoHtml: video.html });
    expect(html.indexOf("Resposta direta")).toBeLessThan(html.indexOf("<iframe"));
    expect(html.indexOf("<iframe")).toBeLessThan(html.indexOf("Corpo do artigo"));
  });

  it("'gerar depois' deixa só um marcador invisível", () => {
    const html = assembleArticleHtml(CONTENT, { videoPending: true });
    expect(html).toContain(VIDEO_PENDING_MARKER);
    expect(html).not.toContain("<iframe");
    // Comentário HTML não aparece na página — o leitor não vê aviso nenhum.
    expect(VIDEO_PENDING_MARKER.startsWith("<!--")).toBe(true);
  });

  it("sem vídeo e sem pendência, o artigo sai igual ao de antes", () => {
    const html = assembleArticleHtml(CONTENT);
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain(VIDEO_PENDING_MARKER);
  });

  it("vídeo escolhido vence a marcação de pendente", () => {
    const video = buildVideoEmbed("https://youtu.be/dQw4w9WgXcQ")!;
    const html = assembleArticleHtml(CONTENT, { videoHtml: video.html, videoPending: true });
    expect(html).toContain("<iframe");
    expect(html).not.toContain(VIDEO_PENDING_MARKER);
  });
});
