import { describe, it, expect } from "vitest";
import { onRequest as v1me } from "../../functions/api/v1/me";
import { onRequest as minhaApiKey } from "../../functions/api/minha-api-key";
import { comLimiteDoPlano } from "../../cf-shared/travaDeLimite";
import { criarConta, liberarConta } from "../../cf-shared/contas";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { criarApiKey } from "../../cf-shared/pmiaApiKey";
import { signSession } from "../../cf-shared/session";

// A API DO POSTMULTI IA É DO PLANO AGENCY.
//
// O combinado é esse: a conta Pro não alcança o Content Studio, o Robô de
// Criativos, a Inteligência Viral — nem esta API. Como ela nasceu antes de
// existir plano no produto, chegou sem trava nenhuma: qualquer conta liberada
// emitia a chave e entrava.
//
// São DUAS portas e cada uma precisa da sua. A que emite a chave tem sessão e
// cai na tabela de rotas. A que usa a chave não tem sessão nenhuma — quem
// chega com PMIA API key não é reconhecido por `comLimiteDoPlano`, que o
// deixa seguir —, então a trava dela mora dentro de `autenticarApi`.

const SENHA = "segredo-do-servidor";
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

type Env = Parameters<typeof v1me>[0]["env"];

const ambiente = (kv: ReturnType<typeof kvFalso>) =>
  ({ APP_PASSWORD: SENHA, PMIA_CONTAS: "true", PMIA_DONO_EMAIL: DONO, PMIA_KV: kv }) as unknown as Env;

/** Cria a conta na faixa pedida e devolve conta, sessão e chave de API. */
async function contaCom(kv: ReturnType<typeof kvFalso>, email: string, plano: string) {
  const r = await criarConta(kv, { email, senha: "senha-do-cliente" });
  const conta = await liberarConta(kv, r.conta!, { dias: 30, plano });
  const doCliente = kvDaConta(kv, conta.id)!;
  const chave = await criarApiKey(kv, doCliente, conta.id, ["account:read"]);
  const sessao = await signSession(SENHA, 3600, conta.id);
  return { conta, token: chave!.token, sessao };
}

const comChave = (token: string) =>
  new Request("https://app.exemplo/api/v1/me", { headers: { authorization: `Bearer ${token}` } });

/** A rota de emitir, passando pela mesma trava do meio-de-caminho da produção. */
const emitir = (env: Env, sessao: string) =>
  comLimiteDoPlano(
    new Request("https://app.exemplo/api/minha-api-key", { headers: { authorization: `Bearer ${sessao}` } }),
    env,
    "/api/minha-api-key",
    () => minhaApiKey({
      request: new Request("https://app.exemplo/api/minha-api-key", { headers: { authorization: `Bearer ${sessao}` } }),
      env,
    }),
  );

describe("a porta que USA a chave", () => {
  it("recusa o Pro, dizendo qual plano abre", async () => {
    const kv = kvFalso();
    const { token } = await contaCom(kv, "pro@x.com", "pro-mensal");

    const r = await v1me({ request: comChave(token), env: ambiente(kv) });

    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ error: "plan_required", required_plan: "agency" });
  });

  it("recusa o gratuito", async () => {
    const kv = kvFalso();
    const { token } = await contaCom(kv, "free@x.com", "free");
    expect((await v1me({ request: comChave(token), env: ambiente(kv) })).status).toBe(403);
  });

  it("deixa o Agency passar", async () => {
    const kv = kvFalso();
    const { conta, token } = await contaCom(kv, "agency@x.com", "agency-anual");

    const r = await v1me({ request: comChave(token), env: ambiente(kv) });

    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ data: { tenant: { id: conta.id } } });
  });

  it("a chave emitida no Agency para de valer quando a conta cai para Pro", async () => {
    // A trava não pode morar só na emissão: a chave sobrevive à troca de plano.
    const kv = kvFalso();
    const { conta, token } = await contaCom(kv, "caiu@x.com", "agency-anual");
    expect((await v1me({ request: comChave(token), env: ambiente(kv) })).status).toBe(200);

    await liberarConta(kv, conta, { dias: 30, plano: "pro-mensal" });

    expect((await v1me({ request: comChave(token), env: ambiente(kv) })).status).toBe(403);
  });

  it("o dono passa, qualquer que seja o campo plano da conta dele", async () => {
    const kv = kvFalso();
    const { token } = await contaCom(kv, DONO, "free");
    expect((await v1me({ request: comChave(token), env: ambiente(kv) })).status).toBe(200);
  });
});

describe("a porta que EMITE a chave", () => {
  it("recusa o Pro antes de existir chave nenhuma", async () => {
    const kv = kvFalso();
    const { sessao } = await contaCom(kv, "pro2@x.com", "pro-mensal");

    const r = await emitir(ambiente(kv), sessao);

    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ recursoTrancado: "apiPropria" });
  });

  it("deixa o Agency emitir", async () => {
    const kv = kvFalso();
    const { sessao } = await contaCom(kv, "agency2@x.com", "agency-anual");
    expect((await emitir(ambiente(kv), sessao)).status).toBe(200);
  });
});

describe("a sessão do dono pela senha única", () => {
  it("não pertence a conta nenhuma e ainda assim emite", async () => {
    const kv = kvFalso();
    const r = await emitir(ambiente(kv), await signSession(SENHA, 3600));
    // Sem conta a rota responde 400 — o que importa aqui é que a TRANCA não
    // barrou antes: o dono não pode ser tratado como cliente gratuito.
    expect(r.status).not.toBe(403);
  });
});
