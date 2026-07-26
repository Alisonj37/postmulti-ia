import { describe, it, expect } from "vitest";
import { stripMarkdown, hasMarkdown, PLAIN_TEXT_RULE } from "../../cf-shared/plainText";

describe("stripMarkdown — emphasis", () => {
  it("removes bold, the one that actually shows up in posts", () => {
    expect(stripMarkdown("**Kimi K3: qual é a novidade?**")).toBe("Kimi K3: qual é a novidade?");
  });

  it("removes italic and bold-italic", () => {
    expect(stripMarkdown("*ênfase* e ***as duas***")).toBe("ênfase e as duas");
  });

  it("removes underscore emphasis", () => {
    expect(stripMarkdown("__negrito__ e _itálico_")).toBe("negrito e itálico");
  });

  it("keeps underscores inside words — snake_case is not emphasis", () => {
    expect(stripMarkdown("use max_completion_tokens aqui")).toBe("use max_completion_tokens aqui");
  });

  it("removes strikethrough", () => {
    expect(stripMarkdown("~~antigo~~ novo")).toBe("antigo novo");
  });

  it("does not leave a stray asterisk behind on bold", () => {
    expect(stripMarkdown("**a** e **b**")).not.toContain("*");
  });
});

describe("stripMarkdown — structure", () => {
  it("removes heading hashes but keeps the title text", () => {
    expect(stripMarkdown("## Título\n\ncorpo")).toBe("Título\n\ncorpo");
  });

  it("turns dash bullets into a real bullet character", () => {
    expect(stripMarkdown("- primeiro\n- segundo")).toBe("• primeiro\n• segundo");
  });

  it("leaves numbered lists alone — they already read as a list", () => {
    expect(stripMarkdown("1. um\n2. dois")).toBe("1. um\n2. dois");
  });

  it("drops horizontal rules without eating the text around them", () => {
    expect(stripMarkdown("antes\n\n---\n\ndepois")).toBe("antes\n\ndepois");
  });

  it("removes blockquote markers", () => {
    expect(stripMarkdown("> citação")).toBe("citação");
  });
});

describe("stripMarkdown — code and links", () => {
  it("unwraps inline code", () => {
    expect(stripMarkdown("rode `npm run build` agora")).toBe("rode npm run build agora");
  });

  it("removes fences but keeps the code inside", () => {
    expect(stripMarkdown("```js\nconst a = 1;\n```")).toBe("const a = 1;");
  });

  it("keeps both the label and the URL — on social the link is the point", () => {
    expect(stripMarkdown("veja [o anúncio](https://x.com/a)")).toBe("veja o anúncio (https://x.com/a)");
  });

  it("does not duplicate a URL used as its own label", () => {
    expect(stripMarkdown("[https://x.com](https://x.com)")).toBe("https://x.com");
  });

  it("keeps only the alt text of an image", () => {
    expect(stripMarkdown("![gráfico](https://x.com/i.png)")).toBe("gráfico");
  });
});

describe("stripMarkdown — whitespace", () => {
  it("collapses the blank lines left behind by removals", () => {
    expect(stripMarkdown("a\n\n\n\n\nb")).toBe("a\n\nb");
  });

  it("trims the ends", () => {
    expect(stripMarkdown("\n\n  texto  \n\n")).toBe("texto");
  });

  it("handles empty input", () => {
    expect(stripMarkdown("")).toBe("");
  });
});

describe("stripMarkdown — a real generated post", () => {
  // Taken from a post the app actually produced: this is the exact mix of
  // markers that reached Instagram and LinkedIn as literal punctuation.
  const raw = `**Kimi K3: qual é a novidade — e o que já foi confirmado?**

O interesse pelo **Kimi K3** cresceu entre profissionais de tecnologia.

O que pode ser analisado:

- **Possível evolução do Kimi K2:** a expectativa é que avance em raciocínio.

- **Modelos mais eficientes:** maior desempenho com menor custo.

#InteligênciaArtificial #KimiK3`;

  const clean = stripMarkdown(raw);

  it("leaves no markdown markers at all", () => {
    expect(clean).not.toMatch(/\*\*/);
    expect(clean).not.toMatch(/^#{1,6}\s/m);
    expect(clean).not.toMatch(/^- /m);
  });

  it("preserves the words, the list structure and the hashtags", () => {
    expect(clean).toContain("Kimi K3: qual é a novidade");
    expect(clean).toContain("• Possível evolução do Kimi K2:");
    expect(clean).toContain("#InteligênciaArtificial #KimiK3");
  });

  it("does not damage hashtags, which start with the heading character", () => {
    expect(clean).toContain("#KimiK3");
  });
});

describe("PLAIN_TEXT_RULE", () => {
  it("names the markers so the model has something concrete to avoid", () => {
    expect(PLAIN_TEXT_RULE).toContain("Markdown");
    expect(PLAIN_TEXT_RULE).toContain("•");
  });
});

describe("hasMarkdown", () => {
  it("spots the markers that would reach the platform literally", () => {
    expect(hasMarkdown("**negrito**")).toBe(true);
    expect(hasMarkdown("## título")).toBe(true);
    expect(hasMarkdown("- item")).toBe(true);
    expect(hasMarkdown("[link](https://x.com)")).toBe(true);
    expect(hasMarkdown("`código`")).toBe(true);
    expect(hasMarkdown("> citação")).toBe(true);
  });

  it("does not flag a plain post — the button must stay hidden", () => {
    expect(hasMarkdown("Post normal, com emoji 🚀 e #hashtag #outra")).toBe(false);
    expect(hasMarkdown("Preço: R$ 10 * 3 unidades")).toBe(false);
    expect(hasMarkdown("")).toBe(false);
  });

  it("does not mistake a hashtag for a heading", () => {
    expect(hasMarkdown("#InteligenciaArtificial #IA")).toBe(false);
  });
});
