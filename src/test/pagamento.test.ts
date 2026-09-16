import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  CAMINHO_DOS_PLANOS,
  PLANOS_PAGOS,
  assinaturaMercadoPagoConfere,
  assinaturaStripeConfere,
  chaveDoPagamento,
  diasDoCiclo,
  ehCiclo,
  iguaisEmTempoConstante,
  lerReferenciaDaCompra,
  marcarPagamentoCreditado,
  pagamentoJaCreditado,
  planoPago,
  referenciaDaCompra,
} from "../../cf-shared/pagamento";

// O que estes testes protegem é dinheiro e acesso. Duas falhas aqui não dão
// erro na tela nem quebram teste nenhum: dão acesso de graça para quem
// descobrir a rota, e ano de brinde para quem pagou um mês.

const te = new TextEncoder();

/** O HMAC que o provedor calcularia, para o teste montar um aviso legítimo. */
async function hmac(segredo: string, mensagem: string): Promise<string> {
  const chave = await crypto.subtle.importKey("raw", te.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bits = await crypto.subtle.sign("HMAC", chave, te.encode(mensagem));
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

describe("o catálogo de planos", () => {
  it("tem preço nos dois ciclos e nas duas moedas", () => {
    for (const plano of PLANOS_PAGOS) {
      for (const ciclo of ["mensal", "anual"] as const) {
        expect(plano.precoBRL[ciclo], `${plano.id} ${ciclo} BRL`).toBeGreaterThan(0);
        expect(plano.precoUSD[ciclo], `${plano.id} ${ciclo} USD`).toBeGreaterThan(0);
      }
    }
  });

  it("O ANUAL É MAIS BARATO QUE DOZE MESES — senão ninguém assina o anual", () => {
    for (const plano of PLANOS_PAGOS) {
      expect(plano.precoBRL.anual, `${plano.id} BRL`).toBeLessThan(plano.precoBRL.mensal * 12);
      expect(plano.precoUSD.anual, `${plano.id} USD`).toBeLessThan(plano.precoUSD.mensal * 12);
    }
  });

  it("o plano gratuito NÃO está à venda", () => {
    // Um "free" no catálogo de cobrança viraria uma cobrança de zero real, que
    // o provedor recusa — e o cliente veria um erro em vez do plano dele.
    expect(planoPago("free")).toBeNull();
  });

  it("plano desconhecido não vira compra", () => {
    expect(planoPago("enterprise")).toBeNull();
    expect(planoPago("")).toBeNull();
  });

  it("aceita o id com espaço e caixa diferente, que é como a tela às vezes manda", () => {
    expect(planoPago(" PRO ")?.id).toBe("pro");
  });

  it("anual são 365 dias e mensal 30", () => {
    expect(diasDoCiclo("anual")).toBe(365);
    expect(diasDoCiclo("mensal")).toBe(30);
  });

  it("ehCiclo recusa qualquer coisa fora dos dois", () => {
    expect(ehCiclo("anual")).toBe(true);
    expect(ehCiclo("semanal")).toBe(false);
    expect(ehCiclo(undefined)).toBe(false);
  });
});

describe("para onde o cliente volta depois de pagar", () => {
  // ESTE TESTE EXISTE POR UM DEFEITO REAL. A primeira versão mandava o cliente
  // de volta para "/plans", que não é uma rota deste aplicativo — a rota é
  // "/planos". Quem pagasse cairia num "página não encontrada" logo depois de
  // passar o cartão, e os testes de unidade não pegariam nunca: eles conferiam
  // a URL que o código escreveu contra a URL que o próprio código escreveu.
  const app = readFileSync("src/App.tsx", "utf-8");

  it("O CAMINHO DE VOLTA É UMA ROTA QUE EXISTE DE VERDADE", () => {
    expect(app, `App.tsx não declara a rota ${CAMINHO_DOS_PLANOS}`).toContain(`path="${CAMINHO_DOS_PLANOS}"`);
  });

  it("e a tela de bloqueio leva até ela — senão a rota liberada não serve de nada", () => {
    // Abrir a rota de pagamento no servidor foi necessário e insuficiente: quem
    // está bloqueado vê a tela de bloqueio NO LUGAR de todas as rotas. Sem um
    // botão ali, o cliente com plano vencido não tem por onde pagar.
    const bloqueio = readFileSync("src/components/AcessoBloqueado.tsx", "utf-8");
    expect(bloqueio).toContain("CAMINHO_DOS_PLANOS");
  });

  it("e o guarda das rotas deixa ela passar mesmo com a conta bloqueada", () => {
    const guarda = readFileSync("src/components/ProtectedRoute.tsx", "utf-8");
    expect(guarda).toContain("CAMINHO_DOS_PLANOS");
  });
});

describe("a referência que viaja com o pagamento", () => {
  it("vai e volta inteira", () => {
    const pedido = { contaId: "8f1c2b3d-0000-4444-8888-aaaabbbbcccc", plano: "pro", ciclo: "anual" as const };
    expect(lerReferenciaDaCompra(referenciaDaCompra(pedido))).toEqual(pedido);
  });

  it("REFERÊNCIA ESTRANHA NÃO CREDITA NADA", () => {
    // Uma referência de outra integração na mesma conta do provedor, ou de um
    // sistema antigo, cairia aqui. Devolver null vira "não creditei" — o lado
    // seguro para errar, contra dar dias para a conta errada.
    expect(lerReferenciaDaCompra("qualquer-coisa")).toBeNull();
    expect(lerReferenciaDaCompra("")).toBeNull();
    expect(lerReferenciaDaCompra(null)).toBeNull();
    expect(lerReferenciaDaCompra("a|b|c|d")).toBeNull();
  });

  it("recusa plano que não existe e ciclo que não existe", () => {
    expect(lerReferenciaDaCompra("conta-1|enterprise|anual")).toBeNull();
    expect(lerReferenciaDaCompra("conta-1|pro|semanal")).toBeNull();
  });

  it("recusa referência sem conta", () => {
    expect(lerReferenciaDaCompra("|pro|anual")).toBeNull();
  });
});

describe("a assinatura do Stripe", () => {
  const SEGREDO = "whsec_teste_do_projeto";
  const CORPO = '{"id":"evt_1","type":"invoice.paid"}';
  const AGORA = 1_800_000_000;

  it("aceita um aviso legítimo", async () => {
    const assinatura = await hmac(SEGREDO, `${AGORA}.${CORPO}`);
    expect(await assinaturaStripeConfere(CORPO, `t=${AGORA},v1=${assinatura}`, SEGREDO, AGORA)).toBe(true);
  });

  it("RECUSA UM AVISO FORJADO — é a única coisa entre a rota pública e o acesso de graça", async () => {
    const assinatura = await hmac("outro-segredo", `${AGORA}.${CORPO}`);
    expect(await assinaturaStripeConfere(CORPO, `t=${AGORA},v1=${assinatura}`, SEGREDO, AGORA)).toBe(false);
  });

  it("RECUSA CORPO TROCADO com assinatura de outro corpo", async () => {
    // O caso real: alguém captura um aviso legítimo e troca o valor pago.
    const assinatura = await hmac(SEGREDO, `${AGORA}.${CORPO}`);
    const adulterado = '{"id":"evt_1","type":"invoice.paid","hackeado":true}';
    expect(await assinaturaStripeConfere(adulterado, `t=${AGORA},v1=${assinatura}`, SEGREDO, AGORA)).toBe(false);
  });

  it("RECUSA AVISO VELHO, mesmo assinado de verdade", async () => {
    // Sem isto, um aviso legítimo capturado hoje seria reenviado daqui a um mês
    // para ganhar mais um ano.
    const assinatura = await hmac(SEGREDO, `${AGORA}.${CORPO}`);
    const muitoDepois = AGORA + 60 * 60;
    expect(await assinaturaStripeConfere(CORPO, `t=${AGORA},v1=${assinatura}`, SEGREDO, muitoDepois)).toBe(false);
  });

  it("aguenta o relógio do servidor alguns segundos adiantado", async () => {
    const assinatura = await hmac(SEGREDO, `${AGORA}.${CORPO}`);
    expect(await assinaturaStripeConfere(CORPO, `t=${AGORA},v1=${assinatura}`, SEGREDO, AGORA + 30)).toBe(true);
  });

  it("aceita quando há DOIS v1 no cabeçalho — é o que acontece ao trocar o segredo", async () => {
    const velha = await hmac("segredo-antigo", `${AGORA}.${CORPO}`);
    const nova = await hmac(SEGREDO, `${AGORA}.${CORPO}`);
    const cabecalho = `t=${AGORA},v1=${velha},v1=${nova}`;
    expect(await assinaturaStripeConfere(CORPO, cabecalho, SEGREDO, AGORA)).toBe(true);
  });

  it("sem cabeçalho, sem corpo ou sem segredo configurado, recusa", async () => {
    expect(await assinaturaStripeConfere(CORPO, "", SEGREDO, AGORA)).toBe(false);
    expect(await assinaturaStripeConfere("", "t=1,v1=x", SEGREDO, AGORA)).toBe(false);
    // Segredo vazio é instalação sem webhook configurado: recusar é o certo,
    // porque aceitar seria abrir a rota para qualquer um.
    expect(await assinaturaStripeConfere(CORPO, `t=${AGORA},v1=abc`, "", AGORA)).toBe(false);
  });

  it("cabeçalho sem t ou sem v1 não passa", async () => {
    expect(await assinaturaStripeConfere(CORPO, "v1=abc", SEGREDO, AGORA)).toBe(false);
    expect(await assinaturaStripeConfere(CORPO, `t=${AGORA}`, SEGREDO, AGORA)).toBe(false);
    expect(await assinaturaStripeConfere(CORPO, "t=nao-e-numero,v1=abc", SEGREDO, AGORA)).toBe(false);
  });
});

describe("a assinatura do Mercado Pago", () => {
  const SEGREDO = "segredo_do_webhook_mp";
  const AGORA = 1_800_000_000;
  const REQ = "d2f4a1b0-1111-2222-3333-444455556666";

  async function cabecalhoLegitimo(dataId: string, ts = AGORA, segredo = SEGREDO) {
    const id = /[a-zA-Z]/.test(dataId) ? dataId.toLowerCase() : dataId;
    const v1 = await hmac(segredo, `id:${id};request-id:${REQ};ts:${ts};`);
    return `ts=${ts},v1=${v1}`;
  }

  it("aceita um aviso legítimo", async () => {
    const cabecalho = await cabecalhoLegitimo("123456789");
    expect(
      await assinaturaMercadoPagoConfere({ dataId: "123456789", requestId: REQ, cabecalho, segredo: SEGREDO }, AGORA),
    ).toBe(true);
  });

  it("ID COM LETRA ENTRA EM MINÚSCULAS — senão a assinatura falha só em alguns pagamentos", async () => {
    // O pior tipo de defeito: funciona no teste com id numérico e quebra em
    // produção quando cai um id alfanumérico.
    const cabecalho = await cabecalhoLegitimo("AbC123");
    expect(
      await assinaturaMercadoPagoConfere({ dataId: "AbC123", requestId: REQ, cabecalho, segredo: SEGREDO }, AGORA),
    ).toBe(true);
  });

  it("RECUSA AVISO FORJADO", async () => {
    const cabecalho = await cabecalhoLegitimo("123456789", AGORA, "segredo-errado");
    expect(
      await assinaturaMercadoPagoConfere({ dataId: "123456789", requestId: REQ, cabecalho, segredo: SEGREDO }, AGORA),
    ).toBe(false);
  });

  it("RECUSA ID TROCADO com assinatura de outro pagamento", async () => {
    // O ataque óbvio: pegar um aviso legítimo e apontar para outro pagamento.
    const cabecalho = await cabecalhoLegitimo("123456789");
    expect(
      await assinaturaMercadoPagoConfere({ dataId: "987654321", requestId: REQ, cabecalho, segredo: SEGREDO }, AGORA),
    ).toBe(false);
  });

  it("RECUSA x-request-id trocado", async () => {
    const cabecalho = await cabecalhoLegitimo("123456789");
    expect(
      await assinaturaMercadoPagoConfere(
        { dataId: "123456789", requestId: "outro-request-id", cabecalho, segredo: SEGREDO },
        AGORA,
      ),
    ).toBe(false);
  });

  it("RECUSA AVISO VELHO", async () => {
    const cabecalho = await cabecalhoLegitimo("123456789");
    expect(
      await assinaturaMercadoPagoConfere(
        { dataId: "123456789", requestId: REQ, cabecalho, segredo: SEGREDO },
        AGORA + 60 * 60,
      ),
    ).toBe(false);
  });

  it("sem id, sem cabeçalho ou sem segredo, recusa", async () => {
    const cabecalho = await cabecalhoLegitimo("123456789");
    expect(await assinaturaMercadoPagoConfere({ dataId: "", requestId: REQ, cabecalho, segredo: SEGREDO }, AGORA)).toBe(false);
    expect(await assinaturaMercadoPagoConfere({ dataId: "1", requestId: REQ, cabecalho: "", segredo: SEGREDO }, AGORA)).toBe(false);
    expect(await assinaturaMercadoPagoConfere({ dataId: "1", requestId: REQ, cabecalho, segredo: "" }, AGORA)).toBe(false);
  });
});

describe("a trava de crédito duplicado", () => {
  function kvFalso() {
    const dados = new Map<string, string>();
    return {
      dados,
      get: async (k: string) => dados.get(k) ?? null,
      put: async (k: string, v: string) => void dados.set(k, v),
    };
  }

  it("UM PAGAMENTO SÓ CREDITA UMA VEZ", async () => {
    // Os dois provedores REENVIAM o mesmo aviso — o Mercado Pago manda várias
    // notificações do mesmo pagamento, o Stripe repete até receber 2xx. Sem
    // isto, quem pagou um ano ganharia cinco, e ninguém reclamaria.
    const kv = kvFalso();
    expect(await pagamentoJaCreditado(kv, "stripe", "in_123")).toBe(false);
    await marcarPagamentoCreditado(kv, "stripe", "in_123", { contaId: "c1" });
    expect(await pagamentoJaCreditado(kv, "stripe", "in_123")).toBe(true);
  });

  it("provedores diferentes não se atropelam com o mesmo número", async () => {
    const kv = kvFalso();
    await marcarPagamentoCreditado(kv, "stripe", "1");
    expect(await pagamentoJaCreditado(kv, "mercadopago", "1")).toBe(false);
  });

  it("a marca guarda de quem foi o pagamento, para o dono conseguir conferir depois", async () => {
    const kv = kvFalso();
    await marcarPagamentoCreditado(kv, "mercadopago", "999", { contaId: "c9", plano: "pro" });
    const guardado = JSON.parse(kv.dados.get(chaveDoPagamento("mercadopago", "999"))!);
    expect(guardado.contaId).toBe("c9");
    expect(guardado.plano).toBe("pro");
    expect(guardado.creditadoEm).toBeGreaterThan(0);
  });

  it("sem KV, não trava nem quebra", async () => {
    expect(await pagamentoJaCreditado(undefined, "stripe", "in_1")).toBe(false);
    await expect(marcarPagamentoCreditado(undefined, "stripe", "in_1")).resolves.toBeUndefined();
  });

  it("a marca expira, para o acervo não crescer sem fim", async () => {
    const put = vi.fn().mockResolvedValue(undefined);
    await marcarPagamentoCreditado({ get: async () => null, put }, "stripe", "in_1");
    expect(put.mock.calls[0][2]).toEqual({ expirationTtl: 60 * 24 * 60 * 60 });
  });
});

describe("comparação em tempo constante", () => {
  it("compara certo", () => {
    expect(iguaisEmTempoConstante("abc", "abc")).toBe(true);
    expect(iguaisEmTempoConstante("abc", "abd")).toBe(false);
    expect(iguaisEmTempoConstante("abc", "abcd")).toBe(false);
  });
});
