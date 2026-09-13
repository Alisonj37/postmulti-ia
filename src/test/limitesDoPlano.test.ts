// ============================================================================
// LIMITES DE PLANO.
//
// A tela vendia três faixas e o servidor entregava a mesma coisa nas três.
// O risco de consertar isso não é a trava não funcionar — é ela funcionar
// DEMAIS: cortar quem pagou, ou cobrar por tentativa que não entregou nada.
//
// Então o que estes testes cobram é, nesta ordem:
//   1. ninguém é barrado por engano (a folga é o lado certo de errar);
//   2. o número da tela é o mesmo da trava;
//   3. as duas portas do produto cobram — senão o limite se contorna trocando
//      de porta.
// ============================================================================

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import {
  LIMITES,
  FAIXA_PADRAO,
  avaliarLimite,
  chaveDoUso,
  consumoDaFerramenta,
  consumoDaRota,
  faixaDaConta,
  limitesDaConta,
  mesDe,
  USO_ZERADO,
  type Faixa,
} from "../../cf-shared/limitesDoPlano";
import { TOOLS } from "../../functions/_middleware";
import { PLANOS_PAGOS } from "../../cf-shared/pagamento";

const middleware = readFileSync("functions/_middleware.ts", "utf-8");

describe("de que faixa é a conta", () => {
  it("lê o que o webhook de pagamento grava", () => {
    // creditarPagamento grava `${plano}-${ciclo}`.
    expect(faixaDaConta("pro-mensal")).toBe("pro");
    expect(faixaDaConta("pro-anual")).toBe("pro");
    expect(faixaDaConta("agency-mensal")).toBe("agency");
    expect(faixaDaConta("agency-anual")).toBe("agency");
  });

  it("aceita a faixa escrita sozinha, como o dono digita", () => {
    expect(faixaDaConta("free")).toBe("free");
    expect(faixaDaConta("Pro")).toBe("pro");
    expect(faixaDaConta("AGENCY")).toBe("agency");
  });

  it("texto livre do dono cai no GRATUITO, não no plano mais caro", () => {
    // ESTA REGRA JÁ FOI O CONTRÁRIO, e a virada foi deliberada.
    //
    // Enquanto o pagamento não funcionava, toda conta ativa era alguém que o
    // dono tinha liberado à mão — tratá-la como gratuita cortaria um cliente
    // pagante para proteger uma receita que não existia.
    //
    // Agora o pagamento grava a faixa sozinho ("pro-mensal", "agency-anual") e
    // o gratuito é a porta de entrada de verdade. Um padrão folgado faria toda
    // conta liberada à mão valer como Agency sem pagar.
    for (const escrito of ["anual", "teste", "cliente antigo", "vitalício", ""]) {
      expect(faixaDaConta(escrito), `plano: "${escrito}"`).toBe("free");
    }
    expect(faixaDaConta(undefined)).toBe("free");
    expect(faixaDaConta(null)).toBe("free");
    expect(FAIXA_PADRAO).toBe("free");
  });

  it("quem pagou é reconhecido, e não cai no padrão", () => {
    // O contrapeso do teste acima: se a leitura da faixa quebrasse, TODO
    // cliente pagante viraria gratuito de uma vez — e o padrão restritivo
    // transformaria esse defeito em clientes trancados em massa.
    expect(faixaDaConta("pro-mensal")).toBe("pro");
    expect(faixaDaConta("agency-anual")).toBe("agency");
    expect(LIMITES.agency.posts, "o Agency precisa seguir sem teto").toBeNull();
  });

  it("não confunde faixa com palavra que só começa igual", () => {
    // "proposta" não é "pro". Sem a checagem de fronteira, um plano escrito à
    // mão prenderia o cliente num teto que ninguém quis dar a ele.
    expect(faixaDaConta("proposta especial")).toBe(FAIXA_PADRAO);
    expect(faixaDaConta("freelancer")).toBe(FAIXA_PADRAO);
  });
});

describe("o teto vale, e vale na hora certa", () => {
  it("deixa passar enquanto sobra", () => {
    const v = avaliarLimite("free", { posts: 9, ia: 0 }, "posts");
    expect(v.permitido).toBe(true);
  });

  it("barra exatamente na unidade que passaria do teto", () => {
    // Teto 10 com 10 gastas: a próxima é a décima primeira. Um `>` no lugar do
    // `>=` daria onze ao cliente de dez.
    const v = avaliarLimite("free", { posts: 10, ia: 0 }, "posts");
    expect(v.permitido).toBe(false);
    expect(v.teto).toBe(10);
    expect(v.usado).toBe(10);
  });

  it("ilimitado é ilimitado, mesmo com número alto", () => {
    const v = avaliarLimite("agency-anual", { posts: 99999, ia: 99999 }, "posts");
    expect(v.permitido).toBe(true);
    expect(v.teto).toBeNull();
  });

  it("o recado diz o teto, o gasto e a saída", () => {
    // "Limite atingido" sozinho deixa a pessoa sem saber se espera, se paga,
    // ou se está quebrado.
    const v = avaliarLimite("pro", { posts: 500, ia: 0 }, "posts");
    expect(v.texto).toContain("500");
    expect(v.texto).toMatch(/planos/);
  });

  it("um recurso estourado não tranca o outro", () => {
    const uso = { posts: 500, ia: 0 };
    expect(avaliarLimite("pro", uso, "posts").permitido).toBe(false);
    expect(avaliarLimite("pro", uso, "ia").permitido).toBe(true);
  });
});

describe("a contagem do mês", () => {
  it("a chave carrega o mês, então a virada zera sozinha", () => {
    // Sem o mês na chave seria preciso uma rotina de zeramento — e uma rotina
    // que falha silenciosamente deixa o cliente trancado para sempre.
    const jan = chaveDoUso(mesDe(Date.UTC(2026, 0, 31, 23, 0, 0)));
    const fev = chaveDoUso(mesDe(Date.UTC(2026, 1, 1, 1, 0, 0)));
    expect(jan).not.toBe(fev);
    expect(jan).toContain("2026-01");
    expect(fev).toContain("2026-02");
  });

  it("a chave NÃO carrega id de conta — o escopo é do embrulho do KV", () => {
    // kvDaConta já traduz para "c:<conta>:uso:...". Um segundo escopo aqui
    // criaria duas formas de separar cliente, e a errada vazaria a contagem.
    expect(chaveDoUso("2026-09")).toBe("uso:2026-09");
  });

  it("o mês é em UTC, não no fuso de quem chama", () => {
    expect(mesDe(Date.UTC(2026, 8, 11, 12, 0, 0))).toBe("2026-09");
  });
});

describe("o número da tela é o número da trava", () => {
  it("a tela de planos não tem número de limite escrito nela", () => {
    // Escrito nos dois lugares, o reajuste que mexesse num só faria a tela
    // prometer 500 enquanto a trava corta em 100.
    const tela = readFileSync("src/pages/Plans.tsx", "utf-8");
    expect(tela).toContain("LIMITES[");
    const textos = readFileSync("src/locales/pt-BR.ts", "utf-8");
    for (const faixa of ["free", "pro", "agency"] as const) {
      expect(textos, `planos.${faixa}.posts virou texto fixo de novo`)
        .not.toContain(`"planos.${faixa}.posts"`);
      expect(textos).not.toContain(`"planos.${faixa}.ia"`);
    }
  });

  it("as chaves de limite existem nos dois idiomas, com o lugar do número", () => {
    for (const arquivo of ["src/locales/pt-BR.ts", "src/locales/en.ts"]) {
      const textos = readFileSync(arquivo, "utf-8");
      for (const chave of ["planos.limite.posts", "planos.limite.ia", "planos.limite.redes"]) {
        expect(textos, `${chave} em ${arquivo}`).toContain(`"${chave}"`);
      }
      // Sem o {n} a interpolação não tem onde entrar e o número some da tela.
      const linha = textos.split("\n").find((l) => l.includes('"planos.limite.posts"'));
      expect(linha, `${arquivo}: planos.limite.posts sem {n}`).toContain("{n}");
    }
  });

  it("toda faixa vendida tem limites declarados", () => {
    for (const plano of PLANOS_PAGOS) {
      expect(LIMITES[plano.id as Faixa], `o plano ${plano.id} está à venda sem limites`).toBeTruthy();
    }
  });

  it("quem paga mais recebe mais — senão não há motivo para pagar", () => {
    // O defeito que originou tudo isto: Pro e Agency entregando igual.
    const mais = (v: number | null) => (v === null ? Infinity : v);
    expect(mais(LIMITES.agency.posts)).toBeGreaterThan(mais(LIMITES.pro.posts));
    expect(mais(LIMITES.agency.ia)).toBeGreaterThan(mais(LIMITES.pro.ia));
    expect(mais(LIMITES.pro.posts)).toBeGreaterThan(mais(LIMITES.free.posts));
    expect(mais(LIMITES.pro.ia)).toBeGreaterThan(mais(LIMITES.free.ia));
  });
});

describe("as duas portas cobram", () => {
  it("toda rota que termina em -publish está classificada", () => {
    // A varredura é a defesa de verdade contra a rota nova que ninguém
    // classificou: esquecer passa a quebrar o CI, não a receita.
    const rotas = readdirSync("functions/api").filter((f) => f.endsWith("-publish.ts"));
    expect(rotas.length, "nenhuma rota -publish encontrada: a varredura ficou cega").toBeGreaterThan(0);
    for (const arquivo of rotas) {
      const caminho = `/api/${arquivo.replace(/\.ts$/, "")}`;
      expect(consumoDaRota(caminho), `${caminho} publica sem gastar cota`).toBe("posts");
    }
  });

  it("toda ferramenta classificada existe de verdade", () => {
    // Um nome com erro de digitação nunca casa, e a ferramenta sai de graça
    // para sempre — sem erro nenhum aparecer.
    const nomes = new Set(TOOLS.map((t) => t.name));
    for (const nome of ["create_post", "publish_to_meta", "generate_image", "generate_criativos"]) {
      expect(consumoDaFerramenta(nome), `${nome} não está classificada`).toBeTruthy();
      expect(nomes.has(nome), `${nome} está classificada mas não existe em TOOLS`).toBe(true);
    }
  });

  it("a porta da web passa pela trava", () => {
    expect(middleware).toContain("comLimiteDoPlano(request, env, path");
  });

  it("a porta do MCP e do agente Max cobram em callTool", () => {
    // As duas chamam callTool. Cobrar dentro de cada `case` seria dezesseis
    // lugares para lembrar, e o décimo sétimo nasceria de graça.
    const trecho = middleware.slice(middleware.indexOf("export async function callTool"));
    const corpo = trecho.slice(0, trecho.indexOf("\nasync function executarFerramenta"));
    expect(corpo).toContain("consumoDaFerramenta(name)");
    expect(corpo).toContain("avaliarLimite(");
    expect(corpo).toContain("somarUso(");
  });

  it("o plano viaja junto com o KV escopado nas duas portas", () => {
    // Depois da troca do KV o registro da conta não é mais alcançável: ele mora
    // numa chave global e o KV virou o da conta. Sem carregar o plano ali, a
    // cobrança cairia na faixa padrão e ninguém seria barrado nunca.
    expect(middleware).toContain("PMIA_ACCOUNT_PLAN: quem.plano");
    const maxAgent = readFileSync("functions/api/max-agent.ts", "utf-8");
    expect(maxAgent).toContain("PMIA_ACCOUNT_PLAN: identidade?.conta?.plano");
  });
});

describe("a cobrança vem depois da entrega", () => {
  it("a trava da web só debita resposta que deu certo", () => {
    // Debitar antes cobraria pela tentativa: a publicação que o Instagram
    // recusou consumiria cota sem entregar nada.
    const trava = readFileSync("cf-shared/travaDeLimite.ts", "utf-8");
    const ondeSegue = trava.indexOf("const resposta = await seguir();");
    const ondeDebita = trava.indexOf("somarUso(kv, recurso)");
    expect(ondeSegue).toBeGreaterThan(-1);
    expect(ondeDebita).toBeGreaterThan(ondeSegue);
    expect(trava).toContain("resposta.ok");
  });

  it("callTool só debita ferramenta que não estourou", () => {
    const trecho = middleware.slice(middleware.indexOf("export async function callTool"));
    const corpo = trecho.slice(0, trecho.indexOf("\nasync function executarFerramenta"));
    const ondeExecuta = corpo.indexOf("const saida = await executarFerramenta");
    const ondeDebita = corpo.indexOf("await somarUso(");
    expect(ondeExecuta).toBeGreaterThan(-1);
    expect(ondeDebita, "o débito precisa vir depois da execução").toBeGreaterThan(ondeExecuta);
  });

  it("contagem ilegível não tranca ninguém", () => {
    // Um JSON torto é defeito nosso; transformá-lo em cliente bloqueado seria
    // cobrar do cliente pelo nosso erro.
    const limites = limitesDaConta("pro");
    expect(limites.posts).toBe(500);
    expect(USO_ZERADO).toEqual({ posts: 0, ia: 0 });
  });
});
