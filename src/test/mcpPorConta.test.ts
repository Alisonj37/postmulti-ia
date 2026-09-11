import { describe, it, expect } from "vitest";
import { onRequest as middleware } from "../../functions/_middleware";
import { criarTokenDaConta } from "../../cf-shared/mcpDaConta";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { criarConta, liberarConta, suspenderConta, lerConta } from "../../cf-shared/contas";
import { MEDIA_KEY } from "../../cf-shared/mediaLibrary";

// O servidor MCP pelo lado do cliente. Aqui a pergunta é uma só: a ferramenta
// que o cliente chama enxerga o acervo DELE, e não o de todo mundo.

const TOKEN_DO_DONO = "token-do-dono-no-cloudflare";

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

type Env = Parameters<typeof middleware>[0]["env"];

const ambiente = (kv: ReturnType<typeof kvFalso>) =>
  ({
    APP_PASSWORD: "senha-do-servidor",
    MCP_ACCESS_TOKEN: TOKEN_DO_DONO,
    PMIA_CONTAS: "true",
    PMIA_DONO_EMAIL: "dono@x.com",
    PMIA_KV: kv,
  }) as unknown as Env;

const chamar = (token: string, env: Env) =>
  middleware({
    request: new Request("https://app.exemplo/mcp-server", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_media_library", arguments: {} } }),
    }),
    env,
    next: async () => new Response("não deveria cair no site estático", { status: 500 }),
  });

const midia = (titulo: string) => [{ id: titulo, url: `https://cdn/${titulo}.png`, kind: "image", createdAt: 1 }];

/** Cria a conta, libera e devolve o token de MCP dela. */
async function clienteComMcp(kv: ReturnType<typeof kvFalso>, email: string, acervo: string) {
  const r = await criarConta(kv, { email, senha: "senha-do-cliente" });
  const conta = await liberarConta(kv, r.conta!, { dias: 30 });
  const doCliente = kvDaConta(kv, conta.id)!;
  await doCliente.put(MEDIA_KEY, JSON.stringify(midia(acervo)));
  const criado = await criarTokenDaConta(kv, doCliente, conta.id);
  return { conta, token: criado!.token };
}

async function textoDaResposta(r: Response): Promise<string> {
  const corpo = (await r.json()) as { result?: { content?: { text?: string }[] }; error?: { message?: string } };
  return corpo.error?.message || corpo.result?.content?.[0]?.text || JSON.stringify(corpo);
}

describe("o MCP de cada cliente enxerga só o cliente", () => {
  it("A FERRAMENTA DEVOLVE O ACERVO DE QUEM CHAMOU", async () => {
    const kv = kvFalso();
    const env = ambiente(kv);
    const a = await clienteComMcp(kv, "a@x.com", "foto-do-a");
    const b = await clienteComMcp(kv, "b@x.com", "foto-do-b");

    const respostaDeA = await textoDaResposta(await chamar(a.token, env));
    expect(respostaDeA).toContain("foto-do-a");
    expect(respostaDeA).not.toContain("foto-do-b");

    const respostaDeB = await textoDaResposta(await chamar(b.token, env));
    expect(respostaDeB).toContain("foto-do-b");
    expect(respostaDeB).not.toContain("foto-do-a");
  });

  it("token de cliente funciona mesmo sem segredo global do dono", async () => {
    const kv = kvFalso();
    const env = { ...ambiente(kv), MCP_ACCESS_TOKEN: undefined } as Env;
    const cliente = await clienteComMcp(kv, "sem-global@x.com", "foto-do-cliente");

    const resposta = await chamar(cliente.token, env);
    expect(resposta.status).toBe(200);
    expect(await textoDaResposta(resposta)).toContain("foto-do-cliente");
  });

  it("o cliente NÃO vê o acervo antigo do dono, que mora na chave global", async () => {
    const kv = kvFalso();
    const env = ambiente(kv);
    await kv.put(MEDIA_KEY, JSON.stringify(midia("foto-DO-DONO")));
    const cliente = await clienteComMcp(kv, "novo@x.com", "foto-do-novo");

    expect(await textoDaResposta(await chamar(cliente.token, env))).not.toContain("foto-DO-DONO");
  });

  it("o token do dono continua enxergando o KV inteiro, como sempre", async () => {
    // Nada do que foi feito aqui pode tirar o acesso de quem já usava o MCP.
    const kv = kvFalso();
    const env = ambiente(kv);
    await kv.put(MEDIA_KEY, JSON.stringify(midia("foto-DO-DONO")));

    expect(await textoDaResposta(await chamar(TOKEN_DO_DONO, env))).toContain("foto-DO-DONO");
  });
});

describe("o MCP respeita o plano", () => {
  it("CONTA SUSPENSA NÃO USA O MCP, e ouve o motivo", async () => {
    // Sem isto, bloquear alguém pela tela deixaria a porta dos bastidores
    // aberta — que é a porta com 84 ferramentas.
    const kv = kvFalso();
    const env = ambiente(kv);
    const cliente = await clienteComMcp(kv, "atrasado@x.com", "foto");
    await suspenderConta(kv, (await lerConta(kv, cliente.conta.id))!, "Pagamento em atraso.");

    const r = await chamar(cliente.token, env);
    expect(r.status).toBe(401);
    expect(await textoDaResposta(r)).toBe("Pagamento em atraso.");
  });

  it("token revogado deixa de valer na hora", async () => {
    const kv = kvFalso();
    const env = ambiente(kv);
    const cliente = await clienteComMcp(kv, "c@x.com", "foto");
    // Gerar de novo revoga o anterior.
    await criarTokenDaConta(kv, kvDaConta(kv, cliente.conta.id)!, cliente.conta.id);

    expect((await chamar(cliente.token, env)).status).toBe(401);
  });

  it("conta apagada leva o token junto", async () => {
    const kv = kvFalso();
    const env = ambiente(kv);
    const cliente = await clienteComMcp(kv, "d@x.com", "foto");
    kv.dados.delete(`conta:${cliente.conta.id}`);

    expect((await chamar(cliente.token, env)).status).toBe(401);
  });

  it("token inventado não entra", async () => {
    const kv = kvFalso();
    expect((await chamar("pmia_invencao", ambiente(kv))).status).toBe(401);
  });
});
