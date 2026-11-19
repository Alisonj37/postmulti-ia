import { describe, it, expect } from "vitest";
import {
  PRECOS,
  ehApenasPiso,
  estimarGasto,
  parseTetoUsd,
  passaDoTeto,
  servicoPorModelo,
} from "../../cf-shared/custoEmDinheiro";

// Estimativa de gasto. Estes testes são sobre NÃO MENTIR: um número errado é
// pior que número nenhum, porque a pessoa confia nele e leva o susto na fatura.

describe("a conta", () => {
  it("soma preço unitário vezes quantidade", () => {
    const estimativa = estimarGasto([{ servico: "byteplus-seedream", quantidade: 4 }]);
    expect(estimativa.totalUsd).toBe(0.12);
    expect(estimativa.linhas[0].usd).toBeCloseTo(0.12, 6);
  });

  it("soma serviços diferentes na mesma estimativa", () => {
    const estimativa = estimarGasto([
      { servico: "byteplus-seedream", quantidade: 2 },
      { servico: "byteplus-seedance", quantidade: 10 },
    ]);
    expect(estimativa.totalUsd).toBe(Math.round((0.06 + 1.2) * 100) / 100);
  });

  it("arredonda em centavos — seis casas dariam ares de precisão que a tabela não tem", () => {
    const estimativa = estimarGasto([{ servico: "byteplus-seedream", quantidade: 7 }]);
    expect(String(estimativa.totalUsd).split(".")[1]?.length ?? 0).toBeLessThanOrEqual(2);
  });

  it("nada a gerar custa zero, e não quebra", () => {
    expect(estimarGasto([]).totalUsd).toBe(0);
    expect(estimarGasto([{ servico: "byteplus-seedream", quantidade: 0 }]).totalUsd).toBe(0);
  });
});

describe("PREÇO DESCONHECIDO É DESCONHECIDO, NUNCA ZERO", () => {
  it("serviço fora da tabela não soma zero à conta", () => {
    // Um modelo fora da tabela somando R$0 diria "isto é de graça" — o erro
    // mais caro que uma estimativa pode cometer.
    const estimativa = estimarGasto([{ servico: "modelo-que-nao-conheco", quantidade: 10 }]);
    expect(estimativa.linhas[0].usd).toBeNull();
    expect(estimativa.totalUsd).toBe(0);
    expect(estimativa.semPreco).toEqual(["modelo-que-nao-conheco"]);
  });

  it("com serviço desconhecido, o total é PISO e não previsão", () => {
    // "Vai custar US$0,12" e "custa ao menos US$0,12" dizem coisas diferentes.
    const misto = estimarGasto([
      { servico: "byteplus-seedream", quantidade: 4 },
      { servico: "modelo-novo", quantidade: 1 },
    ]);
    expect(misto.totalUsd).toBe(0.12);
    expect(ehApenasPiso(misto)).toBe(true);
  });

  it("sabendo tudo, o total é previsão de verdade", () => {
    expect(ehApenasPiso(estimarGasto([{ servico: "byteplus-seedream", quantidade: 4 }]))).toBe(false);
  });

  it("o mesmo desconhecido não aparece duas vezes na lista", () => {
    const estimativa = estimarGasto([
      { servico: "x", quantidade: 1 },
      { servico: "x", quantidade: 2 },
    ]);
    expect(estimativa.semPreco).toEqual(["x"]);
  });
});

describe("a data da conferência viaja junto do preço", () => {
  it("toda entrada da tabela declara quando foi conferida", () => {
    // O campo existe para a dívida de manutenção ficar visível em vez de
    // esquecida. Uma entrada sem data é uma que ninguém sabe se vale.
    for (const [chave, item] of Object.entries(PRECOS)) {
      expect(item.preco.conferidoEm, chave).toMatch(/^\d{4}-\d{2}$/);
      expect(item.preco.usd, chave).toBeGreaterThan(0);
    }
  });

  it("a estimativa reporta a conferência MAIS ANTIGA entre as usadas", () => {
    // É a mais antiga que define o quanto o número inteiro é confiável.
    const estimativa = estimarGasto([
      { servico: "byteplus-seedream", quantidade: 1 },
      { servico: "kie-veo", quantidade: 1 },
    ]);
    expect(estimativa.conferidoEm).toBe("2026-09");
  });
});

describe("entrada quebrada não impede a pessoa de ver o preço", () => {
  it("quantidade inválida conta como zero, e o resto continua sendo somado", () => {
    const estimativa = estimarGasto([
      { servico: "byteplus-seedream", quantidade: Number.NaN },
      { servico: "byteplus-seedream", quantidade: -5 },
      { servico: "byteplus-seedream", quantidade: 3 },
    ]);
    expect(estimativa.totalUsd).toBe(0.09);
    expect(Number.isNaN(estimativa.totalUsd)).toBe(false);
  });
});

describe("o teto de orçamento", () => {
  it("acusa quando passa", () => {
    const caro = estimarGasto([{ servico: "kie-veo", quantidade: 60 }]);
    expect(passaDoTeto(caro, 2)).toBe(true);
    expect(passaDoTeto(caro, 100)).toBe(false);
  });

  it("TETO AUSENTE É SEM TETO — e não teto zero, que travaria tudo", () => {
    // Um limite que ninguém pediu é pior do que limite nenhum.
    const qualquer = estimarGasto([{ servico: "byteplus-seedream", quantidade: 1 }]);
    expect(passaDoTeto(qualquer, undefined)).toBe(false);
    expect(passaDoTeto(qualquer, null)).toBe(false);
    expect(passaDoTeto(qualquer, 0)).toBe(false);
    expect(passaDoTeto(qualquer, Number.NaN)).toBe(false);
    expect(passaDoTeto(qualquer, -1)).toBe(false);
  });
});

describe("servicoPorModelo e parseTetoUsd", () => {
  it("mapeia modelos conhecidos para chaves de PRECOS e mantém desconhecidos sem US$0 falso", () => {
    expect(servicoPorModelo("veo3_fast")).toBe("kie-veo");
    expect(servicoPorModelo("seedance-1-5-pro")).toBe("byteplus-seedance");
    expect(servicoPorModelo("seedream-4-5")).toBe("byteplus-seedream");
    expect(servicoPorModelo("nano-banana-pro")).toBe("kie-imagem");
    expect(servicoPorModelo("gemini-omni-flash")).toBe("gemini-omni-flash");
  });

  it("interpreta teto digitado com ponto ou vírgula e ignora valores inválidos", () => {
    expect(parseTetoUsd("1,50")).toBe(1.5);
    expect(parseTetoUsd("2.5")).toBe(2.5);
    expect(parseTetoUsd("")).toBeNull();
    expect(parseTetoUsd("0")).toBeNull();
    expect(parseTetoUsd("-3")).toBeNull();
  });
});

