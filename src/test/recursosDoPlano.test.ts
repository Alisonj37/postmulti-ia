// ============================================================================
// RECURSO POR PLANO.
//
// Volume é uma coisa, recurso é outra. A primeira versão só limitava volume, e
// o cliente abria o aplicativo e via tudo — a diferença entre Pro e Agency só
// apareceria para quem publicasse quinhentas vezes num mês, que é ninguém.
//
// O que estes testes cobram:
//   1. o desenho das três faixas é o que foi combinado;
//   2. a tranca vale nas TRÊS portas — tela, rota e MCP;
//   3. tela nova não nasce sem dono.
// ============================================================================

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  RECURSOS_POR_FAIXA,
  RECURSO_DA_TELA,
  SO_DO_AGENCY,
  faixaQueAbre,
  podeUsar,
  recadoDeRecursoTrancado,
  recursoDaFerramenta,
  recursoDaRota,
  recursoDaTela,
  type RecursoDoPlano,
} from "../../cf-shared/recursosDoPlano";
import { TOOLS } from "../../functions/_middleware";

const middleware = readFileSync("functions/_middleware.ts", "utf-8");

describe("o desenho das três faixas", () => {
  it("o gratuito alcança painel, criar post, contas e configurações — e mais nada", () => {
    // Contas e configurações entram porque sem elas o gratuito não cadastra as
    // chaves de API nem conecta nada: um gratuito que não deixa experimentar
    // não converte ninguém.
    expect([...RECURSOS_POR_FAIXA.free].sort()).toEqual(
      ["contas", "configuracoes", "criarPost", "painel"].sort(),
    );
  });

  it("o Pro NÃO alcança o que o Agency vende", () => {
    for (const recurso of SO_DO_AGENCY) {
      expect(podeUsar("pro-mensal", recurso), `o Pro não pode ter ${recurso}`).toBe(false);
      expect(podeUsar("agency-anual", recurso), `o Agency precisa ter ${recurso}`).toBe(true);
    }
  });

  it("Content Studio, Criativos, Viral e a API própria são do Agency", () => {
    expect([...SO_DO_AGENCY].sort()).toEqual(
      ["apiPropria", "contentStudio", "criativos", "inteligenciaViral"].sort(),
    );
  });

  it("o Pro alcança o resto — senão não valeria o preço", () => {
    for (const recurso of ["agenda", "analytics", "hyperframes", "video", "mcp", "automacoes"] as RecursoDoPlano[]) {
      expect(podeUsar("pro-mensal", recurso), `o Pro precisa ter ${recurso}`).toBe(true);
      expect(podeUsar("free", recurso), `o gratuito não pode ter ${recurso}`).toBe(false);
    }
  });

  it("o Agency alcança tudo que existe", () => {
    for (const recurso of Object.values(RECURSO_DA_TELA)) {
      expect(podeUsar("agency-mensal", recurso), `o Agency precisa ter ${recurso}`).toBe(true);
    }
  });

  it("conta sem plano reconhecido é tratada como gratuita", () => {
    // O par do padrão restritivo: quem o dono liberou escrevendo "teste" vê o
    // gratuito, e para soltar é só escrever "pro" ou "agency".
    expect(podeUsar("teste", "hyperframes")).toBe(false);
    expect(podeUsar(undefined, "contentStudio")).toBe(false);
    expect(podeUsar("teste", "painel"), "mas o painel continua aberto").toBe(true);
  });
});

describe("a tranca vale nas três portas", () => {
  it("as telas do Agency estão classificadas", () => {
    expect(recursoDaTela("/estudio")).toBe("contentStudio");
    expect(recursoDaTela("/criativos")).toBe("criativos");
    expect(recursoDaTela("/inteligencia-viral")).toBe("inteligenciaViral");
  });

  it("a ROTA também tranca, não só a tela", () => {
    // Trancar só a tela não tranca nada: quem souber o endereço chama direto.
    expect(recursoDaRota("/api/analisar-produto")).toBe("criativos");
    expect(recursoDaRota("/api/viral-intelligence")).toBe("inteligenciaViral");
    expect(recursoDaRota("/api/content-batches")).toBe("contentStudio");
  });

  it("o MCP também tranca — senão se contorna trocando de porta", () => {
    for (const nome of ["generate_criativos", "create_article", "generate_viral_script"]) {
      const recurso = recursoDaFerramenta(nome);
      expect(recurso, `${nome} não está classificada`).toBeTruthy();
      expect(podeUsar("pro-mensal", recurso!), `o Pro não pode chamar ${nome}`).toBe(false);
    }
  });

  it("toda ferramenta trancada existe de verdade", () => {
    // Um nome com erro de digitação nunca casa, e a ferramenta fica aberta para
    // sempre — sem erro nenhum aparecer.
    const nomes = new Set(TOOLS.map((t) => t.name));
    for (const nome of ["generate_criativos", "get_criativos_job", "create_article", "publish_article", "analyze_viral_opportunity"]) {
      expect(nomes.has(nome), `${nome} está classificada mas não existe em TOOLS`).toBe(true);
    }
  });

  it("a lista do MCP sai filtrada pelo plano", () => {
    // Mostrar ferramenta trancada faria o assistente tentar, tomar erro, e
    // provavelmente tentar de novo de outro jeito.
    expect(middleware).toContain("ferramentasDoPlano(env.PMIA_ACCOUNT_PLAN)");
  });

  it("o executor tranca ANTES de contar volume", () => {
    // Não adianta contar quantas vezes o Pro pode gerar criativos se ele não
    // deveria alcançar o Robô de porta nenhuma.
    const trecho = middleware.slice(middleware.indexOf("export async function callTool"));
    const corpo = trecho.slice(0, trecho.indexOf("\nasync function executarFerramenta"));
    const ondeTranca = corpo.indexOf("recursoDaFerramenta(name)");
    const ondeConta = corpo.indexOf("consumoDaFerramenta(name)");
    expect(ondeTranca).toBeGreaterThan(-1);
    expect(ondeTranca).toBeLessThan(ondeConta);
  });

  it("a tela usa a MESMA tabela do servidor", () => {
    // Duas listas sairiam de sincronia, e a pior direção é a tela liberar o que
    // o servidor tranca: o cliente clica, a página abre, e cada chamada dá 403.
    const rota = readFileSync("src/components/ProtectedRoute.tsx", "utf-8");
    expect(rota).toContain("recursoDaTela(pathname)");
    expect(rota).toContain("cf-shared/recursosDoPlano");
  });
});

describe("o dono nunca é trancado", () => {
  it("a tela deixa o dono passar", () => {
    const rota = readFileSync("src/components/ProtectedRoute.tsx", "utf-8");
    expect(rota).toContain("!conta.dono");
  });

  it("a rota deixa o dono passar", () => {
    const trava = readFileSync("cf-shared/travaDeLimite.ts", "utf-8");
    expect(trava).toContain("!identidade.dono");
  });
});

describe("toda tela do aplicativo tem dono", () => {
  it("nenhuma tela de recurso ficou sem classificação", () => {
    // A varredura é a defesa contra a tela nova que ninguém classificou:
    // esquecer passa a quebrar o CI, não a receita.
    const app = readFileSync("src/App.tsx", "utf-8");
    const rotas = [...app.matchAll(/path="(\/[^"]*)"/g)].map((m) => m[1]);

    // Estas ficam abertas de propósito e a lista é explícita, não um padrão de
    // nome: entrar aqui por acidente abriria um recurso pago.
    const abertas = new Set([
      "/", "/login", "/sobre", "/privacidade", "/termos", "/cookies",
      "/exclusao-de-dados", "/contato", "/faq", "/planos",
      "/status", "/clientes", "*",
    ]);

    const orfas = rotas.filter((r) => !abertas.has(r) && !recursoDaTela(r));
    expect(orfas, `telas sem recurso declarado: ${orfas.join(", ")}`).toEqual([]);
  });
});

describe("o recado diz o que comprar", () => {
  it("nomeia o plano que abre, não só 'indisponível'", () => {
    // "Não disponível no seu plano" deixa a pessoa sem saber o que comprar — e
    // quem não sabe o que comprar não compra.
    const recado = recadoDeRecursoTrancado("contentStudio");
    expect(recado).toContain("Agency");
    expect(recado).toContain("/planos");
  });

  it("faixaQueAbre aponta a mais barata que serve", () => {
    expect(faixaQueAbre("painel")).toBe("free");
    expect(faixaQueAbre("hyperframes")).toBe("pro");
    expect(faixaQueAbre("criativos")).toBe("agency");
  });
});
