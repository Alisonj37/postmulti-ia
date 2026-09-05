import { describe, it, expect } from "vitest";
import { bloquearSeNaoLiberado, rotaSempreAberta, ROTAS_SEMPRE_ABERTAS } from "../../cf-shared/bloqueio";
import { onRequest as cadastrar } from "../../functions/api/cadastrar";
import { onRequest as adminContas } from "../../functions/api/admin/contas";
import { signSession } from "../../cf-shared/session";
import { readFileSync } from "node:fs";

// A trava do plano. Sem ela, "liberar" seria um enfeite no painel: a conta
// aguardando entraria e usaria tudo do mesmo jeito.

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

const json = (url: string, corpo: unknown, token?: string) =>
  new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(corpo),
  });

const pedido = (caminho: string, token?: string) =>
  new Request(`https://app.exemplo${caminho}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });

async function clienteNovo(env: Env, email = "cliente@x.com") {
  const r = await cadastrar({ request: json("https://app/api/cadastrar", { email, senha: "senha-do-cliente" }), env });
  return (await r.json()) as { token: string; conta: { id: string } };
}

const liberar = (env: Env, contaId: string, dias = 30) =>
  signSession(SENHA_DO_SERVIDOR, 3600).then((dono) =>
    adminContas({ request: json("https://app/api/admin/contas", { acao: "liberar", contaId, dias }, dono), env }),
  );

describe("a conta aguardando liberação NÃO usa o aplicativo", () => {
  it("uma rota qualquer é travada com 403 e o motivo em português", async () => {
    const env = ambiente();
    const { token } = await clienteNovo(env);
    const r = await bloquearSeNaoLiberado(pedido("/api/keys", token), env, "/api/keys");
    expect(r?.status).toBe(403);
    const corpo = (await r!.json()) as { motivo: string; texto: string; bloqueado: boolean };
    expect(corpo).toMatchObject({ bloqueado: true, motivo: "aguardando-liberacao" });
    expect(corpo.texto).toMatch(/aguardando a liberação/i);
  });

  it("DEPOIS DE LIBERAR, a mesma rota passa", async () => {
    const env = ambiente();
    const { token, conta } = await clienteNovo(env);
    await liberar(env, conta.id);
    expect(await bloquearSeNaoLiberado(pedido("/api/keys", token), env, "/api/keys")).toBeNull();
  });

  it("suspensa trava de novo, com o texto que o dono escreveu", async () => {
    const env = ambiente();
    const { token, conta } = await clienteNovo(env);
    await liberar(env, conta.id);
    const dono = await signSession(SENHA_DO_SERVIDOR, 3600);
    await adminContas({
      request: json("https://app/api/admin/contas", { acao: "suspender", contaId: conta.id, observacao: "Pagamento em atraso." }, dono),
      env,
    });
    const r = await bloquearSeNaoLiberado(pedido("/api/keys", token), env, "/api/keys");
    expect((await r!.json()) as { texto: string }).toMatchObject({ texto: "Pagamento em atraso.", motivo: "suspensa" });
  });
});

describe("o que a trava NÃO pode pegar", () => {
  it("as rotas que explicam o bloqueio continuam abertas", async () => {
    // Se a trava pegasse a rota que conta o motivo, a tela mostraria erro seco
    // e o suporte viraria adivinhação.
    const env = ambiente();
    const { token } = await clienteNovo(env);
    for (const caminho of ROTAS_SEMPRE_ABERTAS) {
      expect(await bloquearSeNaoLiberado(pedido(caminho, token), env, caminho), caminho).toBeNull();
    }
  });

  it("A ENTRADA DO DONO PELA SENHA CONTINUA ABERTA — é a saída de emergência", () => {
    // Se PMIA_DONO_EMAIL não bater com o e-mail cadastrado, o dono vira um
    // cliente aguardando liberação. Esta rota é como ele volta a entrar.
    expect(ROTAS_SEMPRE_ABERTAS).toContain("/api/login");
  });

  it("o painel do dono nunca é travado", () => {
    expect(rotaSempreAberta("/api/admin/contas")).toBe(true);
    expect(rotaSempreAberta("/api/keys")).toBe(false);
  });

  it("O DONO NUNCA É BLOQUEADO — nem pela própria conta", async () => {
    // Um dono trancado pelo sistema não teria como destrancar ninguém.
    const env = ambiente();
    const { token } = await clienteNovo(env, DONO);
    expect(await bloquearSeNaoLiberado(pedido("/api/keys", token), env, "/api/keys")).toBeNull();

    const porSenha = await signSession(SENHA_DO_SERVIDOR, 3600);
    expect(await bloquearSeNaoLiberado(pedido("/api/keys", porSenha), env, "/api/keys")).toBeNull();
  });

  it("REQUISIÇÃO SEM SESSÃO PASSA — quem decide é a rota", async () => {
    // Do contrário a trava quebraria as rotas públicas (webhook do Instagram,
    // checagem de saúde) sem ter nada a ver com plano nenhum.
    const env = ambiente();
    expect(await bloquearSeNaoLiberado(pedido("/api/instagram-webhook"), env, "/api/instagram-webhook")).toBeNull();
  });

  it("fora do regime de contas, a trava não faz nada", async () => {
    // É o que garante que a instalação de hoje continue igual.
    const env = ambiente({ PMIA_CONTAS: undefined });
    const porSenha = await signSession(SENHA_DO_SERVIDOR, 3600);
    expect(await bloquearSeNaoLiberado(pedido("/api/keys", porSenha), env, "/api/keys")).toBeNull();
  });

  it("o que não é /api/ nem passa por aqui", async () => {
    const env = ambiente();
    const { token } = await clienteNovo(env);
    expect(await bloquearSeNaoLiberado(pedido("/", token), env, "/")).toBeNull();
    expect(await bloquearSeNaoLiberado(pedido("/configuracoes", token), env, "/configuracoes")).toBeNull();
  });
});

describe("a trava está ligada onde toda requisição passa", () => {
  it("o middleware chama a trava antes de entregar a requisição à rota", () => {
    // Um teste de unidade não prova que a trava foi PLUGADA. Este confere o fio.
    const fonte = readFileSync("functions/_middleware.ts", "utf-8");
    expect(fonte).toContain("bloquearSeNaoLiberado");
    const chamada = fonte.indexOf("bloquearSeNaoLiberado(request, env, path)");
    const segue = fonte.indexOf("return context.next();", chamada);
    expect(chamada, "a trava sumiu do middleware").toBeGreaterThan(0);
    expect(segue, "a trava precisa vir ANTES de seguir para a rota").toBeGreaterThan(chamada);
  });
});
