import { describe, it, expect } from "vitest";
import { onRequest as cadastrar } from "../../functions/api/cadastrar";
import { onRequest as entrar } from "../../functions/api/entrar";
import { onRequest as minhaConta } from "../../functions/api/minha-conta";
import { onRequest as adminContas } from "../../functions/api/admin/contas";
import { signSession } from "../../cf-shared/session";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { chaveDoUso, lerUso, mesDe } from "../../cf-shared/limitesDoPlano";

// O caminho inteiro que o cliente percorre: cadastrar, entrar, esperar a
// liberação, ser liberado. E o do dono: ver quem entrou e liberar.

const SENHA_DO_SERVIDOR = "segredo-do-servidor";
const DONO = "dono@postmulti.com.br";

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

type Env = Parameters<typeof cadastrar>[0]["env"];

const ambiente = (extra: Record<string, unknown> = {}) =>
  ({
    APP_PASSWORD: SENHA_DO_SERVIDOR,
    PMIA_CONTAS: "true",
    PMIA_DONO_EMAIL: DONO,
    PMIA_KV: kvFalso(),
    ...extra,
  }) as unknown as Env;

const post = (url: string, corpo: unknown, token?: string) =>
  new Request(url, {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}`, "content-type": "application/json" } : { "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });

const get = (url: string, token?: string) =>
  new Request(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });

async function novoCliente(env: Env, email = "cliente@padaria.com.br") {
  const r = await cadastrar({ request: post("https://app/api/cadastrar", { email, senha: "senha-do-cliente" }), env });
  const corpo = (await r.json()) as { token: string; conta: { id: string } };
  return corpo;
}

describe("cadastro pela rota", () => {
  it("cria a conta, devolve sessão e diz que está AGUARDANDO", async () => {
    const env = ambiente();
    const r = await cadastrar({
      request: post("https://app/api/cadastrar", { email: "novo@x.com", senha: "senha-do-novo", nome: "Novo" }),
      env,
    });
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as Record<string, never>;
    expect(corpo).toMatchObject({
      ok: true,
      conta: { email: "novo@x.com", estado: "aguardando" },
      veredito: { liberado: false, motivo: "aguardando-liberacao" },
    });
    expect(corpo.token).toBeTruthy();
  });

  it("A SENHA NÃO VOLTA NA RESPOSTA", async () => {
    const env = ambiente();
    const r = await cadastrar({ request: post("https://app/api/cadastrar", { email: "n@x.com", senha: "senha-secreta-1" }), env });
    const texto = await r.text();
    expect(texto).not.toContain("senha-secreta-1");
    expect(texto).not.toContain("senhaHash");
  });

  it("e-mail repetido é recusado com 400, não com erro de servidor", async () => {
    const env = ambiente();
    await novoCliente(env);
    const r = await cadastrar({ request: post("https://app/api/cadastrar", { email: "cliente@padaria.com.br", senha: "outra-senha-1" }), env });
    expect(r.status).toBe(400);
  });

  it("com o regime de contas desligado, a rota nem existe", async () => {
    // A instalação de hoje é de dono único: cadastro aberto ali seria uma porta
    // que ninguém pediu.
    const env = ambiente({ PMIA_CONTAS: undefined });
    const r = await cadastrar({ request: post("https://app/api/cadastrar", { email: "n@x.com", senha: "senha-boa-123" }), env });
    expect(r.status).toBe(404);
  });

  it("o limite por IP corta a criação em massa", async () => {
    const env = ambiente();
    const pedir = (i: number) =>
      cadastrar({
        request: new Request("https://app/api/cadastrar", {
          method: "POST",
          headers: { "CF-Connecting-IP": "1.2.3.4", "content-type": "application/json" },
          body: JSON.stringify({ email: `c${i}@x.com`, senha: "senha-boa-123" }),
        }),
        env,
      });
    const respostas = [];
    for (let i = 0; i < 8; i++) respostas.push(await pedir(i));
    expect(respostas.some((r) => r.status === 429)).toBe(true);
  });
});

describe("entrar", () => {
  it("QUEM AINDA NÃO FOI LIBERADO ENTRA MESMO ASSIM — e recebe o motivo", async () => {
    // Recusar a entrada deixaria a pessoa sem ter onde ler o que falta, e o
    // suporte viraria adivinhação.
    const env = ambiente();
    await novoCliente(env);
    const r = await entrar({ request: post("https://app/api/entrar", { email: "cliente@padaria.com.br", senha: "senha-do-cliente" }), env });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, veredito: { liberado: false, motivo: "aguardando-liberacao" } });
  });

  it("senha errada é 401 com a MESMA mensagem de e-mail inexistente", async () => {
    // Mensagens diferentes entregariam de graça a lista de quem é cliente.
    const env = ambiente();
    await novoCliente(env);
    const errada = await entrar({ request: post("https://app/api/entrar", { email: "cliente@padaria.com.br", senha: "chutando" }), env });
    const inexistente = await entrar({ request: post("https://app/api/entrar", { email: "ninguem@x.com", senha: "chutando" }), env });
    expect(errada.status).toBe(401);
    expect(inexistente.status).toBe(401);
    expect(await errada.json()).toEqual(await inexistente.json());
  });

  it("o dono entra pela conta dele e é reconhecido como dono", async () => {
    const env = ambiente();
    await novoCliente(env, DONO);
    const r = await entrar({ request: post("https://app/api/entrar", { email: DONO, senha: "senha-do-cliente" }), env });
    expect(await r.json()).toMatchObject({ dono: true, veredito: { liberado: true } });
  });
});

describe("minha conta", () => {
  it("sem sessão, 401", async () => {
    const env = ambiente();
    expect((await minhaConta({ request: get("https://app/api/minha-conta"), env })).status).toBe(401);
  });

  it("bloqueado responde 200 com o veredito, e não 403", async () => {
    // É esta resposta que a tela usa para desenhar "aguardando liberação".
    const env = ambiente();
    const { token } = await novoCliente(env);
    const r = await minhaConta({ request: get("https://app/api/minha-conta", token), env });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ veredito: { liberado: false }, dono: false });
  });

  it("TOKEN DE CONTA APAGADA NÃO ABRE MAIS NADA", async () => {
    // Um token assinado vale até vencer; sem conferir a conta, ele seguiria
    // aberto depois de ela deixar de existir.
    const env = ambiente();
    const { token, conta } = await novoCliente(env);
    (env.PMIA_KV as unknown as ReturnType<typeof kvFalso>).dados.delete(`conta:${conta.id}`);
    expect((await minhaConta({ request: get("https://app/api/minha-conta", token), env })).status).toBe(401);
  });

  it("trocar a senha EXIGE A SENHA ATUAL, mesmo com sessão válida", async () => {
    // Um token roubado não pode virar troca de senha — é assim que se perde a
    // conta de vez.
    const env = ambiente();
    const { token } = await novoCliente(env);
    const semAtual = await minhaConta({
      request: post("https://app/api/minha-conta", { senhaAtual: "chute", senhaNova: "senha-nova-123" }, token),
      env,
    });
    expect(semAtual.status).toBe(401);

    const ok = await minhaConta({
      request: post("https://app/api/minha-conta", { senhaAtual: "senha-do-cliente", senhaNova: "senha-nova-123" }, token),
      env,
    });
    expect(ok.status).toBe(200);
    const depois = await entrar({ request: post("https://app/api/entrar", { email: "cliente@padaria.com.br", senha: "senha-nova-123" }), env });
    expect(depois.status).toBe(200);
  });
});

describe("o painel do dono", () => {
  const tokenDoDono = () => signSession(SENHA_DO_SERVIDOR, 3600);

  it("CLIENTE NÃO ABRE O PAINEL — e recebe a mesma resposta de quem não entrou", async () => {
    const env = ambiente();
    const { token } = await novoCliente(env);
    const doCliente = await adminContas({ request: get("https://app/api/admin/contas", token), env });
    const semSessao = await adminContas({ request: get("https://app/api/admin/contas"), env });
    expect(doCliente.status).toBe(401);
    expect(await doCliente.json()).toEqual(await semSessao.json());
  });

  it("o dono vê quem se cadastrou, com o veredito de cada um", async () => {
    const env = ambiente();
    await novoCliente(env, "a@x.com");
    await novoCliente(env, "b@x.com");
    const r = await adminContas({ request: get("https://app/api/admin/contas", await tokenDoDono()), env });
    const corpo = (await r.json()) as { total: number; contas: { email: string; veredito: { motivo: string } }[] };
    expect(corpo.total).toBe(2);
    expect(corpo.contas.every((c) => c.veredito.motivo === "aguardando-liberacao")).toBe(true);
    expect(JSON.stringify(corpo)).not.toContain("senhaHash");
  });

  it("LIBERAR É O QUE DESTRAVA O CLIENTE", async () => {
    const env = ambiente();
    const { token, conta } = await novoCliente(env);

    const antes = await minhaConta({ request: get("https://app/api/minha-conta", token), env });
    expect(((await antes.json()) as { veredito: { liberado: boolean } }).veredito.liberado).toBe(false);

    const liberou = await adminContas({
      request: post("https://app/api/admin/contas", { acao: "liberar", contaId: conta.id, dias: 30, plano: "mensal" }, await tokenDoDono()),
      env,
    });
    expect(liberou.status).toBe(200);

    const depois = await minhaConta({ request: get("https://app/api/minha-conta", token), env });
    expect(await depois.json()).toMatchObject({ veredito: { liberado: true, motivo: "ativa" }, conta: { plano: "mensal" } });
  });

  it("suspender trava na hora, reativar destrava", async () => {
    const env = ambiente();
    const { token, conta } = await novoCliente(env);
    const dono = await tokenDoDono();
    await adminContas({ request: post("https://app/api/admin/contas", { acao: "liberar", contaId: conta.id, dias: 30 }, dono), env });

    await adminContas({
      request: post("https://app/api/admin/contas", { acao: "suspender", contaId: conta.id, observacao: "Pagamento em atraso." }, dono),
      env,
    });
    const travado = await minhaConta({ request: get("https://app/api/minha-conta", token), env });
    expect(await travado.json()).toMatchObject({ veredito: { liberado: false, motivo: "suspensa", texto: "Pagamento em atraso." } });

    await adminContas({ request: post("https://app/api/admin/contas", { acao: "reativar", contaId: conta.id }, dono), env });
    const solto = await minhaConta({ request: get("https://app/api/minha-conta", token), env });
    expect(await solto.json()).toMatchObject({ veredito: { liberado: true } });
  });

  it("liberar sem dias é recusado, em vez de liberar para sempre", async () => {
    const env = ambiente();
    const { conta } = await novoCliente(env);
    const r = await adminContas({
      request: post("https://app/api/admin/contas", { acao: "liberar", contaId: conta.id }, await tokenDoDono()),
      env,
    });
    expect(r.status).toBe(400);
  });

  it("ação desconhecida não faz nada", async () => {
    const env = ambiente();
    const { conta } = await novoCliente(env);
    const r = await adminContas({
      request: post("https://app/api/admin/contas", { acao: "apagar-tudo", contaId: conta.id }, await tokenDoDono()),
      env,
    });
    expect(r.status).toBe(400);
  });
});

// ─────────────────────── Zerar o contador do mês ───────────────────────
//
// O contador não se desfaz sozinho quando a regra que o encheu muda. Quando
// "não haver conta" passou a significar plano gratuito, o mês do dono ficou
// marcado em cima de um bloqueio que não devia ter existido — e sem esta ação
// a única saída era mexer no KV pelo painel da Cloudflare.

describe("zerar o contador do mês", () => {
  const tokenDoDono = () => signSession(SENHA_DO_SERVIDOR, 3600);

  /** Cadastra, libera e devolve a conta. */
  async function clienteLiberado(env: Env) {
    await cadastrar({ request: post("https://app/api/cadastrar", { email: "c@x.com", senha: "senha-do-cliente" }), env });
    const lista = await (await adminContas({ request: get("https://app/api/admin/contas", await tokenDoDono()), env })).json();
    return (lista as { contas: Array<{ id: string }> }).contas[0];
  }

  it("zera o contador de um cliente sem tocar no de outro", async () => {
    const env = ambiente();
    const kv = (env as unknown as { PMIA_KV: ReturnType<typeof kvFalso> }).PMIA_KV;
    const conta = await clienteLiberado(env);
    const mes = mesDe();

    await kvDaConta(kv, conta.id)!.put(chaveDoUso(mes), JSON.stringify({ posts: { facebook: 15 }, ia: 3 }));
    await kv.put(chaveDoUso(mes), JSON.stringify({ posts: { facebook: 9 }, ia: 1 }));

    const r = await adminContas({
      request: post("https://app/api/admin/contas", { acao: "zerarUso", contaId: conta.id }, await tokenDoDono()),
      env,
    });

    expect(r.status).toBe(200);
    expect(await lerUso(kvDaConta(kv, conta.id), mes)).toEqual({ posts: {}, ia: 0 });
    // O da instalação fica onde estava: zerar um cliente não zera todo mundo.
    expect(await lerUso(kv, mes)).toEqual({ posts: { facebook: 9 }, ia: 1 });
  });

  it("sem contaId zera o da instalação — o do token mestre do MCP", async () => {
    const env = ambiente();
    const kv = (env as unknown as { PMIA_KV: ReturnType<typeof kvFalso> }).PMIA_KV;
    const mes = mesDe();
    await kv.put(chaveDoUso(mes), JSON.stringify({ posts: { facebook: 15, instagram: 15 }, ia: 4 }));

    const r = await adminContas({
      request: post("https://app/api/admin/contas", { acao: "zerarUso" }, await tokenDoDono()),
      env,
    });

    expect(r.status).toBe(200);
    expect(await lerUso(kv, mes)).toEqual({ posts: {}, ia: 0 });
  });

  it("o cliente não zera o próprio contador", async () => {
    const env = ambiente();
    const kv = (env as unknown as { PMIA_KV: ReturnType<typeof kvFalso> }).PMIA_KV;
    const conta = await clienteLiberado(env);
    const mes = mesDe();
    await kvDaConta(kv, conta.id)!.put(chaveDoUso(mes), JSON.stringify({ posts: { facebook: 15 }, ia: 0 }));

    const entrou = await (await entrar({ request: post("https://app/api/entrar", { email: "c@x.com", senha: "senha-do-cliente" }), env })).json();
    const r = await adminContas({
      request: post("https://app/api/admin/contas", { acao: "zerarUso", contaId: conta.id }, (entrou as { token: string }).token),
      env,
    });

    expect(r.status).toBe(401);
    // E o contador continua de pé: a recusa não pode ser só na aparência.
    expect(await lerUso(kvDaConta(kv, conta.id), mes)).toEqual({ posts: { facebook: 15 }, ia: 0 });
  });

  it("conta que não existe é 404, e não um zerado silencioso", async () => {
    const env = ambiente();
    const r = await adminContas({
      request: post("https://app/api/admin/contas", { acao: "zerarUso", contaId: "nao-existe" }, await tokenDoDono()),
      env,
    });
    expect(r.status).toBe(404);
  });
});
