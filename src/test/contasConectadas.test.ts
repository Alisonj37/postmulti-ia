// ============================================================================
// QUANTAS CONTAS CADA PLANO CONECTA.
//
// O combinado foi "quatro contas: uma do Instagram, uma do Facebook, uma do
// YouTube e uma do TikTok". Duas armadilhas moram aqui:
//
//   • um teto de QUATRO NO TOTAL entregaria outra coisa — quatro TikToks, ou
//     quatro Metas, e o gratuito viraria agência;
//   • Instagram e Facebook são UMA conexão Meta, e contá-los como duas
//     cortaria pela metade o que foi combinado.
// ============================================================================

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import {
  CHAVE_DO_PROVEDOR,
  CONEXOES_POR_FAIXA,
  PROVEDORES,
  avaliarConexao,
  recusaDeConexao,
  conexoesDaConta,
  type Provedor,
} from "../../cf-shared/contasConectadas";

describe("o que o gratuito conecta", () => {
  it("uma conta por provedor, não quatro no total", () => {
    // Quatro no total deixaria conectar quatro TikToks e virar agência de graça.
    expect(CONEXOES_POR_FAIXA.free.porProvedor).toBe(1);
  });

  it("uma conexão Meta basta, porque ela já traz Instagram E Facebook", () => {
    // Uma conta Meta carrega pageId (a Página) e igUserId (o Instagram) na
    // mesma entrada. Exigir duas cortaria o combinado pela metade.
    expect(avaliarConexao("free", "meta", 0).permitido).toBe(true);
    expect(avaliarConexao("free", "youtube", 0).permitido).toBe(true);
    expect(avaliarConexao("free", "tiktok", 0).permitido).toBe(true);
  });

  it("a segunda conta do mesmo provedor é recusada", () => {
    const v = avaliarConexao("free", "tiktok", 1);
    expect(v.permitido).toBe(false);
    expect(v.motivo).toBe("teto-do-provedor");
    expect(v.texto).toMatch(/plano/i);
  });

  it("LinkedIn e WordPress ficam fora do gratuito", () => {
    for (const provedor of ["linkedin", "wordpress"] as Provedor[]) {
      const v = avaliarConexao("free", provedor, 0);
      expect(v.permitido, `${provedor} não deveria entrar no gratuito`).toBe(false);
      expect(v.motivo).toBe("provedor-fora-do-plano");
    }
  });

  it("o recado diz como sair da recusa", () => {
    // "Limite atingido" sozinho deixa a pessoa sem saber o que fazer.
    expect(avaliarConexao("free", "tiktok", 1).texto).toMatch(/plano/i);
    expect(avaliarConexao("free", "linkedin", 0).texto).toMatch(/plano/i);
  });
});

describe("regravar não gasta uma vaga", () => {
  it("corrigir o token de uma conta que já existe passa", () => {
    // Sem isto o cliente do gratuito ficaria preso na primeira conexão e não
    // conseguiria nem consertar um token vencido — um beco sem saída.
    const v = avaliarConexao("free", "tiktok", 1, { substituindo: true });
    expect(v.permitido).toBe(true);
  });

  it("mas regravar não abre provedor que o plano não tem", () => {
    // Senão bastaria mandar um id qualquer para furar a tranca.
    const v = avaliarConexao("free", "linkedin", 0, { substituindo: true });
    expect(v.permitido).toBe(false);
    expect(v.motivo).toBe("provedor-fora-do-plano");
  });
});

describe("os planos pagos", () => {
  it("Pro e Agency conectam quantas quiserem, de qualquer provedor", () => {
    for (const plano of ["pro-mensal", "agency-anual"]) {
      expect(conexoesDaConta(plano).porProvedor, plano).toBeNull();
      expect(conexoesDaConta(plano).provedores, plano).toBeNull();
      for (const provedor of PROVEDORES) {
        expect(avaliarConexao(plano, provedor, 99).permitido, `${plano} / ${provedor}`).toBe(true);
      }
    }
  });

  it("conta sem plano reconhecido é tratada como gratuita", () => {
    expect(avaliarConexao("teste", "linkedin", 0).permitido).toBe(false);
    expect(avaliarConexao(undefined, "tiktok", 1).permitido).toBe(false);
  });
});

describe("a tranca está ligada em todas as rotas de conexão", () => {
  it("toda rota *-accounts chama a recusa antes de gravar", () => {
    // A varredura é a defesa contra a quinta rota, que nasceria sem tranca
    // porque destravado é o estado que funciona e ninguém repara.
    const rotas = readdirSync("functions/api").filter((f) => f.endsWith("-accounts.ts"));
    expect(rotas.length, "nenhuma rota -accounts: a varredura ficou cega").toBeGreaterThan(0);

    for (const arquivo of rotas) {
      const fonte = readFileSync(`functions/api/${arquivo}`, "utf-8");
      expect(fonte, `${arquivo} grava conta sem consultar o plano`).toContain("recusaDeConexao(");
      const ondeRecusa = fonte.indexOf("recusaDeConexao(");
      const ondeGrava = fonte.indexOf("writeList(");
      expect(ondeRecusa, `${arquivo}: a tranca precisa vir ANTES de gravar`).toBeLessThan(ondeGrava);
    }
  });

  it("cada provedor aponta para a chave certa do KV", () => {
    // Chave errada contaria a lista de outro provedor — e o teto valeria para
    // a rede errada, silenciosamente.
    expect(CHAVE_DO_PROVEDOR.meta).toBe("meta_accounts");
    expect(CHAVE_DO_PROVEDOR.youtube).toBe("youtube_accounts");
    expect(CHAVE_DO_PROVEDOR.tiktok).toBe("tiktok_accounts");
    expect(CHAVE_DO_PROVEDOR.linkedin).toBe("linkedin_accounts");
  });

  it("o dono nunca é trancado — e a regra vem de planoEfetivo", () => {
    // Antes esta porta tinha o seu próprio `if (dono)`, e por isso ficou de
    // fora quando a tranca passou a se desligar sem dono configurável: o
    // cliente conectava pela tela e era barrado aqui.
    const fonte = readFileSync("cf-shared/contasConectadas.ts", "utf-8");
    expect(fonte).toContain("planoEfetivo(identidade)");
    expect(fonte, "voltou a decidir por conta própria").not.toContain("identidade.conta.plano");
  });

  it("sem dono configurável, conectar deixa de ser limitado", () => {
    // O par do teste acima, do lado do comportamento.
    const semDono = { conta: { plano: "free" }, dono: false, donoConfigurado: false };
    expect(recusaDeConexao(semDono, "linkedin", 0, false), "LinkedIn deveria abrir").toBeNull();
    expect(recusaDeConexao(semDono, "tiktok", 5, false), "o teto não deveria valer").toBeNull();
  });

  it("MAS com dono configurável ela volta a valer", () => {
    const comDono = { conta: { plano: "free" }, dono: false, donoConfigurado: true };
    expect(recusaDeConexao(comDono, "linkedin", 0, false)).not.toBeNull();
    expect(recusaDeConexao(comDono, "tiktok", 1, false)).not.toBeNull();
  });
});

describe("toda rota que publica respeita o teto", () => {
  it("confere ANTES e cobra DEPOIS, em todas elas", () => {
    // A contagem mora nas rotas porque só elas sabem o destino. Isso reabre o
    // risco da "rota cinquenta e um": a varredura é o que fecha.
    const rotas = readdirSync("functions/api").filter((f) => f.endsWith("-publish.ts"));
    expect(rotas.length, "nenhuma rota -publish: a varredura ficou cega").toBeGreaterThan(0);

    for (const arquivo of rotas) {
      const fonte = readFileSync(`functions/api/${arquivo}`, "utf-8");
      expect(fonte, `${arquivo} publica sem conferir o teto`).toContain("recusaDePublicacao(");
      expect(fonte, `${arquivo} publica sem cobrar`).toContain("contarPublicacao(");

      const ondeConfere = fonte.indexOf("await recusaDePublicacao(");
      const ondeCobra = fonte.indexOf("await contarPublicacao(");
      expect(ondeConfere, `${arquivo}: conferir precisa vir antes de cobrar`).toBeLessThan(ondeCobra);
    }
  });

  it("o Meta cobra só os destinos que a rede aceitou", () => {
    // `targets` diz para onde foi TENTADO; `results` diz o que deu certo.
    // Cobrar pelos alvos tentados cobraria pela recusa do Instagram.
    const fonte = readFileSync("functions/api/meta-publish.ts", "utf-8");
    expect(fonte).toContain("contarPublicacao(kv, identidade, Object.keys(results)");
  });
});
