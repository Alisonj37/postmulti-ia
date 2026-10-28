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
import { limitesDaConta } from "../../cf-shared/limitesDoPlano";
import { readFileSync } from "node:fs";
import {
  RECURSOS_POR_FAIXA,
  RECURSO_DA_TELA,
  SO_DO_AGENCY,
  faixaQueAbre,
  planoEfetivo,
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
    expect(middleware).toContain("ferramentasDoPlano(env.PMIA_ACCOUNT_PLAN, env.HERMES_KEY_SCOPES, env.HERMES_KEY_CATEGORIES)");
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
  // ESTE BLOCO NASCEU DE UM DEFEITO REAL.
  //
  // A isenção do dono estava repetida em cinco lugares, cada um com o seu
  // `if (dono)`. DOIS ESQUECERAM — a contagem de IA e o MCP — e, com a faixa
  // padrão sendo o gratuito, o próprio dono do produto foi barrado ao tentar
  // publicar, sem nenhuma forma de descobrir o porquê.
  //
  // A correção foi tirar a decisão dos cinco lugares e pôr numa função só.
  // Estes testes cobram a função, e que ninguém volte a decidir por fora.

  it("planoEfetivo devolve um plano SEM TETO para o dono", () => {
    expect(planoEfetivo({ conta: { plano: "free" }, dono: true })).toBe("agency");
    expect(planoEfetivo({ conta: { plano: undefined }, dono: true })).toBe("agency");
  });

  it("e o dono alcança tudo, inclusive o que é só do Agency", () => {
    const plano = planoEfetivo({ conta: { plano: "free" }, dono: true });
    for (const recurso of SO_DO_AGENCY) {
      expect(podeUsar(plano, recurso), `o dono precisa alcançar ${recurso}`).toBe(true);
    }
  });

  it("mas cliente comum com o MESMO plano continua trancado", () => {
    // O contrapeso: se a isenção vazasse para quem não é dono, não haveria
    // tranca nenhuma.
    const plano = planoEfetivo({ conta: { plano: "free" }, dono: false });
    expect(plano).toBe("free");
    expect(podeUsar(plano, "contentStudio")).toBe(false);
  });

  it("sem conta é sem teto — e não a faixa padrão", () => {
    // Este teste já exigiu `undefined` aqui, e era esse `undefined` o defeito:
    // ele seguia para `faixaDaConta`, que traduz vazio para FAIXA_PADRAO, e
    // "não há conta nenhuma" virava "conta gratuita" sem ninguém decidir isso.
    // O dono entrando pelo token mestre do MCP levava 15 de 15 publicações.
    for (const identidade of [null, { conta: null, dono: false }]) {
      const plano = planoEfetivo(identidade);
      expect(limitesDaConta(plano).posts, "sem conta não se conta publicação").toBeNull();
      expect(podeUsar(plano, "contentStudio")).toBe(true);
    }
  });

  it("a trava do servidor lê o plano por planoEfetivo, e não por conta.plano", () => {
    // Ler `conta.plano` direto é o caminho de volta para a isenção pela
    // metade: funciona na tranca de recurso e esquece na contagem.
    const trava = readFileSync("cf-shared/travaDeLimite.ts", "utf-8");
    expect(trava).toContain("planoEfetivo(identidade)");
    expect(trava, "voltou a ler o plano sem passar pelo dono").not.toContain("identidade.conta.plano");
  });

  it("a porta do MCP também isenta o dono", () => {
    // Sem isto ele seria barrado pelo próprio produto ao usar o assistente.
    // O guarda cobra a FUNÇÃO, não a expressão: montar a isenção à mão aqui foi
    // o que deixou o MCP para trás quando a regra do dono não configurável
    // chegou.
    const middleware = readFileSync("functions/_middleware.ts", "utf-8");
    expect(middleware).toContain("planoEfetivo({");
    expect(middleware).toContain("dono: ehDono(conta, env)");
  });

  it("a tela deixa o dono passar", () => {
    const rota = readFileSync("src/components/ProtectedRoute.tsx", "utf-8");
    expect(rota).toContain("!conta.dono");
  });
});

describe("TODA porta lê o plano pela mesma função", () => {
  // ESTE GUARDA NASCEU DE ERRAR TRÊS VEZES O MESMO JEITO.
  //
  // O produto tem três portas: a tela, as rotas e as ferramentas (MCP e agente
  // Max). Cada regra nova sobre o plano — a isenção do dono, e depois o
  // desligamento quando não há dono configurável — foi aplicada numa porta e
  // esquecida noutra. O sintoma era sempre o mesmo: o cliente passava por um
  // caminho e era barrado pelo outro, sem explicação.
  //
  // A varredura abaixo não confere UMA regra: confere que ninguém leia o plano
  // por fora de `planoEfetivo`. Regra nova passa a chegar nas três de graça.

  it("nenhum arquivo do servidor lê conta.plano por fora de planoEfetivo", () => {
    const arquivos = [
      "functions/_middleware.ts",
      "functions/api/max-agent.ts",
      "cf-shared/travaDeLimite.ts",
      "cf-shared/contasConectadas.ts",
    ];
    const culpados: string[] = [];
    for (const arquivo of arquivos) {
      const fonte = readFileSync(arquivo, "utf-8")
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/^\s*\/\/.*$/gm, " ");
      // `planoEfetivo` é a única leitura legítima, e ela recebe o objeto
      // inteiro — não `identidade.conta.plano`.
      if (/identidade[?.]*\.conta[?.]*\.plano/.test(fonte)) culpados.push(arquivo);
    }
    expect(culpados, `lê o plano por fora de planoEfetivo: ${culpados.join(", ")}`).toEqual([]);
  });

  it("PMIA_ACCOUNT_PLAN só é preenchido por planoEfetivo", () => {
    // É o campo que carrega o plano até as ferramentas. Preenchê-lo com o
    // valor cru é o caminho exato pelo qual o MCP ficou para trás duas vezes.
    for (const arquivo of ["functions/_middleware.ts", "functions/api/max-agent.ts"]) {
      const fonte = readFileSync(arquivo, "utf-8");
      const atribuicoes = [...fonte.matchAll(/PMIA_ACCOUNT_PLAN:\s*([^,\n}]+)/g)].map((m) => m[1].trim());
      for (const valor of atribuicoes) {
        expect(
          valor,
          `${arquivo}: PMIA_ACCOUNT_PLAN recebe "${valor}" em vez de planoEfetivo(...)`,
        ).toMatch(/planoEfetivo\(|quem\.plano/);
      }
    }
  });

  it("e o `quem.plano` do MCP também sai de planoEfetivo", () => {
    // `quem.plano` é aceito acima porque vem de authorizeMcp — que precisa,
    // ele próprio, usar a função.
    const middleware = readFileSync("functions/_middleware.ts", "utf-8");
    const trecho = middleware.slice(middleware.indexOf("async function authorizeMcp"));
    const corpo = trecho.slice(0, trecho.indexOf("\n// Accept either"));
    expect(corpo).toContain("planoEfetivo({");
    expect(corpo, "voltou a montar o plano à mão").not.toMatch(/plano = ehDono\([^)]*\) \? undefined/);
  });
});

describe("sem dono configurável, a tranca não vale para ninguém", () => {
  // O ESTADO QUE ORIGINOU ISTO:
  //
  // `ehDono` depende de PMIA_DONO_EMAIL. Faltando essa variável, `dono` é falso
  // para TODO MUNDO — e com a faixa padrão no gratuito, quem administra o
  // produto fica trancado para fora dele, sem porta de volta por dentro.
  //
  // A tranca nesse estado não protege receita: não há dono para cobrar, e ela
  // só quebra o produto. Uma restrição cujo mecanismo de isenção não existe não
  // tem chão para se apoiar.

  it("conta comum passa a alcançar tudo quando não há dono configurado", () => {
    const plano = planoEfetivo({ conta: { plano: "free" }, dono: false, donoConfigurado: false });
    expect(plano).toBe("agency");
    for (const recurso of SO_DO_AGENCY) {
      expect(podeUsar(plano, recurso), `${recurso} deveria abrir sem dono configurado`).toBe(true);
    }
  });

  it("MAS com dono configurado a tranca volta a valer", () => {
    // O contrapeso. Sem ele, bastaria a variável sumir para a receita vazar
    // em silêncio — e é justamente por isso que /api/status avisa.
    const plano = planoEfetivo({ conta: { plano: "free" }, dono: false, donoConfigurado: true });
    expect(plano).toBe("free");
    expect(podeUsar(plano, "contentStudio")).toBe(false);
  });

  it("a identidade carrega se o dono é reconhecível", () => {
    const acesso = readFileSync("cf-shared/acesso.ts", "utf-8");
    expect(acesso).toContain("donoConfigurado");
    expect(acesso).toContain('Boolean((env.PMIA_DONO_EMAIL || "").trim())');
  });

  it("e o estado é ANUNCIADO, para não virar permanente", () => {
    // Ficar folgado em silêncio é como a receita vaza. O painel de status diz
    // que os limites estão desligados enquanto a variável faltar.
    const status = readFileSync("functions/api/status.ts", "utf-8");
    expect(status).toContain("PMIA_DONO_EMAIL");
    expect(status).toMatch(/DESLIGADOS|desligados/);
    expect(status).toContain("checkDono(env)");
  });
});

describe("quem bate na tranca consegue descobrir o porquê", () => {
  it("a tela de recurso trancado diz em QUE plano a conta está", () => {
    // Sem isso, bater na tranca é um mistério: a pessoa não sabe se o problema
    // é o plano dela, a conta errada, ou o produto quebrado. Foi o que faltou
    // quando o próprio dono foi barrado.
    const tela = readFileSync("src/components/RecursoTrancado.tsx", "utf-8");
    expect(tela).toContain("trancado.planoAtual");
    expect(tela).toContain("useContaContext");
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
      "/exclusao-de-dados", "/contato", "/faq", "/planos", "/redefinir-senha",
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
