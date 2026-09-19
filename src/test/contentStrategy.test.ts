import { describe, expect, it } from "vitest";
import {
  assessCannibalization,
  groupDuplicateTitles,
  letterOf,
  parseStrategyTitles,
  titleSimilarity,
  uniqueTitles,
} from "../../cf-shared/contentStrategy";

describe("parseStrategyTitles", () => {
  it("aceita JSON e remove duplicatas", () => {
    expect(parseStrategyTitles('["SEO local", "GEO para negócios", "SEO local"]')).toEqual([
      "SEO local",
      "GEO para negócios",
    ]);
  });

  it("aceita lista numerada devolvida pela IA", () => {
    expect(parseStrategyTitles("1. Primeiro tema\n2) Segundo tema\n- Terceiro tema")).toEqual([
      "Primeiro tema",
      "Segundo tema",
      "Terceiro tema",
    ]);
  });

  it("respeita o limite do lote", () => {
    expect(parseStrategyTitles("A pauta\nB pauta\nC pauta", 2)).toHaveLength(2);
  });
});

describe("canibalização editorial", () => {
  const existing = [
    { id: 10, title: "Guia completo de automação de marketing", url: "https://site.test/automacao" },
    { id: 11, title: "Receita de bolo simples", url: "https://site.test/bolo" },
  ];

  it("bloqueia uma pauta praticamente igual", () => {
    const risks = assessCannibalization(["Guia completo de automação de marketing"], existing);
    expect(risks[0].severity).toBe("block");
    expect(risks[0].existing.id).toBe(10);
  });

  it("ignora temas sem relação", () => {
    expect(assessCannibalization(["Como plantar tomates orgânicos"], existing)).toEqual([]);
  });

  it("similaridade é independente de acentos e caixa", () => {
    expect(titleSimilarity("Automação de Marketing", "automacao marketing")).toBe(1);
  });
});

describe("duplicados já publicados", () => {
  const posts = [
    { id: 30, title: "CES 2026: IA, robôs e gadgets em Las Vegas", url: "/a", date: "2026-03-10T10:00:00" },
    { id: 12, title: "CES 2026: tecnologia, IA, robôs e gadgets", url: "/b", date: "2026-01-05T10:00:00" },
    { id: 44, title: "Como plantar tomates orgânicos", url: "/c", date: "2026-04-01T10:00:00" },
  ];

  it("agrupa os títulos repetidos e mantém o mais antigo como canônico", () => {
    const groups = groupDuplicateTitles(posts);
    expect(groups).toHaveLength(1);
    expect(groups[0].keep.id).toBe(12);
    expect(groups[0].duplicates.map((item) => item.id)).toEqual([30]);
  });

  it("não inventa grupo quando os assuntos são distintos", () => {
    expect(groupDuplicateTitles([posts[2]])).toEqual([]);
  });

  it("marca como block quando os títulos são praticamente iguais", () => {
    const groups = groupDuplicateTitles([
      { id: 1, title: "Brasil triplica startups de inteligência artificial", url: "/x", date: "2026-02-01T10:00:00" },
      { id: 2, title: "Brasil triplica startups inteligência artificial", url: "/y", date: "2026-02-08T10:00:00" },
    ]);
    expect(groups[0].severity).toBe("block");
  });
});

describe("normalização de estratégia", () => {
  it("deduplica títulos equivalentes", () => {
    expect(uniqueTitles(["Ação de vendas", "acao de vendas", "Outro tema"])).toEqual(["Ação de vendas", "Outro tema"]);
  });

  it("identifica a letra do verbete", () => {
    expect(letterOf("Árvore de decisão")).toBe("A");
  });
});
