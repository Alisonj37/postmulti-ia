import { describe, it, expect } from "vitest";
import {
  estimarCusto,
  emMinutos,
  CUSTO_FIXO_S,
  CUSTO_POR_SEGUNDO_S,
  PRAZO_DO_RENDER_S,
} from "../../cf-shared/hyperframesCusto";

describe("estimativa do custo de render", () => {
  it("NÃO É PROPORCIONAL À DURAÇÃO — há custo fixo grande", () => {
    // A medição derrubou o modelo de multiplicador único: 10s custou 11,5x por
    // segundo e 60s custou 4,3x. Subir o container e abrir o Chrome custam o
    // mesmo para qualquer duração, e é isso que faz o vídeo curto parecer caro.
    const curto = estimarCusto(10);
    const longo = estimarCusto(60);
    const razaoCurto = curto.estimativaS / 10;
    const razaoLongo = longo.estimativaS / 60;
    expect(razaoCurto).toBeGreaterThan(razaoLongo * 1.5);
  });

  it("dobrar a duração NÃO dobra o tempo de render", () => {
    expect(estimarCusto(60).estimativaS).toBeLessThan(estimarCusto(30).estimativaS * 2);
  });

  it("vídeos de 10s e 60s cabem no novo teto de 14 minutos", () => {
    // O teto antigo de 10 minutos matou um vídeo de ~55s. O novo teto foi
    // dimensionado para cobrir os 60s permitidos pela interface.
    expect(estimarCusto(10).passaDoPrazo).toBe(false);
    expect(estimarCusto(60).passaDoPrazo).toBe(false);
  });

  it("o limite fica onde a medição diz, e não num número redondo escolhido à mão", () => {
    const limite = estimarCusto(10).duracaoQueCabeS;
    expect(limite).toBe(Math.floor((PRAZO_DO_RENDER_S - CUSTO_FIXO_S) / CUSTO_POR_SEGUNDO_S));
    // Renderizar exatamente no limite cabe; um segundo além, não.
    expect(estimarCusto(limite).passaDoPrazo).toBe(false);
    expect(estimarCusto(limite + 1).passaDoPrazo).toBe(true);
  });

  it("O RASCUNHO AGUENTA MAIS, porque só o custo por segundo cai pela metade", () => {
    // O custo fixo é o mesmo nos dois modos: o container sobe igual.
    const final = estimarCusto(60, "high");
    const rascunho = estimarCusto(60, "draft");
    expect(rascunho.estimativaS).toBeLessThan(final.estimativaS);
    expect(rascunho.estimativaS).toBeGreaterThan(final.estimativaS / 2);
    expect(estimarCusto(10, "draft").duracaoQueCabeS).toBeGreaterThan(estimarCusto(10, "high").duracaoQueCabeS);
  });

  it("não avisa em vídeo curto — aviso que aparece sempre deixa de ser lido", () => {
    // O uso normal são vídeos de 10 a 15 segundos.
    expect(estimarCusto(10).vaiAvisar).toBe(false);
    expect(estimarCusto(15).vaiAvisar).toBe(false);
    expect(estimarCusto(45).vaiAvisar).toBe(true);
  });

  it("duração inválida não vira NaN na tela", () => {
    for (const valor of [Number.NaN, -5, undefined as unknown as number]) {
      const c = estimarCusto(valor);
      expect(Number.isFinite(c.estimativaS)).toBe(true);
      expect(c.duracaoS).toBe(0);
    }
  });
});

describe("emMinutos", () => {
  it("segundos ficam em segundos; a partir de um minuto, vira minuto", () => {
    expect(emMinutos(45)).toBe("45 s");
    expect(emMinutos(60)).toBe("1 min");
    expect(emMinutos(192)).toBe("3 min 12 s");
  });

  it("não inventa número negativo nem quebrado", () => {
    expect(emMinutos(-10)).toBe("0 s");
    expect(emMinutos(59.6)).toBe("1 min");
  });
});
