import { describe, expect, it } from "vitest";
import { planScriptScenes, recommendedSceneCount, sceneSearchQuery } from "../../cf-shared/hyperframesScenes";

describe("planejamento gratuito de cenas", () => {
  it.each([
    [10, 3],
    [15, 4],
    [30, 6],
    [60, 10],
  ])("usa %s cenas para %ss", (duration, count) => {
    expect(recommendedSceneCount(duration)).toBe(count);
  });

  it("divide o roteiro e cria uma busca temática distinta por cena", () => {
    const scenes = planScriptScenes(
      "A inteligência artificial mudou a produção de conteúdo. Pequenas empresas agora criam campanhas melhores. Planejamento e consistência continuam essenciais.",
      10,
      { brand: "PostMulti IA", cta: "Comece agora" },
    );
    expect(scenes).toHaveLength(3);
    expect(scenes.every((scene) => scene.headline && scene.query)).toBe(true);
    expect(new Set(scenes.map((scene) => scene.query)).size).toBeGreaterThan(1);
    expect(scenes[2].layout).toBe("closing-card");
    expect(scenes[2].cta).toBe("Comece agora");
  });

  it("acrescenta palavras em inglês para melhorar a busca do tema", () => {
    expect(sceneSearchQuery("tecnologia", "inteligência artificial")).toContain("technology");
    expect(sceneSearchQuery("tecnologia", "inteligência artificial")).toContain("artificial");
  });

  it("não cria cenas quando o roteiro está vazio", () => {
    expect(planScriptScenes("   ", 10)).toEqual([]);
  });
});

describe("a busca de cada cena", () => {
  it("CADA CENA PEDE UMA COISA DIFERENTE", async () => {
    // O tema entrava na frente e o corte em quatro termos consumia tudo nele:
    // as três cenas pediam a mesma busca, e a de-duplicação deixava a segunda
    // e a terceira sem imagem. Um vídeo com uma foto só parece travado.
    const roteiro =
      "O novo celular chegou ao Brasil com câmera melhor. O preço assustou muita gente. Vale a pena trocar agora?";
    const buscas = planScriptScenes(roteiro, 10, { topic: roteiro }).map((c) => c.query);
    expect(new Set(buscas).size).toBe(buscas.length);
  });
});
