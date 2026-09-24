import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRequest as cadastrar } from "../../functions/api/cadastrar";
import { onRequest as entrar } from "../../functions/api/entrar";
import { onRequest as minhaConta } from "../../functions/api/minha-conta";
import { onRequest as esqueciSenha, RESPOSTA_GENERICA } from "../../functions/api/esqueci-senha";
import { onRequest as redefinirSenha } from "../../functions/api/redefinir-senha";
import { MAX_PEDIDOS_POR_EMAIL, VALIDADE_DO_LINK_S } from "../../cf-shared/redefinicaoDeSenha";
import { emailDeRedefinicaoDeSenha } from "../../cf-shared/emailsDoCliente";
import { rotaSempreAberta } from "../../cf-shared/bloqueio";

// "Esqueci minha senha": o que importa é que ninguém descubra quem é cliente
// pela resposta, que o link valha uma vez e por pouco tempo, e que a troca
// derrube quem estava dentro com a senha antiga.

const EMAIL = "cliente@padaria.com.br";

function kvFalso() {
  const dados = new Map<string, { v: string; expira?: number }>();
  return {
    dados,
    get: async (k: string) => {
      const item = dados.get(k);
      if (!item) return null;
      if (item.expira && Date.now() / 1000 >= item.expira) {
        dados.delete(k);
        return null;
      }
      return item.v;
    },
    put: async (k: string, v: string, opcoes?: { expirationTtl?: number }) =>
      void dados.set(k, { v, expira: opcoes?.expirationTtl ? Date.now() / 1000 + opcoes.expirationTtl : undefined }),
    delete: async (k: string) => void dados.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({
      keys: [...dados.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
    }),
  };
}

type Env = Parameters<typeof esqueciSenha>[0]["env"];

const ambiente = (extra: Record<string, unknown> = {}) =>
  ({
    APP_PASSWORD: "segredo-do-servidor",
    PMIA_CONTAS: "true",
    PMIA_KV: kvFalso(),
    RESEND_API_KEY: "re_teste_unico",
    EMAIL_REMETENTE: "PostMulti <oi@postmulti.test>",
    APP_URL: "https://app.exemplo/",
    ...extra,
  }) as unknown as Env;

let ip = 1;
const post = (url: string, corpo: unknown, token?: string, deIp?: string) =>
  new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "cf-connecting-ip": deIp ?? `10.0.0.${ip++}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(corpo),
  });
const get = (url: string, token: string) => new Request(url, { headers: { authorization: `Bearer ${token}` } });

let enviados: { to: string[]; text: string; html: string }[] = [];

beforeEach(() => {
  enviados = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-24T12:00:00Z"));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      enviados.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ id: "email-1" }), { status: 200 });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function novoCliente(env: Env) {
  const r = await cadastrar({ request: post("https://app/api/cadastrar", { email: EMAIL, senha: "senha-antiga-1", nome: "Ana" }), env } as never);
  return ((await r.json()) as { token: string }).token;
}

async function pedirLink(env: Env, email = EMAIL, deIp?: string) {
  return esqueciSenha({ request: post("https://app/api/esqueci-senha", { email }, undefined, deIp), env });
}

function tokenDoUltimoEmail(): string {
  const texto = enviados.at(-1)!.text;
  const link = texto.match(/https:\/\/app\.exemplo\/redefinir-senha\?token=(\S+)/);
  expect(link).toBeTruthy();
  return decodeURIComponent(link![1]);
}

const redefinir = (env: Env, token: string, senha = "senha-nova-123") =>
  redefinirSenha({ request: post("https://app/api/redefinir-senha", { token, senha }), env });

const entra = (env: Env, senha: string) => entrar({ request: post("https://app/api/entrar", { email: EMAIL, senha }), env } as never);

describe("pedir o link", () => {
  it("responde IGUAL com e sem conta — não entrega quem é cliente", async () => {
    const env = ambiente();
    await novoCliente(env);
    const comConta = await pedirLink(env);
    const semConta = await pedirLink(env, "ninguem@x.com");
    expect(comConta.status).toBe(200);
    expect(semConta.status).toBe(200);
    expect(await comConta.json()).toEqual({ ok: true, mensagem: RESPOSTA_GENERICA });
    expect(await semConta.json()).toEqual({ ok: true, mensagem: RESPOSTA_GENERICA });
    expect(enviados).toHaveLength(1);
    expect(enviados[0].to).toEqual([EMAIL]);
  });

  it("no KV fica o hash, não o token do link", async () => {
    const env = ambiente();
    await novoCliente(env);
    await pedirLink(env);
    const token = tokenDoUltimoEmail();
    const kv = (env as unknown as { PMIA_KV: ReturnType<typeof kvFalso> }).PMIA_KV;
    const tudo = [...kv.dados.entries()].map(([k, { v }]) => k + v).join("\n");
    expect(tudo).not.toContain(token);
    expect([...kv.dados.keys()].some((k) => k.startsWith("senha_reset:"))).toBe(true);
  });

  it(`no máximo ${MAX_PEDIDOS_POR_EMAIL} e-mails por hora para o mesmo endereço`, async () => {
    const env = ambiente();
    await novoCliente(env);
    for (let i = 0; i < MAX_PEDIDOS_POR_EMAIL + 2; i++) expect((await pedirLink(env)).status).toBe(200);
    expect(enviados).toHaveLength(MAX_PEDIDOS_POR_EMAIL);
  });

  it("o mesmo IP pedindo sem parar é freado", async () => {
    const env = ambiente();
    const status: number[] = [];
    for (let i = 0; i < 8; i++) status.push((await pedirLink(env, `x${i}@x.com`, "9.9.9.9")).status);
    expect(status.slice(0, 6).every((s) => s === 200)).toBe(true);
    expect(status.at(-1)).toBe(429);
  });

  it("sem e-mail configurado, diz com clareza em vez de fingir que mandou", async () => {
    const env = ambiente({ RESEND_API_KEY: "" });
    const r = await pedirLink(env);
    expect(r.status).toBe(503);
    expect(((await r.json()) as { semEmail: boolean }).semEmail).toBe(true);
  });

  it("instalação sem contas não tem a rota", async () => {
    expect((await pedirLink(ambiente({ PMIA_CONTAS: "" }))).status).toBe(404);
  });

  it("as duas rotas passam pela trava de bloqueio (quem pede não tem sessão)", () => {
    expect(rotaSempreAberta("/api/esqueci-senha")).toBe(true);
    expect(rotaSempreAberta("/api/redefinir-senha")).toBe(true);
  });
});

describe("usar o link", () => {
  it("troca a senha: a nova entra, a antiga não", async () => {
    const env = ambiente();
    await novoCliente(env);
    await pedirLink(env);
    const r = await redefinir(env, tokenDoUltimoEmail());
    expect(r.status).toBe(200);
    expect((await entra(env, "senha-nova-123")).status).toBe(200);
    expect((await entra(env, "senha-antiga-1")).status).toBe(401);
  });

  it("o link vale UMA vez", async () => {
    const env = ambiente();
    await novoCliente(env);
    await pedirLink(env);
    const token = tokenDoUltimoEmail();
    expect((await redefinir(env, token)).status).toBe(200);
    expect((await redefinir(env, token, "outra-senha-456")).status).toBe(400);
    expect((await entra(env, "outra-senha-456")).status).toBe(401);
  });

  it("o link expira em 1 hora", async () => {
    const env = ambiente();
    await novoCliente(env);
    await pedirLink(env);
    const token = tokenDoUltimoEmail();
    vi.setSystemTime(Date.now() + (VALIDADE_DO_LINK_S + 1) * 1000);
    expect((await redefinir(env, token)).status).toBe(400);
  });

  it("senha curta não queima o link", async () => {
    const env = ambiente();
    await novoCliente(env);
    await pedirLink(env);
    const token = tokenDoUltimoEmail();
    expect((await redefinir(env, token, "curta")).status).toBe(400);
    expect((await redefinir(env, token)).status).toBe(200);
  });

  it("token inventado não passa", async () => {
    const env = ambiente();
    await novoCliente(env);
    expect((await redefinir(env, "a".repeat(43))).status).toBe(400);
    expect((await redefinir(env, "")).status).toBe(400);
  });

  it("derruba as sessões abertas com a senha antiga; a nova entrada funciona", async () => {
    const env = ambiente();
    const sessaoAntiga = await novoCliente(env);
    expect((await minhaConta({ request: get("https://app/api/minha-conta", sessaoAntiga), env } as never)).status).toBe(200);

    vi.setSystemTime(Date.now() + 60_000);
    await pedirLink(env);
    await redefinir(env, tokenDoUltimoEmail());
    expect((await minhaConta({ request: get("https://app/api/minha-conta", sessaoAntiga), env } as never)).status).toBe(401);

    const nova = ((await (await entra(env, "senha-nova-123")).json()) as { token: string }).token;
    expect((await minhaConta({ request: get("https://app/api/minha-conta", nova), env } as never)).status).toBe(200);
  });

  it("trocar a senha em Minha conta NÃO derruba a própria sessão", async () => {
    const env = ambiente();
    const sessao = await novoCliente(env);
    vi.setSystemTime(Date.now() + 60_000);
    const r = await minhaConta({
      request: post("https://app/api/minha-conta", { senhaAtual: "senha-antiga-1", senhaNova: "senha-nova-123" }, sessao),
      env,
    } as never);
    expect(r.status).toBe(200);
    expect((await minhaConta({ request: get("https://app/api/minha-conta", sessao), env } as never)).status).toBe(200);
  });
});

describe("o e-mail", () => {
  it("escapa o nome no HTML e traz o link e o prazo", () => {
    const m = emailDeRedefinicaoDeSenha({ nome: "<b>Ana</b>", link: "https://app/redefinir-senha?token=abc", minutos: 60 });
    expect(m.html).not.toContain("<b>Ana</b>");
    expect(m.html).toContain("&lt;b&gt;Ana&lt;/b&gt;");
    expect(m.texto).toContain("https://app/redefinir-senha?token=abc");
    expect(m.texto).toContain("60 minutos");
  });
});
