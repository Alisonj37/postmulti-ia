// ============================================================================
// O SELO DO TOPO.
//
// Ele era o texto fixo "Pro · 450 posts". Todo cliente via a mesma coisa —
// inclusive quem estava no gratuito, que lia "Pro" e um número que nunca teve.
//
// Um selo que mente é pior que selo nenhum: faz a pessoa confiar num número
// inventado até esbarrar na trava, e aí o produto parece quebrado.
// ============================================================================

import { describe, it, expect } from "vitest";
import { montarSelo } from "../lib/seloDoPlano";
import { LIMITES } from "../../cf-shared/limitesDoPlano";

describe("o selo diz a verdade", () => {
  it("mostra a faixa em que a conta REALMENTE está", () => {
    expect(montarSelo(LIMITES.free, { posts: {}, ia: 0 }, false)?.faixa).toBe("Gratuito");
    expect(montarSelo(LIMITES.pro, { posts: {}, ia: 0 }, false)?.faixa).toBe("Pro");
    expect(montarSelo(LIMITES.agency, { posts: {}, ia: 0 }, false)?.faixa).toBe("Agency");
  });

  it("some para o dono, que não tem plano", () => {
    // Inventar um selo para ele seria repetir o defeito que isto veio corrigir.
    expect(montarSelo(LIMITES.agency, { posts: {}, ia: 0 }, true)).toBeNull();
  });

  it("some fora do regime de contas", () => {
    expect(montarSelo(undefined, undefined, false)).toBeNull();
  });
});

describe("o número mostrado é de UMA rede", () => {
  it("mostra a rede mais próxima do teto, não a soma", () => {
    // Somar daria "20/60", que não corresponde a limite nenhum que exista — e
    // esconderia justamente a rede que vai barrar a próxima publicação.
    const selo = montarSelo(LIMITES.free, { posts: { instagram: 3, tiktok: 14 }, ia: 0 }, false);
    expect(selo?.detalhe).toContain("14");
    expect(selo?.detalhe).toMatch(/TikTok/);
    expect(selo?.detalhe).not.toContain("17");
  });

  it("avisa quando a rede mais gasta chegou no teto", () => {
    const teto = LIMITES.free.posts!;
    const selo = montarSelo(LIMITES.free, { posts: { instagram: teto }, ia: 0 }, false);
    expect(selo?.estourado).toBe(true);
  });

  it("não avisa enquanto ainda cabe", () => {
    const selo = montarSelo(LIMITES.free, { posts: { instagram: 1 }, ia: 0 }, false);
    expect(selo?.estourado).toBe(false);
  });

  it("sem gasto nenhum, mostra só a faixa", () => {
    const selo = montarSelo(LIMITES.free, { posts: {}, ia: 0 }, false);
    expect(selo?.faixa).toBe("Gratuito");
    expect(selo?.detalhe).toBe("");
  });

  it("plano sem teto não mostra número nenhum", () => {
    // "999 publicações" num plano ilimitado é ruído: não há nada a acompanhar.
    const selo = montarSelo(LIMITES.agency, { posts: { instagram: 999 }, ia: 0 }, false);
    expect(selo?.faixa).toBe("Agency");
    expect(selo?.detalhe).toBe("");
    expect(selo?.estourado).toBe(false);
  });

  it("aguenta uso ausente sem quebrar", () => {
    expect(montarSelo(LIMITES.free, undefined, false)?.detalhe).toBe("");
  });
});
