import { describe, expect, it } from "vitest";
import {
  chooseCaptionTrack,
  extractYouTubeVideoId,
  parseCaptionTracks,
  transcriptFromJson3,
} from "../../cf-shared/youtubeArticle";
import {
  buildRewritePrompt,
  parseArticleRevision,
  sanitizeArticleHtml,
} from "../../cf-shared/articleRevision";

describe("YouTube para artigo", () => {
  it("aceita watch, short, youtu.be e ID puro", () => {
    const id = "dQw4w9WgXcQ";
    expect(extractYouTubeVideoId(id)).toBe(id);
    expect(extractYouTubeVideoId("https://youtu.be/" + id)).toBe(id);
    expect(extractYouTubeVideoId("https://www.youtube.com/watch?v=" + id + "&t=10")).toBe(id);
    expect(extractYouTubeVideoId("https://youtube.com/shorts/" + id)).toBe(id);
  });

  it("recusa host parecido para evitar SSRF", () => {
    expect(extractYouTubeVideoId("https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ")).toBeNull();
  });

  it("lê e escolhe a legenda preferida", () => {
    const html = '<script>{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=x\\u0026lang=pt","languageCode":"pt-BR"},{"baseUrl":"https://www.youtube.com/api/timedtext?v=x\\u0026lang=en","languageCode":"en"}],"audioTracks":[]}</script>';
    const tracks = parseCaptionTracks(html);
    expect(tracks).toHaveLength(2);
    expect(chooseCaptionTrack(tracks, ["pt"])?.languageCode).toBe("pt-BR");
  });

  it("remove repetições da legenda JSON3", () => {
    const transcript = transcriptFromJson3({ events: [
      { segs: [{ utf8: "Primeira frase" }] },
      { segs: [{ utf8: "Primeira frase" }] },
      { segs: [{ utf8: "Segunda " }, { utf8: "frase" }] },
    ] });
    expect(transcript).toBe("Primeira frase Segunda frase");
  });
});

describe("editor avançado", () => {
  const fallback = { title: "Original", excerpt: "Resumo", bodyHtml: "<p>Original</p>" };

  it("remove scripts, eventos e URLs executáveis", () => {
    const html = sanitizeArticleHtml('<p onclick="alert(1)">Ok</p><script>alert(1)</script><a href="javascript:alert(2)">X</a>');
    expect(html).toContain("<p>Ok</p>");
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("javascript:");
  });

  it("mantém embed conhecido do YouTube e remove iframe arbitrário", () => {
    const good = '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>';
    const bad = '<iframe src="https://evil.test/embed/dQw4w9WgXcQ"></iframe>';
    expect(sanitizeArticleHtml(good + bad)).toBe(good);
  });

  it("interpreta a revisão JSON e limita campos", () => {
    const parsed = parseArticleRevision('{"title":"Novo","excerpt":"Resumo novo","bodyHtml":"<h2>Seção</h2><p>Texto suficiente</p>","metaTitle":"Meta","metaDescription":"Descrição","focusKeyword":"palavra"}', fallback);
    expect(parsed.title).toBe("Novo");
    expect(parsed.bodyHtml).toContain("<h2>");
    expect(parsed.focusKeyword).toBe("palavra");
  });

  it("prompt proíbe invenções e inclui a instrução", () => {
    const prompt = buildRewritePrompt(fallback, "Atualize exemplos");
    expect(prompt).toContain("sem inventar fatos");
    expect(prompt).toContain("Atualize exemplos");
    expect(prompt).toContain("<p>Original</p>");
  });
});
