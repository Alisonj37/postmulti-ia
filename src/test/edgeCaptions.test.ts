import { describe, it, expect } from "vitest";
// Módulo do container: JavaScript puro, sem dependência, por isso a suíte do
// aplicativo consegue carregá-lo.
import { separarObjetosJson, lerMarcacoes, agruparLegendas } from "../../workers/hyperframes/container/edgeCaptions.mjs";

// O FORMATO ABAIXO NÃO FOI INVENTADO. Foi capturado do serviço real numa sonda
// que rodou no GitHub Actions, porque o ambiente de desenvolvimento bloqueia a
// saída para o servidor da Microsoft. É JSON impresso em várias linhas, com os
// objetos COLADOS um no outro — sem vírgula, sem quebra entre eles.
const REAL = `{
  "Metadata": [
    {
      "Type": "WordBoundary",
      "Data": {
        "Offset": 1000000,
        "Duration": 4875000,
        "text": {
          "Text": "Acordar",
          "Length": 7,
          "BoundaryType": "WordBoundary"
        }
      }
    }
  ]
}{
  "Metadata": [
    {
      "Type": "WordBoundary",
      "Data": {
        "Offset": 6000000,
        "Duration": 2500000,
        "text": {
          "Text": "mais",
          "Length": 4,
          "BoundaryType": "WordBoundary"
        }
      }
    }
  ]
}{
  "Metadata": [
    {
      "Type": "WordBoundary",
      "Data": {
        "Offset": 9000000,
        "Duration": 3000000,
        "text": {
          "Text": "cedo.",
          "Length": 5,
          "BoundaryType": "WordBoundary"
        }
      }
    }
  ]
}`;

describe("separarObjetosJson", () => {
  it("SEPARA OBJETOS COLADOS — quebrar por linha entregava fragmento", () => {
    // Foi este o erro que devolveu "zero palavras marcadas" e quase me fez
    // concluir que o serviço não tinha o recurso. JSON.parse de um fragmento
    // não avisa nada útil: só não acha nada.
    expect(separarObjetosJson(REAL)).toHaveLength(3);
  });

  it("chave dentro de texto não conta como abertura de objeto", () => {
    const bruto = '{"a":"tem { e } aqui dentro"}{"b":2}';
    expect(separarObjetosJson(bruto)).toEqual(['{"a":"tem { e } aqui dentro"}', '{"b":2}']);
  });

  it("aspas escapadas não encerram o texto cedo demais", () => {
    const bruto = '{"a":"aspa \\" e chave }"}{"b":1}';
    expect(separarObjetosJson(bruto)).toHaveLength(2);
  });

  it("lixo e resposta vazia não viram exceção", () => {
    expect(separarObjetosJson("")).toEqual([]);
    expect(separarObjetosJson("{ sem fechar")).toEqual([]);
  });
});

describe("lerMarcacoes", () => {
  it("converte de unidades de 100 ns para segundos", () => {
    // Offset 1000000 ticks = 0,1s. Errar esta escala por mil põe a legenda
    // inteira fora de sincronia — e ainda parece que funciona.
    const p = lerMarcacoes(REAL);
    expect(p[0]).toEqual({ palavra: "Acordar", inicio: 0.1, fim: expect.closeTo(0.5875, 4) });
    expect(p[1].inicio).toBe(0.6);
  });

  it("lê todas as palavras, na ordem falada", () => {
    expect(lerMarcacoes(REAL).map((p) => p.palavra)).toEqual(["Acordar", "mais", "cedo."]);
  });

  it("resposta ilegível devolve lista vazia em vez de estourar", () => {
    expect(lerMarcacoes("não é json")).toEqual([]);
    expect(lerMarcacoes("")).toEqual([]);
  });
});

describe("agruparLegendas", () => {
  const palavras = (...ps: string[]) => ps.map((palavra, i) => ({ palavra, inicio: i, fim: i + 0.9 }));

  it("QUEBRA NA PONTUAÇÃO — legenda não atravessa o fim da frase", () => {
    const blocos = agruparLegendas(palavras("Bom", "dia.", "Vamos", "começar"));
    expect(blocos[0].texto).toBe("Bom dia.");
    expect(blocos[1].texto).toBe("Vamos começar");
  });

  it("não deixa passar de quatro palavras: não cabe na tela de um celular", () => {
    const blocos = agruparLegendas(palavras("um", "dois", "três", "quatro", "cinco"));
    expect(blocos[0].texto.split(" ")).toHaveLength(4);
    expect(blocos[1].texto).toBe("cinco");
  });

  it("cada bloco carrega quando entra e quando sai", () => {
    const [bloco] = agruparLegendas(palavras("oi", "tudo", "bem?"));
    expect(bloco.inicio).toBe(0);
    expect(bloco.fim).toBe(2.9);
  });

  it("sem palavra nenhuma, nenhum bloco — e não um bloco vazio na tela", () => {
    expect(agruparLegendas([])).toEqual([]);
  });
});
