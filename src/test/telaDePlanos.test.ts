// ============================================================================
// A TELA DE PLANOS NÃO PODE PROMETER O QUE O SERVIDOR BLOQUEIA.
//
// Ela já prometeu: o card do gratuito anunciava "Analytics básico" enquanto o
// analytics tinha virado recurso do Pro. O cliente entrava, clicava, e batia
// numa tranca do que acabara de ler que tinha.
//
// É o pior tipo de defeito de produto: não parece limite, parece defeito — e
// quem acha que está quebrado não compra, pede reembolso.
//
// A defesa é a tela SAIR da mesma tabela que tranca, e estes testes cobram que
// ela continue saindo.
// ============================================================================

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  RECURSOS_POR_FAIXA,
  faixaAnterior,
  recursosQueAFaixaAdiciona,
  type RecursoDoPlano,
} from "../../cf-shared/recursosDoPlano";
import { pt } from "../locales/pt-BR";

const tela = readFileSync("src/pages/Plans.tsx", "utf-8");

describe("a tela sai da mesma tabela que tranca", () => {
  it("lê RECURSOS_POR_FAIXA em vez de ter a lista escrita à mão", () => {
    expect(tela).toContain("recursosQueAFaixaAdiciona(");
    expect(tela).toContain("cf-shared/recursosDoPlano");
  });

  it("NENHUM CARD ANUNCIA RECURSO QUE A FAIXA NÃO TEM", () => {
    // ESTE é o teste que importa, e a primeira versão dele não pegava nada:
    // conferia só se a tela "mencionava" a tabela em algum lugar, o que
    // continuava verdade mesmo com uma linha escrita à mão de volta no card.
    //
    // Agora lê CADA card e cobra que todo recurso citado nele pertença à faixa
    // daquele card — que é exatamente o defeito que o cliente encontrou.
    for (const faixa of ["free", "pro", "agency"] as const) {
      const inicio = tela.indexOf(`id: "${faixa}"`);
      expect(inicio, `o card ${faixa} sumiu da tela`).toBeGreaterThan(-1);
      const fim = tela.indexOf("  },", tela.indexOf("features: [", inicio));
      const card = tela.slice(inicio, fim);

      const citados = [...card.matchAll(/"recurso\.([A-Za-z]+)"/g)].map((m) => m[1]);
      for (const recurso of citados) {
        expect(
          RECURSOS_POR_FAIXA[faixa] as readonly string[],
          `o card "${faixa}" anuncia "${recurso}", que essa faixa NÃO abre`,
        ).toContain(recurso);
      }
    }
  });

  it("não sobrou promessa escrita à mão por faixa", () => {
    // Eram estas que mentiam: "planos.free.analytics" dizia "Analytics básico"
    // num plano que não tem analytics nenhum.
    for (const morta of [
      "planos.free.analytics",
      "planos.pro.analytics",
      "planos.agency.analytics",
      "planos.free.agendamento",
    ]) {
      expect(tela, `${morta} voltou para a tela`).not.toContain(morta);
      expect(Object.keys(pt), `${morta} voltou para o dicionário`).not.toContain(morta);
    }
  });
});

describe("o que cada plano adiciona", () => {
  it("o gratuito mostra o que ele tem, e o que ele tem é pouco", () => {
    const seus = recursosQueAFaixaAdiciona("free");
    expect([...seus].sort()).toEqual([...RECURSOS_POR_FAIXA.free].sort());
    expect(seus).not.toContain("analytics");
    expect(seus).not.toContain("agenda");
  });

  it("o Pro adiciona o que o gratuito não tem — e nada que ele já tinha", () => {
    const novos = recursosQueAFaixaAdiciona("pro");
    expect(novos).toContain("agenda");
    expect(novos).toContain("analytics");
    expect(novos).toContain("hyperframes");
    // Repetir o que a faixa anterior já dava faria três colunas quase iguais,
    // e a diferença — a única coisa que a pessoa quer ver — some no meio.
    for (const jaTinha of RECURSOS_POR_FAIXA.free) {
      expect(novos, `${jaTinha} já vinha do gratuito`).not.toContain(jaTinha);
    }
  });

  it("o Agency adiciona exatamente o que ele vende", () => {
    const novos = [...recursosQueAFaixaAdiciona("agency")].sort();
    expect(novos).toEqual(["apiPropria", "contentStudio", "criativos", "inteligenciaViral"].sort());
  });

  it("nenhum recurso some entre uma faixa e a seguinte", () => {
    // Somando o que cada faixa adiciona tem que dar exatamente o que ela tem.
    for (const faixa of ["free", "pro", "agency"] as const) {
      const acumulado: RecursoDoPlano[] = [];
      let atual: typeof faixa | null = faixa;
      const pilha: (typeof faixa)[] = [];
      while (atual) {
        pilha.unshift(atual);
        atual = faixaAnterior(atual) as typeof faixa | null;
      }
      for (const f of pilha) acumulado.push(...recursosQueAFaixaAdiciona(f));
      expect([...acumulado].sort(), `a faixa ${faixa} perdeu ou ganhou recurso`).toEqual(
        [...RECURSOS_POR_FAIXA[faixa]].sort(),
      );
    }
  });
});

describe("a pessoa vê a diferença de relance", () => {
  it('o card diz "Tudo do X, e mais"', () => {
    // Sem isso são três colunas quase idênticas, e a diferença só aparece
    // comparando linha por linha.
    expect(tela).toContain('t("planos.tudoDo"');
    expect(pt["planos.tudoDo"]).toContain("{plano}");
  });

  it("o gratuito não diz isso, porque não há faixa anterior", () => {
    expect(faixaAnterior("free")).toBeNull();
  });

  it("todo recurso tem nome traduzido nos dois idiomas", () => {
    // Recurso sem nome apareceria como a chave crua no card de venda.
    const en = readFileSync("src/locales/en.ts", "utf-8");
    for (const recurso of Object.values(RECURSOS_POR_FAIXA).flat()) {
      const chave = `recurso.${recurso}`;
      expect(Object.keys(pt), `${chave} falta no português`).toContain(chave);
      expect(en, `${chave} falta no inglês`).toContain(`"${chave}"`);
    }
  });
});
