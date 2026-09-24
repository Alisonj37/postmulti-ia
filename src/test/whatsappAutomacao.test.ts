import { afterEach, describe, expect, it, vi } from "vitest";
import { assinaturaValida, enviarTemplate, extrairMensagens } from "../../cf-shared/whatsappApi";
import {
  atenderMensagem, CHAVE_WHATSAPP_AUTOMACAO, podeReceber, varrerVencimentosWhatsapp,
  WHATSAPP_AUTOMACAO_PADRAO, type WhatsappAutomacao,
} from "../../cf-shared/whatsappAutomacao";
import { criarConta, liberarConta, lerConta } from "../../cf-shared/contas";
import { creditarPagamento } from "../../cf-shared/pagamentoApi";
import { onRequest as webhook } from "../../functions/api/whatsapp-webhook";
import { onRequest as cadastrar } from "../../functions/api/cadastrar";
import { onRequest as automacao } from "../../functions/api/whatsapp-automacao";
import { onRequest as minhaConta } from "../../functions/api/minha-conta";
import { signSession } from "../../cf-shared/session";

// ============================================================================
// WHATSAPP PELA API OFICIAL: avisos ao dono, mensagens aos clientes, atendente.
//
// A Meta e a IA são simuladas; o que se prova é o que custa dinheiro ou
// confiança: nada sai sem credencial, nada sai para cliente sem aceite, SAIR
// é respeitado, o webhook recusa POST sem assinatura, o mesmo evento não gera
// duas respostas, e o limite do dia protege o crédito de IA.
// ============================================================================

function memoriaKv() {
  const m = new Map<string, string>();
  return {
    m,
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => { m.set(k, v); },
    delete: async (k: string) => { m.delete(k); },
    list: async ({ prefix }: { prefix: string }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }),
  };
}

const CREDENCIAIS = { WHATSAPP_TOKEN: "TOKEN_DE_TESTE_9f3a", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_APP_SECRET: "SEGREDO_DE_TESTE_7c1e", WHATSAPP_VERIFY_TOKEN: "verifica" };
const DONO = "5511999990000";

function config(patch: Partial<WhatsappAutomacao> = {}): WhatsappAutomacao {
  return {
    ...WHATSAPP_AUTOMACAO_PADRAO,
    donoNumero: DONO,
    avisosDono: { ...WHATSAPP_AUTOMACAO_PADRAO.avisosDono, ativo: true, template: "aviso_dono" },
    clientes: { ativo: true, boasVindas: "boas_vindas", pagamento: "pagamento_confirmado", vencimento: "vencimento_proximo" },
    atendente: { ...WHATSAPP_AUTOMACAO_PADRAO.atendente, ativo: true, limiteDiario: 2 },
    ...patch,
  };
}

/** Meta devolve um id; OpenAI devolve uma resposta fixa. Guarda o que foi pedido. */
function simularRede() {
  const graph: { para: string; tipo: string; template?: string; parametros?: string[]; texto?: string }[] = [];
  let ia = 0;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const corpo = JSON.parse(String(init?.body || "{}"));
    if (String(url).includes("graph.facebook.com")) {
      graph.push({
        para: corpo.to, tipo: corpo.type, template: corpo.template?.name,
        parametros: corpo.template?.components?.[0]?.parameters?.map((p: { text: string }) => p.text),
        texto: corpo.text?.body,
      });
      return new Response(JSON.stringify({ messages: [{ id: `wamid.${graph.length}` }] }));
    }
    ia++;
    return new Response(JSON.stringify({ choices: [{ message: { content: "Olá! O PostMulti IA publica em várias redes." } }] }));
  });
  vi.stubGlobal("fetch", fetcher);
  return { graph, iaChamadas: () => ia };
}

async function assinar(corpo: string, segredo = CREDENCIAIS.WHATSAPP_APP_SECRET) {
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(corpo)));
  return "sha256=" + Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

function eventoDeMensagem(id: string, de: string, texto: string) {
  return {
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: {
      contacts: [{ wa_id: de, profile: { name: "Ana" } }],
      messages: [{ id, from: de, type: "text", text: { body: texto } }],
    } }] }],
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("cliente da API", () => {
  it("sem credenciais não chama a Meta", async () => {
    const rede = simularRede();
    expect(await enviarTemplate({}, DONO, "aviso", "pt_BR", ["x"])).toMatchObject({ enviado: false, motivo: "sem-credenciais" });
    expect(rede.graph).toHaveLength(0);
  });

  it("modelo vai com nome, idioma e variáveis sem quebra de linha", async () => {
    const rede = simularRede();
    const r = await enviarTemplate(CREDENCIAIS, DONO, "aviso_dono", "pt_BR", ["linha 1\nlinha 2"]);
    expect(r).toMatchObject({ enviado: true });
    expect(rede.graph[0]).toMatchObject({ para: DONO, tipo: "template", template: "aviso_dono", parametros: ["linha 1 linha 2"] });
  });

  it("lê mensagens do webhook e confere a assinatura", async () => {
    const evento = eventoDeMensagem("m1", "5521988887777", "Oi");
    expect(extrairMensagens(evento)).toEqual([{ id: "m1", de: "5521988887777", nome: "Ana", tipo: "text", texto: "Oi" }]);
    const corpo = JSON.stringify(evento);
    const segredo = CREDENCIAIS.WHATSAPP_APP_SECRET;
    expect(await assinaturaValida(corpo, await assinar(corpo), segredo)).toBe(true);
    expect(await assinaturaValida(corpo, await assinar(corpo, "outro"), segredo)).toBe(false);
    expect(await assinaturaValida(corpo, null, segredo)).toBe(false);
  });
});

describe("webhook", () => {
  it("verifica o token da Meta no GET", async () => {
    const env = { PMIA_KV: memoriaKv(), ...CREDENCIAIS };
    const ok = await webhook({ request: new Request("https://app.test/api/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=verifica&hub.challenge=42"), env });
    expect(await ok.text()).toBe("42");
    const ruim = await webhook({ request: new Request("https://app.test/api/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=42"), env });
    expect(ruim.status).toBe(403);
  });

  it("sem segredo configurado ou com assinatura errada, recusa sem gastar IA", async () => {
    const rede = simularRede();
    const corpo = JSON.stringify(eventoDeMensagem("m1", "5521988887777", "Oi"));
    const semSegredo = await webhook({ request: new Request("https://app.test/api/whatsapp-webhook", { method: "POST", body: corpo }), env: { PMIA_KV: memoriaKv() } });
    expect(semSegredo.status).toBe(503);
    const forjado = await webhook({ request: new Request("https://app.test/api/whatsapp-webhook", {
      method: "POST", body: corpo, headers: { "X-Hub-Signature-256": await assinar(corpo, "chute") } }), env: { PMIA_KV: memoriaKv(), ...CREDENCIAIS } });
    expect(forjado.status).toBe(403);
    expect(rede.iaChamadas()).toBe(0);
  });

  it("mensagem assinada é respondida pela IA; o mesmo evento repetido não responde de novo", async () => {
    const rede = simularRede();
    const kv = memoriaKv();
    await kv.put(CHAVE_WHATSAPP_AUTOMACAO, JSON.stringify(config()));
    await kv.put("api_keys", JSON.stringify({ openai: "sk-teste" }));
    const corpo = JSON.stringify(eventoDeMensagem("m1", "5521988887777", "O que é o PostMulti?"));
    const pedido = async () => webhook({ request: new Request("https://app.test/api/whatsapp-webhook", {
      method: "POST", body: corpo, headers: { "X-Hub-Signature-256": await assinar(corpo) } }), env: { PMIA_KV: kv, ...CREDENCIAIS } });
    expect((await pedido()).status).toBe(200);
    expect((await pedido()).status).toBe(200);
    expect(rede.iaChamadas()).toBe(1);
    expect(rede.graph).toEqual([expect.objectContaining({ para: "5521988887777", tipo: "text", texto: "Olá! O PostMulti IA publica em várias redes." })]);
  });
});

describe("atendente", () => {
  const msg = (id: string, texto: string, de = "5521988887777") => ({ id, de, nome: "Ana", tipo: "text", texto });

  it("ATENDENTE passa para humano, avisa o dono e o bot se cala por 24 h", async () => {
    const rede = simularRede();
    const kv = memoriaKv();
    await kv.put(CHAVE_WHATSAPP_AUTOMACAO, JSON.stringify(config()));
    expect(await atenderMensagem(kv, CREDENCIAIS, msg("a1", "Quero falar com um atendente"))).toMatchObject({ acao: "respondida", texto: "humano" });
    expect(rede.graph.some((g) => g.para === DONO && g.template === "aviso_dono")).toBe(true);
    expect(await atenderMensagem(kv, CREDENCIAIS, msg("a2", "Oi de novo"))).toEqual({ acao: "ignorada", motivo: "com-humano" });
    expect(rede.iaChamadas()).toBe(0);
  });

  it("SAIR bloqueia mensagens automáticas; VOLTAR libera", async () => {
    simularRede();
    const kv = memoriaKv();
    await kv.put(CHAVE_WHATSAPP_AUTOMACAO, JSON.stringify(config()));
    const conta = { whatsapp: "5521988887777", whatsappOptIn: true };
    expect(await podeReceber(kv, conta)).toBe(true);
    await atenderMensagem(kv, CREDENCIAIS, msg("s1", "Sair"));
    expect(await podeReceber(kv, conta)).toBe(false);
    await atenderMensagem(kv, CREDENCIAIS, msg("s2", "voltar"));
    expect(await podeReceber(kv, conta)).toBe(true);
  });

  it("limite do dia protege o crédito: passou, vai para humano sem chamar a IA", async () => {
    const rede = simularRede();
    const kv = memoriaKv();
    await kv.put(CHAVE_WHATSAPP_AUTOMACAO, JSON.stringify(config()));
    await kv.put("api_keys", JSON.stringify({ openai: "sk-teste" }));
    await atenderMensagem(kv, CREDENCIAIS, msg("l1", "pergunta 1", "5521900000001"), "2026-09-24");
    await atenderMensagem(kv, CREDENCIAIS, msg("l2", "pergunta 2", "5521900000002"), "2026-09-24");
    expect(await atenderMensagem(kv, CREDENCIAIS, msg("l3", "pergunta 3", "5521900000003"), "2026-09-24")).toMatchObject({ texto: "limite" });
    expect(rede.iaChamadas()).toBe(2);
  });

  it("desligado, não responde (mas SAIR continua valendo)", async () => {
    const rede = simularRede();
    const kv = memoriaKv();
    await kv.put(CHAVE_WHATSAPP_AUTOMACAO, JSON.stringify(config({ atendente: { ...WHATSAPP_AUTOMACAO_PADRAO.atendente, ativo: false } })));
    expect(await atenderMensagem(kv, CREDENCIAIS, msg("d1", "Oi"))).toEqual({ acao: "ignorada", motivo: "atendente-desligado" });
    expect(await atenderMensagem(kv, CREDENCIAIS, msg("d2", "sair"))).toMatchObject({ acao: "respondida", texto: "optout" });
    expect(rede.iaChamadas()).toBe(0);
  });
});

describe("avisos e mensagens aos clientes", () => {
  const envContas = (kv: ReturnType<typeof memoriaKv>) => ({ PMIA_KV: kv, APP_PASSWORD: "senha-teste-123", PMIA_CONTAS: "true", ...CREDENCIAIS });
  const cadastro = (corpo: unknown) => new Request("https://app.test/api/cadastrar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });

  it("cadastro com aceite: aviso ao dono + boas-vindas; sem aceite, só o aviso ao dono", async () => {
    const rede = simularRede();
    const kv = memoriaKv();
    await kv.put(CHAVE_WHATSAPP_AUTOMACAO, JSON.stringify(config()));
    const r1 = await cadastrar({ request: cadastro({ email: "ana@x.com", senha: "senhaforte1", nome: "Ana", whatsapp: "(21) 98888-7777", aceitaWhatsapp: true }), env: envContas(kv) });
    expect(r1.status).toBe(200);
    expect(rede.graph.map((g) => [g.para, g.template])).toEqual([[DONO, "aviso_dono"], ["5521988887777", "boas_vindas"]]);
    expect(rede.graph[1].parametros).toEqual(["Ana"]);

    await cadastrar({ request: cadastro({ email: "bia@x.com", senha: "senhaforte1", nome: "Bia", whatsapp: "21 97777-6666" }), env: envContas(kv) });
    expect(rede.graph.slice(2).map((g) => g.template)).toEqual(["aviso_dono"]);
  });

  it("número inválido no cadastro é recusado, sem criar conta", async () => {
    simularRede();
    const kv = memoriaKv();
    const r = await cadastrar({ request: cadastro({ email: "c@x.com", senha: "senhaforte1", whatsapp: "123" }), env: envContas(kv) });
    expect(r.status).toBe(400);
    expect(kv.m.get("contas:indice")).toBeUndefined();
  });

  it("pagamento creditado manda a confirmação com plano e validade", async () => {
    const rede = simularRede();
    const kv = memoriaKv();
    await kv.put(CHAVE_WHATSAPP_AUTOMACAO, JSON.stringify(config()));
    const criada = await criarConta(kv, { email: "ana@x.com", senha: "senhaforte1", nome: "Ana", whatsapp: "5521988887777", whatsappOptIn: true });
    if (!criada.ok) throw new Error("conta");
    const r = await creditarPagamento(kv, "mercadopago", "pg1", { contaId: criada.conta.id, plano: "pro", ciclo: "mensal" } as never, CREDENCIAIS);
    expect(r).toMatchObject({ creditado: true });
    const cliente = rede.graph.find((g) => g.template === "pagamento_confirmado");
    expect(cliente?.para).toBe("5521988887777");
    expect(cliente?.parametros?.[0]).toBe("Ana");
    expect(rede.graph.some((g) => g.para === DONO)).toBe(true);
  });

  it("vencimento: avisa uma vez por ciclo, no máximo uma passada por hora", async () => {
    const rede = simularRede();
    const kv = memoriaKv();
    await kv.put(CHAVE_WHATSAPP_AUTOMACAO, JSON.stringify(config()));
    const criada = await criarConta(kv, { email: "ana@x.com", senha: "senhaforte1", nome: "Ana", whatsapp: "5521988887777", whatsappOptIn: true });
    if (!criada.ok) throw new Error("conta");
    await liberarConta(kv, criada.conta, { dias: 2 });
    const agora = Math.floor(Date.now() / 1000);
    expect(await varrerVencimentosWhatsapp(kv, CREDENCIAIS, agora)).toEqual({ rodou: true, clientes: 1, dono: 1 });
    expect(await varrerVencimentosWhatsapp(kv, CREDENCIAIS, agora + 60)).toMatchObject({ rodou: false });
    expect(await varrerVencimentosWhatsapp(kv, CREDENCIAIS, agora + 3700)).toEqual({ rodou: true, clientes: 0, dono: 0 });
    expect(rede.graph.filter((g) => g.template === "vencimento_proximo")).toHaveLength(1);
  });

  it("cliente muda o WhatsApp e o aceite pela própria conta", async () => {
    simularRede();
    const kv = memoriaKv();
    const criada = await criarConta(kv, { email: "ana@x.com", senha: "senhaforte1" });
    if (!criada.ok) throw new Error("conta");
    const env = envContas(kv);
    const token = await signSession(env.APP_PASSWORD, 3600, criada.conta.id);
    const r = await minhaConta({ request: new Request("https://app.test/api/minha-conta", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ acao: "whatsapp", whatsapp: "21 98888-7777", aceitaWhatsapp: true }) }), env });
    expect(r.status).toBe(200);
    const salva = await lerConta(kv, criada.conta.id);
    expect(salva).toMatchObject({ whatsapp: "5521988887777", whatsappOptIn: true });
    expect(salva?.whatsappOptInEm).toBeGreaterThan(0);
  });
});

describe("painel do dono", () => {
  it("só o dono lê e grava; nunca devolve o valor das credenciais", async () => {
    const kv = memoriaKv();
    const env = { PMIA_KV: kv, APP_PASSWORD: "senha-teste-123", ...CREDENCIAIS };
    const semSessao = await automacao({ request: new Request("https://app.test/api/whatsapp-automacao"), env });
    expect(semSessao.status).toBe(401);
    const token = await signSession(env.APP_PASSWORD, 3600);
    const lido = await automacao({ request: new Request("https://app.test/api/whatsapp-automacao", { headers: { Authorization: `Bearer ${token}` } }), env });
    const texto = await lido.text();
    expect(texto).not.toContain(CREDENCIAIS.WHATSAPP_TOKEN);
    expect(texto).not.toContain(CREDENCIAIS.WHATSAPP_APP_SECRET);
    expect(JSON.parse(texto)).toMatchObject({ credenciais: { faltaParaEnviar: [], faltaParaReceber: [] }, webhookUrl: "https://app.test/api/whatsapp-webhook" });
    const salvo = await automacao({ request: new Request("https://app.test/api/whatsapp-automacao", {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ config: { ...config(), donoNumero: "(11) 99999-0000", avisosDono: { ...config().avisosDono, template: "Aviso Dono!" } } }) }), env });
    expect(salvo.status).toBe(200);
    expect(JSON.parse(kv.m.get(CHAVE_WHATSAPP_AUTOMACAO)!)).toMatchObject({ donoNumero: "5511999990000", avisosDono: { template: "aviso_dono" } });
  });
});
