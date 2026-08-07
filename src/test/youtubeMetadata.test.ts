import { describe, it, expect } from "vitest";
import {
  buildMetadataPrompt,
  parseYouTubeMetadata,
  YT_TITLE_MAX,
  YT_TAGS_TOTAL_MAX,
} from "@/components/youtube/youtubeMetadata";

// O que está sendo testado é o ponto frágil real: quem escreve a resposta é um
// modelo de linguagem, que responde num formato parecido com o pedido — não
// exatamente nele. Cada caso abaixo é uma forma que aparece na prática.

describe("buildMetadataPrompt", () => {
  it("pede o formato rotulado e inclui o tema", () => {
    const prompt = buildMetadataPrompt("como trocar a bateria do iPhone");
    expect(prompt).toContain("como trocar a bateria do iPhone");
    expect(prompt).toContain("TITULO:");
    expect(prompt).toContain("DESCRICAO:");
    expect(prompt).toContain("TAGS:");
  });
});

describe("parseYouTubeMetadata", () => {
  it("lê o bloco rotulado, com descrição de várias linhas", () => {
    const meta = parseYouTubeMetadata(
      [
        "TITULO: Trocar a bateria do iPhone em 10 minutos",
        "DESCRICAO:",
        "Passo a passo completo, com as ferramentas certas.",
        "",
        "Inscreva-se para mais tutoriais!",
        "TAGS: iphone, bateria, tutorial, conserto",
      ].join("\n"),
    );
    expect(meta.title).toBe("Trocar a bateria do iPhone em 10 minutos");
    expect(meta.description).toContain("Passo a passo completo");
    expect(meta.description).toContain("Inscreva-se");
    expect(meta.description).not.toContain("TAGS:");
    expect(meta.tags).toEqual(["iphone", "bateria", "tutorial", "conserto"]);
  });

  it("aceita acento, dois-pontos com espaço e a descrição na mesma linha", () => {
    const meta = parseYouTubeMetadata("Título: Meu vídeo\nDescrição: Uma linha só\nTags: a, b");
    expect(meta.title).toBe("Meu vídeo");
    expect(meta.description).toBe("Uma linha só");
    expect(meta.tags).toEqual(["a", "b"]);
  });

  it("aceita JSON quando o modelo insiste em devolver JSON", () => {
    const meta = parseYouTubeMetadata('Claro!\n{"title": "Do JSON", "description": "corpo", "tags": ["x", "y"]}');
    expect(meta.title).toBe("Do JSON");
    expect(meta.description).toBe("corpo");
    expect(meta.tags).toEqual(["x", "y"]);
  });

  it("sem rótulo nenhum, usa a primeira linha como título e o resto como descrição", () => {
    const meta = parseYouTubeMetadata("Um título qualquer\n\nE a descrição embaixo.");
    expect(meta.title).toBe("Um título qualquer");
    expect(meta.description).toBe("E a descrição embaixo.");
    expect(meta.tags).toEqual([]);
  });

  it("tira as aspas que o modelo coloca em volta do título", () => {
    expect(parseYouTubeMetadata('TITULO: "Entre aspas"').title).toBe("Entre aspas");
    expect(parseYouTubeMetadata("TITULO: “aspas curvas”").title).toBe("aspas curvas");
  });

  it("corta o título em 100 caracteres — acima disso o videos.insert recusa", () => {
    const meta = parseYouTubeMetadata(`TITULO: ${"a".repeat(150)}`);
    expect(meta.title).toHaveLength(YT_TITLE_MAX);
  });

  it("tira o # das tags, remove repetidas e ignora as vazias", () => {
    const meta = parseYouTubeMetadata("TITULO: t\nTAGS: #ia, ia, IA , , receita");
    expect(meta.tags).toEqual(["ia", "receita"]);
  });

  it("para de somar tags quando o conjunto passa de 500 caracteres", () => {
    const many = Array.from({ length: 40 }, (_, i) => `tag-de-nome-longo-numero-${i}`).join(", ");
    const meta = parseYouTubeMetadata(`TITULO: t\nTAGS: ${many}`);
    const total = meta.tags.join(", ").length;
    expect(total).toBeLessThanOrEqual(YT_TAGS_TOTAL_MAX);
    expect(meta.tags.length).toBeGreaterThan(5);
    expect(meta.tags.length).toBeLessThan(40);
  });

  it("erra claro quando a resposta vem vazia", () => {
    expect(() => parseYouTubeMetadata("   ")).toThrow(/não devolveu nada/i);
  });
});
