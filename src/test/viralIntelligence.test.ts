import { describe, expect, it } from "vitest";
import { analyzeOpportunity, buildOriginalIdeas } from "../../cf-shared/viralIntelligence";

describe("Viral Intelligence", () => {
  it("calcula score explicável sem declarar dados externos como tendência", () => {
    const analysis = analyzeOpportunity({
      topic: "vídeos curtos sobre organização",
      niche: "produtividade",
      country: "Brasil",
      platform: "TikTok",
      signals: { growth: 90, competition: 30, freshness: 80, formatFit: 85, evidenceQuality: 70 },
    });
    expect(analysis.score).toBe(81);
    expect(analysis.band).toBe("alta");
    expect(analysis.factors).toHaveLength(5);
    expect(analysis.confidence).toBe(74);
  });

  it("gera variações originais a partir do tema, sem copiar uma referência", () => {
    const ideas = buildOriginalIdeas("smartphones intermediários", "YouTube");
    expect(ideas).toHaveLength(3);
    expect(ideas[0].hook).toContain("smartphones intermediários");
    expect(ideas[2].angle).toContain("YouTube");
  });
});
