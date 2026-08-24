import { describe, it, expect } from "vitest";
import { OUTLINE_MAX_TOKENS, maxTokensForWords } from "../../cf-shared/articleQuota";

describe("maxTokensForWords", () => {
  it("acompanha o tamanho pedido em vez de um valor fixo", () => {
    // O 4.000 fixo por chamada era o desperdício: a folga vira raciocínio
    // invisível, cobrado como saída.
    expect(maxTokensForWords(375)).toBeLessThan(4000);
    expect(maxTokensForWords(700)).toBeGreaterThan(maxTokensForWords(300));
  });

  it("tem piso, para o modelo de raciocínio não devolver vazio", () => {
    expect(maxTokensForWords(50)).toBeGreaterThanOrEqual(1200);
  });

  it("tem teto, porque nenhuma seção legítima passa disso", () => {
    expect(maxTokensForWords(100000)).toBe(4000);
  });

  it("um artigo completo (9 chamadas) cabe folgado no teto por artigo", () => {
    const porSecao = maxTokensForWords(400);
    expect(OUTLINE_MAX_TOKENS + porSecao * 8).toBeLessThan(24000);
  });
});
