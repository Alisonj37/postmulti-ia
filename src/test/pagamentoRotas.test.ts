import { describe, it, expect, vi, afterEach } from "vitest";
import { onRequest as criar } from "../../functions/api/pagamento/criar";
import { onRequest as webhookMercadoPago } from "../../functions/api/pagamento/mercadopago";
import { onRequest as webhookStripe } from "../../functions/api/pagamento/stripe";
import { onRequest as cadastrar } from "../../functions/api/cadastrar";
import { rotaSempreAberta } from "../../cf-shared/bloqueio";
import { avaliarConta, lerConta } from "../../cf-shared/contas";
import { referenciaDaCompra } from "../../cf-shared/pagamento";

// As rotas de pagamento. O que se protege aqui é o caminho inteiro do dinheiro:
// quem pode comprar, quanto é cobrado, e o que precisa ser verdade para uma
// conta ganhar dias.

const te = new TextEncoder();

async function hmac(segredo: string, mensagem: string): Promise<string> {
  const chave = await crypto.subtle.importKey("raw", te.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bits = await crypto.subtle.sign("HMAC", chave, te.encode(mensagem));
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function kvFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    get: async (k: string) => dados.get(k) ?? null,
    put: async (k: string, v: string) => void dados.set(k, v),
    delete: async (k: string) => void dados.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({
      keys: [...dados.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
    }),
  };
}

type Env = Parameters<typeof criar>[0]["env"];

/**
 * O KV de dentro do ambiente montado.
 *
 * Existe para o teste conferir a conta DEPOIS da rota mexer nela — é o único
 * jeito de provar que o pagamento virou dias de verdade, e não só uma resposta
 * bonita.
 */
const kvDe = (env: Env) => (env as unknown as { PMIA_KV: ReturnType<typeof kvFalso> }).PMIA_KV;

const ambiente = (extra: Record<string, unknown> = {}) =>
  ({
    APP_PASSWORD: "segredo-do-servidor",
    PMIA_CONTAS: "true",
    PMIA_DONO_EMAIL: "dono@postmulti.com.br",
    PMIA_KV: kvFalso(),
    MERCADOPAGO_ACCESS_TOKEN: "APP_USR-token-de-teste",
    STRIPE_SECRET_KEY: "sk_test_chave",
    STRIPE_PRECO_PRO_ANUAL: "price_pro_anual",
    STRIPE_PRECO_PRO_MENSAL: "price_pro_mensal",
    ...extra,
  }) as unknown as Env;

const post = (url: string, corpo: unknown, token?: string) =>
  new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(corpo),
  });

async function clienteNovo(env: Env, email = "cliente@x.com") {
  const r = await cadastrar({ request: post("https://app/api/cadastrar", { email, senha: "senha-do-cliente" }), env });
  return (await r.json()) as { token: string; conta: { id: string } };
}

afterEach(() => vi.unstubAllGlobals());

describe("a trava de plano e a rota de pagar", () => {
  it("PAGAR É COMO SE SAI DO BLOQUEIO — a rota não pode ser bloqueada", () => {
    // Se a trava pegasse aqui, a tela diria "seu plano venceu, renove" e o
    // botão de renovar responderia 403: o cliente sem como pagar, e o dono
    // perdendo a venda sem saber que ela existiu.
    expect(rotaSempreAberta("/api/pagamento/criar")).toBe(true);
  });

  it("e os avisos dos provedores também não, que chegam sem sessão nenhuma", () => {
    expect(rotaSempreAberta("/api/pagamento/mercadopago")).toBe(true);
    expect(rotaSempreAberta("/api/pagamento/stripe")).toBe(true);
  });

  it("mas isso não abriu o resto do aplicativo por acidente", () => {
    expect(rotaSempreAberta("/api/pagamento")).toBe(false);
    expect(rotaSempreAberta("/api/hyperframes-render")).toBe(false);
  });
});

describe("começar a compra", () => {
  it("sem sessão, ninguém compra", async () => {
    const r = await criar({ request: post("https://app/api/pagamento/criar", { plano: "pro" }), env: ambiente() });
    expect(r.status).toBe(401);
  });

  it("diz quais formas de pagamento existem nesta instalação", async () => {
    const env = ambiente();
    const { token } = await clienteNovo(env);
    const r = await criar({
      request: new Request("https://app/api/pagamento/criar", { headers: { authorization: `Bearer ${token}` } }),
      env,
    });
    expect((await r.json()).provedores.sort()).toEqual(["mercadopago", "stripe"]);
  });

  it("SÓ OFERECE O QUE ESTÁ CONFIGURADO — botão que leva a erro não converte", async () => {
    const env = ambiente({ MERCADOPAGO_ACCESS_TOKEN: "" });
    const { token } = await clienteNovo(env);
    const r = await criar({
      request: new Request("https://app/api/pagamento/criar", { headers: { authorization: `Bearer ${token}` } }),
      env,
    });
    expect((await r.json()).provedores).toEqual(["stripe"]);
  });

  it("recusa provedor que não está configurado, mesmo se a tela pedir", async () => {
    const env = ambiente({ MERCADOPAGO_ACCESS_TOKEN: "" });
    const { token } = await clienteNovo(env);
    const r = await criar({
      request: post("https://app/api/pagamento/criar", { plano: "pro", ciclo: "anual", provedor: "mercadopago" }, token),
      env,
    });
    expect(r.status).toBe(400);
  });

  it("recusa plano e ciclo inventados", async () => {
    const env = ambiente();
    const { token } = await clienteNovo(env);
    for (const corpo of [
      { plano: "enterprise", ciclo: "anual", provedor: "stripe" },
      { plano: "pro", ciclo: "semanal", provedor: "stripe" },
      { plano: "free", ciclo: "anual", provedor: "stripe" },
    ]) {
      const r = await criar({ request: post("https://app/api/pagamento/criar", corpo, token), env });
      expect(r.status, JSON.stringify(corpo)).toBe(400);
    }
  });

  it("O PREÇO VEM DO SERVIDOR, não do que a tela mandou", async () => {
    // É o erro clássico de integração de pagamento: aceitar o valor do
    // navegador é deixar o cliente digitar quanto quer pagar.
    const env = ambiente();
    const { token } = await clienteNovo(env);
    const chamadas: { url: string; body: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      chamadas.push({ url: String(url), body: String(init.body) });
      return new Response(JSON.stringify({ init_point: "https://mp/checkout" }), { status: 200 });
    });

    await criar({
      request: post(
        "https://app/api/pagamento/criar",
        { plano: "pro", ciclo: "anual", provedor: "mercadopago", unit_price: 1, preco: 1, precoBRL: 1 },
        token,
      ),
      env,
    });

    const enviado = JSON.parse(chamadas[0].body);
    expect(enviado.items[0].unit_price).toBe(470);
  });

  it("manda o cliente de volta para O MESMO site de onde ele saiu", async () => {
    // Endereço fixo em variável mandaria quem comprou na pré-visualização de
    // volta para produção depois de pagar.
    const env = ambiente();
    const { token } = await clienteNovo(env);
    let corpoEnviado = "";
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      corpoEnviado = String(init.body);
      return new Response(JSON.stringify({ init_point: "https://mp/checkout" }), { status: 200 });
    });

    await criar({
      request: post("https://previa.postmulti.pages.dev/api/pagamento/criar", { plano: "pro", ciclo: "anual", provedor: "mercadopago" }, token),
      env,
    });
    const enviado = JSON.parse(corpoEnviado);
    expect(enviado.back_urls.success).toContain("https://previa.postmulti.pages.dev");
    expect(enviado.notification_url).toBe("https://previa.postmulti.pages.dev/api/pagamento/mercadopago");
  });

  it("a referência que volta no aviso carrega conta, plano e ciclo", async () => {
    const env = ambiente();
    const { token, conta } = await clienteNovo(env);
    let corpoEnviado = "";
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      corpoEnviado = String(init.body);
      return new Response(JSON.stringify({ init_point: "https://mp/checkout" }), { status: 200 });
    });
    await criar({
      request: post("https://app/api/pagamento/criar", { plano: "pro", ciclo: "anual", provedor: "mercadopago" }, token),
      env,
    });
    expect(JSON.parse(corpoEnviado).external_reference).toBe(`${conta.id}|pro|anual`);
  });

  it("no Stripe, assinatura de verdade — com renovação automática", async () => {
    const env = ambiente();
    const { token } = await clienteNovo(env);
    let corpoEnviado = "";
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      corpoEnviado = String(init.body);
      return new Response(JSON.stringify({ url: "https://checkout.stripe.com/x" }), { status: 200 });
    });
    const r = await criar({
      request: post("https://app/api/pagamento/criar", { plano: "pro", ciclo: "anual", provedor: "stripe" }, token),
      env,
    });
    expect((await r.json()).url).toBe("https://checkout.stripe.com/x");
    expect(corpoEnviado).toContain("mode=subscription");
    expect(corpoEnviado).toContain("price_pro_anual");
    // A referência precisa ir nos metadados da ASSINATURA: é o único lugar de
    // onde a renovação do ano que vem consegue lê-la.
    expect(decodeURIComponent(corpoEnviado)).toContain("subscription_data[metadata][referencia]");
  });

  it("PREÇO NÃO CADASTRADO NO STRIPE DIZ O QUE FALTA, em vez de 'erro interno'", async () => {
    const env = ambiente({ STRIPE_PRECO_PRO_ANUAL: "" });
    const { token } = await clienteNovo(env);
    const r = await criar({
      request: post("https://app/api/pagamento/criar", { plano: "pro", ciclo: "anual", provedor: "stripe" }, token),
      env,
    });
    expect(r.status).toBe(502);
    expect((await r.json()).error).toContain("preço");
  });
});

describe("o aviso do Mercado Pago", () => {
  const SEGREDO = "segredo_mp";

  async function avisoAssinado(dataId: string, requestId = "req-1") {
    const ts = Math.floor(Date.now() / 1000);
    const v1 = await hmac(SEGREDO, `id:${dataId};request-id:${requestId};ts:${ts};`);
    return new Request(`https://app/api/pagamento/mercadopago?type=payment&data.id=${dataId}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": requestId, "x-signature": `ts=${ts},v1=${v1}` },
      body: JSON.stringify({ type: "payment", data: { id: dataId } }),
    });
  }

  it("PAGAMENTO APROVADO LIBERA A CONTA PELOS DIAS DO CICLO", async () => {
    const env = ambiente({ MERCADOPAGO_WEBHOOK_SECRET: SEGREDO });
    const { conta } = await clienteNovo(env);
    // Antes de pagar, a conta não usa nada.
    expect(avaliarConta(await lerConta(kvDe(env), conta.id)).liberado).toBe(false);

    vi.stubGlobal("fetch", async () =>
      new Response(
        JSON.stringify({ id: 555, status: "approved", external_reference: referenciaDaCompra({ contaId: conta.id, plano: "pro", ciclo: "anual" }) }),
        { status: 200 },
      ),
    );

    const r = await webhookMercadoPago({ request: await avisoAssinado("555"), env });
    expect((await r.json()).motivo).toBe("creditado");

    const depois = await lerConta(kvDe(env), conta.id);
    const veredito = avaliarConta(depois);
    expect(veredito.liberado).toBe(true);
    expect(veredito.diasAteVencer).toBeGreaterThan(360);
    expect(depois!.plano).toBe("pro-anual");
  });

  it("AVISO COM ASSINATURA FORJADA NÃO LIBERA NADA", async () => {
    // A rota é pública: sem esta recusa, quem descobrisse o endereço ganharia
    // acesso de graça.
    const env = ambiente({ MERCADOPAGO_WEBHOOK_SECRET: SEGREDO });
    const { conta } = await clienteNovo(env);
    const pedido = new Request("https://app/api/pagamento/mercadopago?type=payment&data.id=555", {
      method: "POST",
      headers: { "x-request-id": "req-1", "x-signature": "ts=1,v1=forjado" },
      body: "{}",
    });
    const r = await webhookMercadoPago({ request: pedido, env });
    expect(r.status).toBe(401);
    expect(avaliarConta(await lerConta(kvDe(env), conta.id)).liberado).toBe(false);
  });

  it("SEM SEGREDO CONFIGURADO, A CONSULTA À API AINDA SEGURA", async () => {
    // Nem toda instalação configura o segredo do webhook. Um número inventado
    // devolve 404 na API do Mercado Pago, e nada é creditado.
    const env = ambiente();
    const { conta } = await clienteNovo(env);
    vi.stubGlobal("fetch", async () => new Response("não encontrado", { status: 404 }));
    const r = await webhookMercadoPago({
      request: new Request("https://app/api/pagamento/mercadopago?type=payment&data.id=999", { method: "POST", body: "{}" }),
      env,
    });
    expect((await r.json()).motivo).toBe("pagamento-nao-encontrado");
    expect(avaliarConta(await lerConta(kvDe(env), conta.id)).liberado).toBe(false);
  });

  it("pagamento pendente (o Pix ainda não caiu) não libera", async () => {
    const env = ambiente();
    const { conta } = await clienteNovo(env);
    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ id: 1, status: "pending", external_reference: referenciaDaCompra({ contaId: conta.id, plano: "pro", ciclo: "anual" }) }), { status: 200 }),
    );
    const r = await webhookMercadoPago({
      request: new Request("https://app/api/pagamento/mercadopago?type=payment&data.id=1", { method: "POST", body: "{}" }),
      env,
    });
    expect((await r.json()).motivo).toBe("nao-aprovado");
    expect(avaliarConta(await lerConta(kvDe(env), conta.id)).liberado).toBe(false);
  });

  it("O MESMO PAGAMENTO NÃO CREDITA DUAS VEZES — o Mercado Pago reenvia o aviso", async () => {
    const env = ambiente();
    const { conta } = await clienteNovo(env);
    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ id: 777, status: "approved", external_reference: referenciaDaCompra({ contaId: conta.id, plano: "pro", ciclo: "anual" }) }), { status: 200 }),
    );
    const chamar = () =>
      webhookMercadoPago({
        request: new Request("https://app/api/pagamento/mercadopago?type=payment&data.id=777", { method: "POST", body: "{}" }),
        env,
      });

    await chamar();
    const primeiro = avaliarConta(await lerConta(kvDe(env), conta.id)).diasAteVencer;
    const r = await chamar();
    expect((await r.json()).motivo).toBe("repetido");
    expect(avaliarConta(await lerConta(kvDe(env), conta.id)).diasAteVencer).toBe(primeiro);
  });

  it("responde 200 para o que ignora, para o provedor parar de reenviar", async () => {
    // O Mercado Pago repete enquanto não recebe 2xx, com intervalo crescente.
    // Devolver erro para um aviso que nunca vai mudar deixaria a fila dele
    // tentando por dias.
    const env = ambiente();
    const r = await webhookMercadoPago({
      request: new Request("https://app/api/pagamento/mercadopago?type=merchant_order&data.id=1", { method: "POST", body: "{}" }),
      env,
    });
    expect(r.status).toBe(200);
    expect((await r.json()).motivo).toBe("tipo-ignorado");
  });

  it("referência de outra integração na mesma conta do provedor não credita", async () => {
    const env = ambiente();
    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ id: 3, status: "approved", external_reference: "pedido-de-outro-sistema" }), { status: 200 }),
    );
    const r = await webhookMercadoPago({
      request: new Request("https://app/api/pagamento/mercadopago?type=payment&data.id=3", { method: "POST", body: "{}" }),
      env,
    });
    expect((await r.json()).motivo).toBe("referencia-desconhecida");
  });
});

describe("o aviso do Stripe", () => {
  const SEGREDO = "whsec_teste";

  async function avisoAssinado(evento: unknown) {
    const corpo = JSON.stringify(evento);
    const ts = Math.floor(Date.now() / 1000);
    const v1 = await hmac(SEGREDO, `${ts}.${corpo}`);
    return new Request("https://app/api/pagamento/stripe", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": `t=${ts},v1=${v1}` },
      body: corpo,
    });
  }

  const faturaPaga = (referencia: string, id = "in_001") => ({
    id: "evt_1",
    type: "invoice.paid",
    data: { object: { id, subscription_details: { metadata: { referencia } } } },
  });

  it("FATURA PAGA LIBERA A CONTA", async () => {
    const env = ambiente({ STRIPE_WEBHOOK_SECRET: SEGREDO });
    const { conta } = await clienteNovo(env);
    const r = await webhookStripe({
      request: await avisoAssinado(faturaPaga(referenciaDaCompra({ contaId: conta.id, plano: "pro", ciclo: "anual" }))),
      env,
    });
    expect((await r.json()).motivo).toBe("creditado");
    expect(avaliarConta(await lerConta(kvDe(env), conta.id)).liberado).toBe(true);
  });

  it("A RENOVAÇÃO DO ANO QUE VEM SOMA MAIS UM ANO", async () => {
    // É o que faz a assinatura ser assinatura: a segunda fatura chega sozinha,
    // com outro id, e precisa creditar de novo.
    const env = ambiente({ STRIPE_WEBHOOK_SECRET: SEGREDO });
    const { conta } = await clienteNovo(env);
    const referencia = referenciaDaCompra({ contaId: conta.id, plano: "pro", ciclo: "anual" });

    await webhookStripe({ request: await avisoAssinado(faturaPaga(referencia, "in_001")), env });
    const apos1 = avaliarConta(await lerConta(kvDe(env), conta.id)).diasAteVencer!;
    await webhookStripe({ request: await avisoAssinado(faturaPaga(referencia, "in_002")), env });
    const apos2 = avaliarConta(await lerConta(kvDe(env), conta.id)).diasAteVencer!;

    // Soma ao que resta, e não recomeça de hoje: renovar cedo não pode custar
    // dias ao cliente.
    expect(apos2).toBeGreaterThan(apos1 + 360);
  });

  it("ASSINATURA FORJADA NÃO LIBERA NADA", async () => {
    const env = ambiente({ STRIPE_WEBHOOK_SECRET: SEGREDO });
    const { conta } = await clienteNovo(env);
    const r = await webhookStripe({
      request: new Request("https://app/api/pagamento/stripe", {
        method: "POST",
        headers: { "stripe-signature": "t=1,v1=forjado" },
        body: JSON.stringify(faturaPaga(referenciaDaCompra({ contaId: conta.id, plano: "pro", ciclo: "anual" }))),
      }),
      env,
    });
    expect(r.status).toBe(401);
    expect(avaliarConta(await lerConta(kvDe(env), conta.id)).liberado).toBe(false);
  });

  it("SEM SEGREDO CONFIGURADO, A ROTA RECUSA TUDO", async () => {
    // No Stripe o corpo do evento É a resposta — não há segunda consulta barata
    // como no Mercado Pago. Acreditar no corpo sem conferir a assinatura seria
    // acesso liberado para quem descobrisse o endereço.
    const env = ambiente();
    const r = await webhookStripe({
      request: new Request("https://app/api/pagamento/stripe", { method: "POST", body: "{}" }),
      env,
    });
    expect(r.status).toBe(503);
  });

  it("SÓ invoice.paid CREDITA — checkout.session.completed daria o ano em dobro", async () => {
    // A primeira cobrança dispara os dois eventos, com identificadores
    // diferentes: creditar nos dois passaria por baixo da trava de repetição.
    const env = ambiente({ STRIPE_WEBHOOK_SECRET: SEGREDO });
    const { conta } = await clienteNovo(env);
    const referencia = referenciaDaCompra({ contaId: conta.id, plano: "pro", ciclo: "anual" });
    const r = await webhookStripe({
      request: await avisoAssinado({
        id: "evt_2",
        type: "checkout.session.completed",
        data: { object: { id: "cs_001", client_reference_id: referencia } },
      }),
      env,
    });
    expect((await r.json()).motivo).toBe("evento-ignorado");
    expect(avaliarConta(await lerConta(kvDe(env), conta.id)).liberado).toBe(false);
  });

  it("a mesma fatura reenviada não credita duas vezes", async () => {
    const env = ambiente({ STRIPE_WEBHOOK_SECRET: SEGREDO });
    const { conta } = await clienteNovo(env);
    const aviso = faturaPaga(referenciaDaCompra({ contaId: conta.id, plano: "pro", ciclo: "anual" }));
    await webhookStripe({ request: await avisoAssinado(aviso), env });
    const primeiro = avaliarConta(await lerConta(kvDe(env), conta.id)).diasAteVencer;
    const r = await webhookStripe({ request: await avisoAssinado(aviso), env });
    expect((await r.json()).motivo).toBe("repetido");
    expect(avaliarConta(await lerConta(kvDe(env), conta.id)).diasAteVencer).toBe(primeiro);
  });

  it("fatura de conta que não existe mais não quebra a rota", async () => {
    const env = ambiente({ STRIPE_WEBHOOK_SECRET: SEGREDO });
    const r = await webhookStripe({
      request: await avisoAssinado(faturaPaga("conta-que-sumiu|pro|anual")),
      env,
    });
    expect(r.status).toBe(200);
    expect((await r.json()).motivo).toBe("conta-inexistente");
  });
});
