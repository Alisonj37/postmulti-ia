import { describe, it, expect, vi } from "vitest";
import {
  chaveGuardada,
  chaveZernio,
  chaveZernioDaConta,
  podeHerdarChaveDoDono,
  type ZernioEnv,
} from "../../cf-shared/chavesDaConta";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { onRequest as analytics } from "../../functions/api/fetch-analytics";
import { criarConta, liberarConta } from "../../cf-shared/contas";
import { signSession } from "../../cf-shared/session";

// O isolamento do KV resolveu o dado GUARDADO. Estas provas são do outro
// caminho: a chave de serviço que mora em variável de ambiente — única por
// instalação, e do dono. Com ela, o cliente lia as contas conectadas do dono
// sem nunca tocar no KV de ninguém.

const CHAVE_DO_DONO = "zernio-DO-DONO";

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

// Anotados de propósito: sem o tipo, `semContas` fica com uma forma estreita
// demais e o TypeScript recusa passá-lo onde se espera o ambiente inteiro.
const comContas: ZernioEnv = { PMIA_CONTAS: "true", PMIA_DONO_EMAIL: "dono@x.com", ZERNIO_API_KEY: CHAVE_DO_DONO };
const semContas: ZernioEnv = { ZERNIO_API_KEY: CHAVE_DO_DONO };

const identidadeDe = (dono: boolean) =>
  ({
    conta: { id: "c1", email: "x@x.com", nome: "X", criadaEm: 1, estado: "ativa" as const },
    dono,
    veredito: { liberado: true, motivo: "ativa" as const, texto: "ok" },
  }) as never;

describe("a chave do Zernio é de quem pediu", () => {
  it("O CLIENTE NÃO HERDA A CHAVE DO DONO — nem quando não tem a dele", async () => {
    // É este vazamento que apareceu em produção: todo cliente listava as contas
    // conectadas do dono, porque a chamada saía com a chave dele.
    const kv = kvFalso();
    expect(await chaveZernio(comContas, kvDaConta(kv, "c1"), identidadeDe(false))).toBe("");
  });

  it("o cliente usa a chave QUE ELE cadastrou", async () => {
    const kv = kvFalso();
    const dele = kvDaConta(kv, "c1")!;
    await dele.put("api_keys", JSON.stringify({ zernio: "zernio-do-cliente" }));
    expect(await chaveZernio(comContas, dele, identidadeDe(false))).toBe("zernio-do-cliente");
  });

  it("o dono herda a variável de ambiente, que é dele", async () => {
    const kv = kvFalso();
    expect(await chaveZernio(comContas, kvDaConta(kv, "dono"), identidadeDe(true))).toBe(CHAVE_DO_DONO);
  });

  it("a chave cadastrada pelo dono vence a variável de ambiente", async () => {
    const kv = kvFalso();
    const dele = kvDaConta(kv, "dono")!;
    await dele.put("api_keys", JSON.stringify({ zernio: "a-mais-nova" }));
    expect(await chaveZernio(comContas, dele, identidadeDe(true))).toBe("a-mais-nova");
  });

  it("fora do regime de contas, nada muda", async () => {
    // A instalação de dono único sempre usou a variável de ambiente.
    expect(await chaveZernio(semContas, kvFalso(), null)).toBe(CHAVE_DO_DONO);
  });

  it("na varredura sem sessão, cada conta usa a dela — e só a dela", async () => {
    const kv = kvFalso();
    const daConta = kvDaConta(kv, "c1")!;
    await daConta.put("api_keys", JSON.stringify({ zernio: "do-cliente" }));

    expect(await chaveZernioDaConta(comContas, daConta, "c1")).toBe("do-cliente");
    expect(await chaveZernioDaConta(comContas, kvDaConta(kv, "c2"), "c2")).toBe("");
    // Sem conta é a passada única da instalação de dono único.
    expect(await chaveZernioDaConta(comContas, kv, null)).toBe(CHAVE_DO_DONO);
  });

  it("chave guardada some quando o JSON está torto, sem derrubar a rota", async () => {
    const kv = kvFalso();
    kv.dados.set("api_keys", "{ isto não é json");
    expect(await chaveGuardada(kv, "zernio")).toBe("");
  });
});

describe("quem pode cair na chave paga do dono", () => {
  it("o cliente NÃO pode — a fatura é de outra pessoa", () => {
    // Vale para BytePlus e RapidAPI do mesmo jeito: um cliente caindo na
    // variável de ambiente geraria vídeo com o crédito do dono.
    expect(podeHerdarChaveDoDono(comContas, identidadeDe(false))).toBe(false);
  });

  it("o dono pode, e a instalação sem contas também", () => {
    expect(podeHerdarChaveDoDono(comContas, identidadeDe(true))).toBe(true);
    expect(podeHerdarChaveDoDono(comContas, null)).toBe(true);
    expect(podeHerdarChaveDoDono(semContas, identidadeDe(false))).toBe(true);
  });
});

describe("o painel de um cliente novo nasce zerado", () => {
  it("SEM CHAVE, O CLIENTE VÊ 'NENHUMA CONTA' — e não os números do dono", async () => {
    const kv = kvFalso();
    const env = {
      APP_PASSWORD: "senha-do-servidor",
      PMIA_CONTAS: "true",
      PMIA_DONO_EMAIL: "dono@x.com",
      ZERNIO_API_KEY: CHAVE_DO_DONO,
      PMIA_KV: kv,
    } as unknown as Parameters<typeof analytics>[0]["env"];

    const criada = await criarConta(kv, { email: "novo@x.com", senha: "senha-do-cliente" });
    const conta = await liberarConta(kv, criada.conta!, { dias: 30 });
    const token = await signSession("senha-do-servidor", 3600, conta.id);

    // Se a chave global vazasse para cá, isto viraria uma chamada de verdade ao
    // Zernio com a chave do dono.
    const buscar = vi.fn(async () => new Response("{}", { status: 200 }));
    const antes = globalThis.fetch;
    globalThis.fetch = buscar as unknown as typeof fetch;
    try {
      const r = await analytics({
        request: new Request("https://app.exemplo/api/fetch-analytics", {
          headers: { authorization: `Bearer ${token}` },
        }),
        env,
      });
      expect(await r.json()).toMatchObject({ noAccounts: true });
      expect(buscar, "não pode ter chamado o Zernio").not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = antes;
    }
  });
});
