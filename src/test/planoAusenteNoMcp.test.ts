import { describe, it, expect } from "vitest";
import { onRequest as middleware } from "../../functions/_middleware";
import { criarTokenDaConta } from "../../cf-shared/mcpDaConta";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { criarConta, liberarConta } from "../../cf-shared/contas";
import { chaveDoUso, mesDe, LIMITES } from "../../cf-shared/limitesDoPlano";
import { planoEfetivo } from "../../cf-shared/recursosDoPlano";

// NÃO HAVER CONTA NÃO É SER GRATUITO.
//
// As duas travas do MCP — recurso e volume — liam o mesmo `PMIA_ACCOUNT_PLAN`
// e discordavam do que a ausência dele significava. A de recurso pulava; a de
// volume mandava o `undefined` para `faixaDaConta`, que devolve a faixa padrão,
// e o dono ouvia "15 de 15 publicações usadas neste mês" no próprio produto.
//
// Estes testes são sobre essa distinção, e não sobre o valor dos tetos.

const TOKEN_DO_DONO = "token-mestre-do-dono";
const TETO_FREE = LIMITES.free.posts!;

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

/** Chama uma ferramenta do MCP e devolve o texto cru da resposta. */
async function chamarFerramenta(env: Env, token: string, name: string, args: Record<string, unknown> = {}) {
  const r = await middleware({
    request: new Request("https://app.exemplo/mcp-server", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
    env,
    next: async () => new Response("não deveria cair no site estático", { status: 500 }),
  });
  return await r.text();
}

/** Deixa o mês corrente já estourado no teto do gratuito. */
async function mesEstourado(kv: { put: (k: string, v: string) => Promise<void> }) {
  await kv.put(
    chaveDoUso(mesDe()),
    JSON.stringify({ posts: { facebook: TETO_FREE, instagram: TETO_FREE }, ia: 0 }),
  );
}

/** A recusa da trava de volume tem uma cara só: "N de N". */
const recusouPorVolume = (texto: string) => /\d+ de \d+/.test(texto);

describe("plano ausente no MCP não é plano gratuito", () => {
  it("o dono pelo token mestre publica com o mês do gratuito já estourado", async () => {
    const kv = kvFalso();
    await mesEstourado(kv);

    const texto = await chamarFerramenta(ambiente(kv), TOKEN_DO_DONO, "publish_to_meta", {
      targets: ["facebook"],
      caption: "teste",
    });

    // A ferramenta vai falhar por falta de conta conectada — o que importa é
    // que ela CHEGOU a rodar, em vez de morrer na trava de volume.
    expect(recusouPorVolume(texto)).toBe(false);
  });

  it("o cliente gratuito continua barrado no mesmo mês estourado", async () => {
    const kv = kvFalso();
    const r = await criarConta(kv, { email: "cliente@x.com", senha: "senha-do-cliente" });
    const conta = await liberarConta(kv, r.conta!, { dias: 30 });
    const doCliente = kvDaConta(kv, conta.id)!;
    await mesEstourado(doCliente);
    const criado = await criarTokenDaConta(kv, doCliente, conta.id);

    const texto = await chamarFerramenta(ambiente(kv), criado!.token, "publish_to_meta", {
      targets: ["facebook"],
      caption: "teste",
    });

    expect(recusouPorVolume(texto)).toBe(true);
  });

  it("o cliente com o campo `plano` vazio é gratuito, e não ilimitado", async () => {
    const kv = kvFalso();
    const r = await criarConta(kv, { email: "semplano@x.com", senha: "senha-do-cliente" });
    const conta = await liberarConta(kv, r.conta!, { dias: 30 });
    const doCliente = kvDaConta(kv, conta.id)!;
    const criado = await criarTokenDaConta(kv, doCliente, conta.id);

    // A tranca de RECURSO é a outra metade do mesmo engano: com o campo vazio
    // chegando como `undefined`, ela era pulada e o Content Studio abria para
    // quem não pagou.
    const texto = await chamarFerramenta(ambiente(kv), criado!.token, "create_article", { topic: "x" });

    expect(texto).toContain("Content Studio");
  });
});

describe("planoEfetivo responde sempre com uma faixa", () => {
  const casos: Array<[string, Parameters<typeof planoEfetivo>[0]]> = [
    ["sem identidade", null],
    ["sem conta (o dono pela senha única)", { conta: null }],
    ["conta com o campo plano vazio", { conta: { plano: "" }, dono: false, donoConfigurado: true }],
    ["conta sem o campo plano", { conta: {}, dono: false, donoConfigurado: true }],
  ];

  // `undefined` daqui vira a faixa padrão lá na frente, em `faixaDaConta`. Foi
  // assim que "não há conta" virou "gratuito" sem ninguém escrever isso.
  it.each(casos)("%s devolve texto, nunca vazio", (_nome, identidade) => {
    const plano = planoEfetivo(identidade);
    expect(typeof plano).toBe("string");
    expect(plano).not.toBe("");
  });

  it("sem conta é sem teto, e conta sem plano é gratuita", () => {
    expect(planoEfetivo({ conta: null })).toBe("agency");
    expect(planoEfetivo({ conta: { plano: "" }, dono: false, donoConfigurado: true })).toBe("free");
  });
});
