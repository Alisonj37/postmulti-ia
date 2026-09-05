import { describe, it, expect } from "vitest";
import {
  chaveDaImpressao,
  contaDoToken,
  criarTokenDaConta,
  gerarToken,
  impressaoDo,
  lerMeuToken,
  revogarTokenDaConta,
} from "../../cf-shared/mcpDaConta";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { onRequest as meuMcp } from "../../functions/api/meu-mcp";
import { onRequest as cadastrar } from "../../functions/api/cadastrar";
import { onRequest as adminContas } from "../../functions/api/admin/contas";
import { signSession } from "../../cf-shared/session";

// O servidor MCP tem 84 ferramentas: publicar, apagar vídeo, editar site. Um
// token único para todos os clientes significaria cada um trabalhando sobre os
// dados de todos.

const SENHA_DO_SERVIDOR = "segredo-do-servidor";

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

describe("o token do MCP", () => {
  it("nasce com prefixo reconhecível e tamanho de chave, não de senha", () => {
    const t = gerarToken();
    expect(t.startsWith("pmia_")).toBe(true);
    expect(t.length).toBeGreaterThan(40);
    expect(gerarToken()).not.toBe(t);
  });

  it("O TOKEN NÃO FICA GUARDADO — só a impressão dele", async () => {
    const kv = kvFalso();
    const daConta = kvDaConta(kv, "conta-a")!;
    const criado = await criarTokenDaConta(kv, daConta, "conta-a");
    expect(criado).not.toBeNull();

    // Vazar a base não pode entregar acesso a ninguém.
    const tudo = [...kv.dados.values()].join("|");
    expect(tudo).not.toContain(criado!.token);
    expect(tudo).toContain(await impressaoDo(criado!.token));
  });

  it("o token encontra a conta dele", async () => {
    const kv = kvFalso();
    const criado = await criarTokenDaConta(kv, kvDaConta(kv, "conta-a")!, "conta-a");
    expect(await contaDoToken(kv, criado!.token)).toBe("conta-a");
  });

  it("token inventado não encontra conta nenhuma", async () => {
    const kv = kvFalso();
    await criarTokenDaConta(kv, kvDaConta(kv, "conta-a")!, "conta-a");
    expect(await contaDoToken(kv, "pmia_qualquer-coisa")).toBeNull();
    expect(await contaDoToken(kv, "sem-prefixo")).toBeNull();
  });

  it("GERAR DE NOVO MATA O ANTERIOR", async () => {
    // Dois tokens vivos para a mesma conta seriam um deles esquecido em algum
    // lugar, valendo para sempre.
    const kv = kvFalso();
    const daConta = kvDaConta(kv, "conta-a")!;
    const primeiro = await criarTokenDaConta(kv, daConta, "conta-a");
    const segundo = await criarTokenDaConta(kv, daConta, "conta-a");

    expect(await contaDoToken(kv, primeiro!.token)).toBeNull();
    expect(await contaDoToken(kv, segundo!.token)).toBe("conta-a");
  });

  it("revogar apaga dos dois lugares", async () => {
    const kv = kvFalso();
    const daConta = kvDaConta(kv, "conta-a")!;
    const criado = await criarTokenDaConta(kv, daConta, "conta-a");
    const impressao = await impressaoDo(criado!.token);

    expect(await revogarTokenDaConta(kv, daConta)).toBe(true);
    expect(kv.dados.get(chaveDaImpressao(impressao))).toBeUndefined();
    expect(await lerMeuToken(daConta)).toBeNull();
    expect(await contaDoToken(kv, criado!.token)).toBeNull();
  });

  it("o token de um cliente não é o do outro", async () => {
    const kv = kvFalso();
    const a = await criarTokenDaConta(kv, kvDaConta(kv, "conta-a")!, "conta-a");
    const b = await criarTokenDaConta(kv, kvDaConta(kv, "conta-b")!, "conta-b");
    expect(await contaDoToken(kv, a!.token)).toBe("conta-a");
    expect(await contaDoToken(kv, b!.token)).toBe("conta-b");
  });
});

describe("a rota /api/meu-mcp", () => {
  type Env = Parameters<typeof meuMcp>[0]["env"];
  const ambiente = () =>
    ({
      APP_PASSWORD: SENHA_DO_SERVIDOR,
      PMIA_CONTAS: "true",
      PMIA_DONO_EMAIL: "dono@x.com",
      PMIA_KV: kvFalso(),
    }) as unknown as Env;

  const pedir = (metodo: string, token?: string) =>
    new Request("https://app.exemplo/api/meu-mcp", {
      method: metodo,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  async function clienteLiberado(env: Env) {
    const r = await cadastrar({
      request: new Request("https://app/api/cadastrar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "cliente@x.com", senha: "senha-do-cliente" }),
      }),
      env,
    });
    const { token, conta } = (await r.json()) as { token: string; conta: { id: string } };
    const dono = await signSession(SENHA_DO_SERVIDOR, 3600);
    await adminContas({
      request: new Request("https://app/api/admin/contas", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${dono}` },
        body: JSON.stringify({ acao: "liberar", contaId: conta.id, dias: 30 }),
      }),
      env,
    });
    return token;
  }

  it("sem sessão, 401", async () => {
    expect((await meuMcp({ request: pedir("GET"), env: ambiente() })).status).toBe(401);
  });

  it("antes de gerar, diz que não há token", async () => {
    const env = ambiente();
    const sessao = await clienteLiberado(env);
    const corpo = (await (await meuMcp({ request: pedir("GET", sessao), env })).json()) as { token: unknown; url: string };
    expect(corpo.token).toBeNull();
    expect(corpo.url).toContain("/mcp-server");
  });

  it("O TOKEN APARECE UMA VEZ, e o GET seguinte só mostra o prefixo", async () => {
    const env = ambiente();
    const sessao = await clienteLiberado(env);

    const criado = (await (await meuMcp({ request: pedir("POST", sessao), env })).json()) as { token: string; aviso: string };
    expect(criado.token.startsWith("pmia_")).toBe(true);
    expect(criado.aviso).toMatch(/não aparece de novo/i);

    const depois = (await (await meuMcp({ request: pedir("GET", sessao), env })).json()) as {
      token: { prefixo: string };
    };
    expect(depois.token.prefixo.endsWith("…")).toBe(true);
    expect(JSON.stringify(depois)).not.toContain(criado.token);
  });

  it("revogar tira o token do ar", async () => {
    const env = ambiente();
    const sessao = await clienteLiberado(env);
    const criado = (await (await meuMcp({ request: pedir("POST", sessao), env })).json()) as { token: string };
    await meuMcp({ request: pedir("DELETE", sessao), env });

    expect(await contaDoToken(env.PMIA_KV, criado.token)).toBeNull();
    const depois = (await (await meuMcp({ request: pedir("GET", sessao), env })).json()) as { token: unknown };
    expect(depois.token).toBeNull();
  });

  it("fora do regime de contas, a rota não promete nada", async () => {
    const env = ambiente();
    (env as Record<string, unknown>).PMIA_CONTAS = undefined;
    expect(await (await meuMcp({ request: pedir("GET"), env })).json()).toEqual({ contas: false });
  });
});
