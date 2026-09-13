// ============================================================================
// E-MAIL PARA O CLIENTE.
//
// O risco aqui não é o e-mail não sair — é ele SAIR ERRADO de um jeito que
// custa dinheiro:
//
//   • uma falha de envio derrubando o crédito de um pagamento;
//   • o mesmo aviso repetindo todo dia até virar spam;
//   • o aviso calado para sempre por uma falha momentânea;
//   • "renove antes de perder o acesso" para quem já perdeu.
//
// É isso que estes testes cobram.
// ============================================================================

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { emailPlausivel, enviarEmail } from "../../cf-shared/email";
import { emailDeCompraConfirmada, emailDeVencimentoProximo, dataBR } from "../../cf-shared/emailsDoCliente";
import {
  avaliarAviso,
  chaveDoAviso,
  DIAS_DE_ANTECEDENCIA,
  type ContaParaAvisar,
} from "../../cf-shared/avisoDeVencimento";

const DIA = 24 * 60 * 60;
const AGORA = 1_800_000_000;

const ativa = (extra: Partial<ContaParaAvisar> = {}): ContaParaAvisar => ({
  id: "c1",
  nome: "Alison",
  email: "cliente@exemplo.com",
  estado: "ativa",
  expiraEm: AGORA + 2 * DIA,
  ...extra,
});

describe("o envio nunca derruba quem o chamou", () => {
  it("sem chave configurada, devolve motivo em vez de lançar", async () => {
    const r = await enviarEmail({}, { para: "a@b.com", assunto: "x", html: "x", texto: "x" });
    expect(r.enviado).toBe(false);
    expect(r).toMatchObject({ motivo: "sem-chave" });
  });

  it("sem remetente verificado, também não lança", async () => {
    const r = await enviarEmail({ RESEND_API_KEY: "re_x" }, { para: "a@b.com", assunto: "x", html: "x", texto: "x" });
    expect(r).toMatchObject({ enviado: false, motivo: "sem-remetente" });
  });

  it("destinatário sem cara de e-mail é recusado antes de gastar chamada", async () => {
    const env = { RESEND_API_KEY: "re_x", EMAIL_REMETENTE: "PostMulti <oi@d.com>" };
    for (const ruim of ["", "sem-arroba", "a@b", "@b.com"]) {
      const r = await enviarEmail(env, { para: ruim, assunto: "x", html: "x", texto: "x" });
      expect(r, `entrada: "${ruim}"`).toMatchObject({ enviado: false, motivo: "sem-destinatario" });
    }
  });

  it("falha de rede vira resultado, não exceção", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new Error("rede caiu"))) as typeof fetch;
    try {
      const r = await enviarEmail(
        { RESEND_API_KEY: "re_x", EMAIL_REMETENTE: "PostMulti <oi@d.com>" },
        { para: "a@b.com", assunto: "x", html: "x", texto: "x" },
      );
      expect(r).toMatchObject({ enviado: false, motivo: "erro" });
    } finally {
      globalThis.fetch = original;
    }
  });

  it("o crédito do pagamento não é desfeito por causa do recibo", () => {
    // O recibo sai DEPOIS de creditar e DEPOIS da marca de idempotência. Se
    // virasse exceção, o provedor reenviaria e o reenvio seria recusado como
    // repetido: cliente com acesso, painel do provedor vermelho para sempre.
    const fonte = readFileSync("cf-shared/pagamentoApi.ts", "utf-8");
    const trecho = fonte.slice(fonte.indexOf("export async function creditarPagamento"));
    const corpo = trecho.slice(0, trecho.indexOf("\nexport "));
    const ondeCredita = corpo.indexOf("liberarConta(");
    const ondeMarca = corpo.indexOf("marcarPagamentoCreditado(");
    const ondeEnvia = corpo.indexOf("enviarEmail(");
    expect(ondeCredita).toBeGreaterThan(-1);
    expect(ondeMarca).toBeGreaterThan(ondeCredita);
    expect(ondeEnvia, "o recibo precisa sair depois de creditar e marcar").toBeGreaterThan(ondeMarca);
  });
});

describe("quando avisar que vai vencer", () => {
  it("avisa dentro da antecedência", () => {
    const v = avaliarAviso(ativa({ expiraEm: AGORA + 2 * DIA }), AGORA);
    expect(v.avisar).toBe(true);
  });

  it("não avisa cedo demais", () => {
    const v = avaliarAviso(ativa({ expiraEm: AGORA + (DIAS_DE_ANTECEDENCIA + 5) * DIA }), AGORA);
    expect(v).toMatchObject({ avisar: false, motivo: "ainda-cedo" });
  });

  it("NÃO avisa quem já venceu", () => {
    // O texto diz "renove antes de perder o acesso". Mandar isso para quem já
    // perdeu é errado de um jeito que o cliente percebe na hora.
    const v = avaliarAviso(ativa({ expiraEm: AGORA - DIA }), AGORA);
    expect(v).toMatchObject({ avisar: false, motivo: "ja-venceu" });
  });

  it("não avisa conta suspensa nem aguardando", () => {
    for (const estado of ["suspensa", "aguardando"]) {
      const v = avaliarAviso(ativa({ estado }), AGORA);
      expect(v, `estado: ${estado}`).toMatchObject({ avisar: false, motivo: "nao-ativa" });
    }
  });

  it("conta sem vencimento não entra na conversa", () => {
    expect(avaliarAviso(ativa({ expiraEm: undefined }), AGORA)).toMatchObject({ motivo: "sem-vencimento" });
    expect(avaliarAviso(ativa({ expiraEm: 0 }), AGORA)).toMatchObject({ motivo: "sem-vencimento" });
  });

  it("arredonda os dias para CIMA", () => {
    // Faltando 1,2 dias o cliente lê "2 dias", que é verdade. Para baixo diria
    // "1 dia" de um prazo que ainda tem mais que isso.
    const v = avaliarAviso(ativa({ expiraEm: AGORA + DIA + 5 * 60 * 60 }), AGORA);
    expect(v).toMatchObject({ avisar: true, diasRestantes: 2 });
  });

  it("nunca diz zero dia", () => {
    const v = avaliarAviso(ativa({ expiraEm: AGORA + 60 }), AGORA);
    expect(v).toMatchObject({ avisar: true, diasRestantes: 1 });
  });
});

describe("o aviso não repete e não some", () => {
  it("a trava é a data de vencimento, então renovar libera o próximo aviso", () => {
    // Chave fixa por conta calaria o aviso para sempre depois do primeiro.
    const ciclo1 = chaveDoAviso("c1", AGORA + 2 * DIA);
    const ciclo2 = chaveDoAviso("c1", AGORA + 32 * DIA);
    expect(ciclo1).not.toBe(ciclo2);
  });

  it("contas diferentes não compartilham a trava", () => {
    expect(chaveDoAviso("c1", 100)).not.toBe(chaveDoAviso("c2", 100));
  });

  it("a marca só é gravada quando o e-mail SAIU", () => {
    // Marcar mesmo na falha faria uma indisponibilidade momentânea do Resend
    // calar o aviso do ciclo inteiro — e o cliente venceria sem ser avisado.
    const fonte = readFileSync("cf-shared/avisoDeVencimento.ts", "utf-8");
    expect(fonte).toContain("if (envio.enviado)");
    const ondeCondicao = fonte.indexOf("if (envio.enviado)");
    const ondeMarca = fonte.indexOf("marcarAvisado(kv, conta.id, expiraEm)");
    expect(ondeMarca).toBeGreaterThan(ondeCondicao);
  });

  it("a passada não derruba o gatilho que a hospeda", () => {
    // Ela roda junto com as automações de conteúdo dos clientes.
    const fonte = readFileSync("cf-shared/avisoDeVencimento.ts", "utf-8");
    expect(fonte).toContain("} catch {");
    const worker = readFileSync("workers/content-automation/src/index.ts", "utf-8");
    expect(worker).toContain("varrerEAvisar(env.PMIA_KV, env)");
  });
});

describe("o que o cliente lê", () => {
  it("o recibo diz o plano e ATÉ QUANDO vale", () => {
    // "quando vence?" é a pergunta que volta ao suporte quando falta isso.
    const m = emailDeCompraConfirmada({
      nome: "Alison", plano: "Pro", ciclo: "mensal", dias: 30,
      expiraEm: AGORA + 30 * DIA, appUrl: "https://app.exemplo.com",
    });
    expect(m.assunto).toContain("Pro");
    expect(m.html).toContain("Pro");
    expect(m.html).toContain(dataBR(AGORA + 30 * DIA));
    expect(m.texto).toContain(dataBR(AGORA + 30 * DIA));
  });

  it("o aviso traz o prazo no ASSUNTO, que é o que faz abrir hoje", () => {
    const m = emailDeVencimentoProximo({
      nome: "Alison", diasRestantes: 3, expiraEm: AGORA + 3 * DIA,
      appUrl: "https://app.exemplo.com", urlDosPlanos: "https://app.exemplo.com/planos",
    });
    expect(m.assunto).toMatch(/3 dias/);
    expect(m.html).toContain("https://app.exemplo.com/planos");
  });

  it("faltando um dia, fala 'amanhã' e não '1 dias'", () => {
    const m = emailDeVencimentoProximo({
      nome: "A", diasRestantes: 1, expiraEm: AGORA + DIA,
      appUrl: "u", urlDosPlanos: "u/planos",
    });
    expect(m.assunto).toContain("amanhã");
    expect(m.assunto).not.toContain("1 dias");
  });

  it("toda mensagem tem versão em texto puro", () => {
    // Sem ela o filtro de spam pontua pior, e o e-mail que importa não chega.
    const compra = emailDeCompraConfirmada({
      nome: "A", plano: "Pro", ciclo: "mensal", dias: 30, expiraEm: AGORA, appUrl: "u",
    });
    const venc = emailDeVencimentoProximo({
      nome: "A", diasRestantes: 2, expiraEm: AGORA, appUrl: "u", urlDosPlanos: "u/p",
    });
    for (const m of [compra, venc]) {
      expect(m.texto.length).toBeGreaterThan(40);
      expect(m.texto, "o texto puro não pode ser HTML").not.toContain("<div");
    }
  });

  it("o HTML não usa o que cliente de e-mail não entende", () => {
    // Gmail corta <style> do topo; Outlook renderiza com o motor do Word.
    // Flexbox e grid não existem nesse mundo.
    const m = emailDeCompraConfirmada({
      nome: "A", plano: "Pro", ciclo: "mensal", dias: 30, expiraEm: AGORA, appUrl: "u",
    });
    expect(m.html).not.toContain("<style");
    expect(m.html).not.toContain("display:flex");
    expect(m.html).not.toContain("display:grid");
  });
});

describe("emailPlausivel", () => {
  it("aceita endereço comum", () => {
    expect(emailPlausivel("alison@exemplo.com.br")).toBe(true);
  });
  it("recusa o que não tem cara de endereço", () => {
    for (const ruim of ["", " ", "a", "a@b", "a b@c.com", null, undefined]) {
      expect(emailPlausivel(ruim), `entrada: ${String(ruim)}`).toBe(false);
    }
  });
});
