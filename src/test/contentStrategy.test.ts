import { describe, expect, it } from "vitest";
import {
  assessCannibalization,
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

describe("normalização de estratégia", () => {
  it("deduplica títulos equivalentes", () => {
    expect(uniqueTitles(["Ação de vendas", "acao de vendas", "Outro tema"])).toEqual(["Ação de vendas", "Outro tema"]);
  });

  it("identifica a letra do verbete", () => {
    expect(letterOf("Árvore de decisão")).toBe("A");
  });
});
