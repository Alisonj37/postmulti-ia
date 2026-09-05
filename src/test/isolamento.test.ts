import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { kvDaConta, prefixoDaConta } from "../../cf-shared/kvDaConta";
import { onRequest as chaves } from "../../functions/api/keys";
import { onRequest as cadastrar } from "../../functions/api/cadastrar";
import { onRequest as adminContas } from "../../functions/api/admin/contas";
import { signSession } from "../../cf-shared/session";

// O dado de um cliente não pode aparecer para outro. É a única coisa neste
// projeto cujo erro não faz barulho nenhum: nada quebra, nada dá erro — só
// aparece a chave de API errada para a pessoa errada.

const SENHA_DO_SERVIDOR = "segredo-do-servidor";
const DONO = "dono@postmulti.com.br";

function kvFalso(inicial: Record<string, string> = {}) {
  const dados = new Map<string, string>(Object.entries(inicial));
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

describe("o KV visto de dentro de uma conta", () => {
  it("escreve e lê no pedaço da conta, e não na chave global", async () => {
    const kv = kvFalso();
    const daConta = kvDaConta(kv, "conta-a")!;
    await daConta.put("api_keys", '{"openai":"sk-do-cliente-a"}');

    expect(kv.dados.get("api_keys")).toBeUndefined();
    expect(kv.dados.get(`${prefixoDaConta("conta-a")}api_keys`)).toContain("sk-do-cliente-a");
    expect(await daConta.get("api_keys")).toContain("sk-do-cliente-a");
  });

  it("UMA CONTA NÃO ENXERGA A OUTRA", async () => {
    const kv = kvFalso();
    await kvDaConta(kv, "conta-a")!.put("api_keys", '{"openai":"sk-do-a"}');
    await kvDaConta(kv, "conta-b")!.put("api_keys", '{"openai":"sk-do-b"}');

    expect(await kvDaConta(kv, "conta-a")!.get("api_keys")).toContain("sk-do-a");
    expect(await kvDaConta(kv, "conta-b")!.get("api_keys")).toContain("sk-do-b");
  });

  it("CLIENTE NÃO HERDA AS CHAVES GLOBAIS DO DONO", async () => {
    // Sem esta regra, o cliente novo abriria o aplicativo já com a chave da
    // OpenAI do dono no lugar — e gastando o crédito dele.
    const kv = kvFalso({ api_keys: '{"openai":"sk-DO-DONO"}' });
    expect(await kvDaConta(kv, "conta-nova")!.get("api_keys")).toBeNull();
  });

  it("a conta do dono HERDA, para os dados dele não sumirem", async () => {
    const kv = kvFalso({ api_keys: '{"openai":"sk-DO-DONO"}' });
    const doDono = kvDaConta(kv, "conta-do-dono", { herdarGlobais: true })!;
    expect(await doDono.get("api_keys")).toContain("sk-DO-DONO");
  });

  it("o primeiro salvamento migra: a partir dali vale o novo", async () => {
    const kv = kvFalso({ api_keys: '{"openai":"antiga"}' });
    const doDono = kvDaConta(kv, "conta-do-dono", { herdarGlobais: true })!;
    await doDono.put("api_keys", '{"openai":"nova"}');
    expect(await doDono.get("api_keys")).toContain("nova");
  });

  it("APAGAR APAGA OS DOIS, senão o valor antigo ressuscita", async () => {
    const kv = kvFalso({ api_keys: '{"openai":"antiga"}' });
    const doDono = kvDaConta(kv, "conta-do-dono", { herdarGlobais: true })!;
    await doDono.put("api_keys", '{"openai":"nova"}');
    await doDono.delete!("api_keys");
    expect(await doDono.get("api_keys")).toBeNull();
  });

  it("a listagem devolve o nome que o chamador conhece, sem o prefixo", async () => {
    const kv = kvFalso();
    const daConta = kvDaConta(kv, "conta-a")!;
    await daConta.put("video_job:1", "{}");
    await daConta.put("video_job:2", "{}");
    await kvDaConta(kv, "conta-b")!.put("video_job:3", "{}");

    const { keys } = await daConta.list!({ prefix: "video_job:" });
    expect(keys.map((k) => k.name).sort()).toEqual(["video_job:1", "video_job:2"]);
  });

  it("sem conta, devolve o KV original — a instalação de dono único não muda", () => {
    const kv = kvFalso();
    expect(kvDaConta(kv, null)).toBe(kv);
    expect(kvDaConta(kv, "")).toBe(kv);
    expect(kvDaConta(undefined, "conta-a")).toBeUndefined();
  });
});

describe("dois clientes de verdade, pela rota das chaves", () => {
  const ambiente = () =>
    ({
      APP_PASSWORD: SENHA_DO_SERVIDOR,
      PMIA_CONTAS: "true",
      PMIA_DONO_EMAIL: DONO,
      PMIA_KV: kvFalso(),
    }) as unknown as Parameters<typeof chaves>[0]["env"];

  const json = (url: string, corpo: unknown, token?: string) =>
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(corpo),
    });

  async function clienteLiberado(env: Parameters<typeof chaves>[0]["env"], email: string) {
    const r = await cadastrar({ request: json("https://app/api/cadastrar", { email, senha: "senha-do-cliente" }), env });
    const { token, conta } = (await r.json()) as { token: string; conta: { id: string } };
    const dono = await signSession(SENHA_DO_SERVIDOR, 3600);
    await adminContas({
      request: json("https://app/api/admin/contas", { acao: "liberar", contaId: conta.id, dias: 30 }, dono),
      env,
    });
    return token;
  }

  it("A CHAVE DE API DE UM NÃO APARECE PARA O OUTRO", async () => {
    const env = ambiente();
    const a = await clienteLiberado(env, "a@x.com");
    const b = await clienteLiberado(env, "b@x.com");

    await chaves({ request: json("https://app/api/keys", { name: "OPENAI_API_KEY", value: "sk-do-a" }, a), env });
    await chaves({ request: json("https://app/api/keys", { name: "OPENAI_API_KEY", value: "sk-do-b" }, b), env });

    const lidasPorA = await chaves({ request: new Request("https://app/api/keys", { headers: { authorization: `Bearer ${a}` } }), env });
    const textoDeA = await lidasPorA.text();
    expect(textoDeA).toContain("sk-do-a");
    expect(textoDeA).not.toContain("sk-do-b");

    const lidasPorB = await chaves({ request: new Request("https://app/api/keys", { headers: { authorization: `Bearer ${b}` } }), env });
    const textoDeB = await lidasPorB.text();
    expect(textoDeB).toContain("sk-do-b");
    expect(textoDeB).not.toContain("sk-do-a");
  });

  it("cliente novo abre a tela de chaves VAZIA, mesmo havendo chave global antiga", async () => {
    const env = ambiente();
    await (env.PMIA_KV as unknown as ReturnType<typeof kvFalso>).put("api_keys", '{"OPENAI_API_KEY":"sk-DO-DONO"}');
    const novo = await clienteLiberado(env, "novo@x.com");
    const r = await chaves({ request: new Request("https://app/api/keys", { headers: { authorization: `Bearer ${novo}` } }), env });
    expect(await r.text()).not.toContain("sk-DO-DONO");
  });
});

// ============================================================================
// O placar da migração.
//
// Isolar cinquenta rotas de uma vez seria o tipo de mudança que ninguém
// consegue revisar. Este teste transforma o que falta numa lista explícita: uma
// rota nova que mexa no KV sem escopo QUEBRA AQUI, e cada rota convertida
// precisa sair da lista. O que era risco silencioso vira dívida contada.
// ============================================================================

/** Rotas que usam o KV global de propósito — não guardam dado de cliente. */
const GLOBAIS_DE_PROPOSITO = [
  "admin/contas.ts", // o cadastro de contas em si
  "cadastrar.ts", // idem, mais o limite por IP
  "entrar.ts", // limite de tentativas por IP
  "login.ts", // idem, entrada do dono
  "minha-conta.ts", // a própria conta
  "status.ts", // saúde da instalação, não de um cliente
];

/** Ainda por isolar. Esta lista só pode encolher. */
const PENDENTES = [
  "affiliate-links.ts",
  "automations.ts",
  "comment-rules.ts",
  "content-automations.ts",
  "direct-analytics.ts",
  "fetch-analytics.ts",
  "generate-image.ts",
  "hyperframes-assets.ts",
  "hyperframes-byteplus.ts",
  "hyperframes-script.ts",
  "hyperframes/[[path]].ts",
  "instagram-webhook.ts",
  "kie-generate.ts",
  "late-proxy.ts",
  "linkedin-accounts.ts",
  "linkedin-history.ts",
  "linkedin-publish.ts",
  "markupgo-template.ts",
  "max-agent.ts",
  "meta-accounts.ts",
  "meta-history.ts",
  "meta-oauth.ts",
  "meta-publish.ts",
  "meta-token-check.ts",
  "process-comment-queue.ts",
  "product-lookup.ts",
  "reformat-image.ts",
  "review-events.ts",
  "tiktok-accounts.ts",
  "tiktok-oauth.ts",
  "tiktok-publish.ts",
  "video-edit-run.ts",
  "video-edit-status.ts",
  "watch-instagram.ts",
  "wp-history.ts",
  "wp-publish.ts",
  "wp-sites.ts",
  "youtube-accounts.ts",
  "youtube-history.ts",
  "youtube-publish.ts",
];

function rotas(dir: string, base = ""): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return rotas(caminho, `${base}${nome}/`);
    return nome.endsWith(".ts") ? [`${base}${nome}`] : [];
  });
}

describe("o placar da migração para contas", () => {
  const dir = "functions/api";
  const todas = rotas(dir);
  // "env.PMIA_KV" é o uso de verdade; o nome solto aparece em comentário e em
  // declaração de tipo, que não leem nada.
  const usaKv = todas.filter((rota) => readFileSync(join(dir, rota), "utf-8").includes("env.PMIA_KV"));
  const semEscopo = usaKv.filter((rota) => !GLOBAIS_DE_PROPOSITO.includes(rota));

  it("nenhuma rota nova mexe no KV sem declarar o que faz", () => {
    // Se este teste falhou numa rota que você acabou de escrever: ou ela usa
    // kvDoPedido (e sai da lista), ou ela é global de propósito (e entra na
    // outra lista, com o motivo).
    expect(semEscopo.sort()).toEqual([...PENDENTES].sort());
  });

  it("as rotas já isoladas não voltam a ler o KV global", () => {
    // keys.ts, profiles.ts e media-library.ts foram convertidas: se alguma
    // voltar a tocar env.PMIA_KV direto, o isolamento delas foi desfeito.
    for (const rota of ["keys.ts", "profiles.ts", "media-library.ts"]) {
      const fonte = readFileSync(join(dir, rota), "utf-8");
      expect(fonte, `${rota} deixou de usar kvDoPedido`).toContain("kvDoPedido");
      expect(fonte, `${rota} voltou a ler o KV global`).not.toContain("env.PMIA_KV");
    }
  });
});
