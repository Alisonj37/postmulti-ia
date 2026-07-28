import { describe, it, expect } from "vitest";
import {
  extractVariables,
  extractHardcodedImages,
  inspectTemplateSource,
} from "../../cf-shared/markupgoInspect";

describe("extractVariables", () => {
  it("acha variáveis simples e de três chaves", () => {
    expect(extractVariables("<h1>{{title}}</h1><p>{{{body}}}</p>")).toEqual(["body", "title"]);
  });

  it("aceita espaços em volta do nome", () => {
    expect(extractVariables("{{  subtitle  }}")).toEqual(["subtitle"]);
  });

  it("descarta helpers de bloco mas guarda o nome usado neles", () => {
    const vars = extractVariables("{{#if imagem}}<img src='{{imagem}}'>{{/if}}");
    expect(vars).toContain("imagem");
    expect(vars).not.toContain("if");
  });

  it("não repete nomes", () => {
    expect(extractVariables("{{title}} {{title}} {{title}}")).toEqual(["title"]);
  });

  it("devolve lista vazia num template sem variáveis", () => {
    expect(extractVariables("<div>texto fixo</div>")).toEqual([]);
  });
});

describe("extractHardcodedImages", () => {
  it("acha imagem fixa em src e em url() do CSS", () => {
    const html = `<img src="https://cdn.x/academia.jpg"><div style="background:url('https://cdn.x/bg.png')">`;
    expect(extractHardcodedImages(html)).toEqual([
      "https://cdn.x/academia.jpg",
      "https://cdn.x/bg.png",
    ]);
  });

  it("não conta um src que é variável — é justamente o caso que funciona", () => {
    expect(extractHardcodedImages(`<img src="{{image}}">`)).toEqual([]);
  });

  it("ignora caminhos relativos, que não são URL de imagem hospedada", () => {
    expect(extractHardcodedImages(`<img src="./local.png">`)).toEqual([]);
  });

  it("corta URLs data: gigantes para não estourar a resposta", () => {
    const huge = `<img src="data:image/png;base64,${"A".repeat(500)}">`;
    const [found] = extractHardcodedImages(huge);
    expect(found.length).toBeLessThanOrEqual(201);
    expect(found.endsWith("…")).toBe(true);
  });
});

describe("inspectTemplateSource", () => {
  it("separa as variáveis que parecem imagem", () => {
    const r = inspectTemplateSource("id1", "{{title}}{{body}}{{imagem}}{{logo}}", []);
    expect(r.found).toBe(true);
    expect(r.imageVariables).toContain("imagem");
    expect(r.imageVariables).not.toContain("title");
  });

  it("aponta imagem fixa quando não há variável de imagem", () => {
    // É o diagnóstico decisivo: sem variável, nenhum nome que o app mande
    // resolve — o template precisa ser editado.
    const r = inspectTemplateSource("id1", `{{title}}<img src="https://cdn.x/academia.jpg">`, []);
    expect(r.imageVariables).toEqual([]);
    expect(r.hardcodedImages).toEqual(["https://cdn.x/academia.jpg"]);
  });
});
