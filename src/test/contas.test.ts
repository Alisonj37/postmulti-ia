import { describe, it, expect } from "vitest";
import {
  autenticar,
  avaliarConta,
  chaveDaConta,
  criarConta,
  ehDono,
  emailValido,
  lerConta,
  lerContaPorEmail,
  liberarConta,
  listarContas,
  pastaDaConta,
  reativarConta,
  semSegredos,
  suspenderConta,
  trocarSenha,
  type Conta,
} from "../../cf-shared/contas";
import { signSession, sessaoDaRequisicao } from "../../cf-shared/session";

// Cada teste aqui guarda uma das duas coisas que não podem dar errado num
// aplicativo com vários clientes: um cliente ver o dado do outro, ou alguém
// usar sem o dono ter liberado.

const DIA = 24 * 60 * 60;

function kvFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    get: async (k: string) => dados.get(k) ?? null,
    put: async (k: string, v: string) => void dados.set(k, v),
    list: async ({ prefix }: { prefix: string }) => ({
      keys: [...dados.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
    }),
  };
}

const cadastro = { email: "Joao@Padaria.com.br", senha: "senha-do-joao", nome: "João" };

async function contaCriada(kv = kvFalso()) {
  const r = await criarConta(kv, cadastro);
  if (!r.ok) throw new Error(r.erro);
  return { kv, conta: r.conta };
}

describe("cadastro", () => {
  it("a conta nasce AGUARDANDO — cadastrar não é ter acesso", async () => {
    // É este estado que dá o controle ao dono: o cliente entra, vê a tela, e
    // não usa nada até a liberação.
    const { conta } = await contaCriada();
    expect(conta.estado).toBe("aguardando");
    expect(avaliarConta(conta).liberado).toBe(false);
    expect(avaliarConta(conta).motivo).toBe("aguardando-liberacao");
  });

  it("o e-mail é normalizado, senão o mesmo cliente vira duas contas", async () => {
    const { kv, conta } = await contaCriada();
    expect(conta.email).toBe("joao@padaria.com.br");
    expect((await lerContaPorEmail(kv, "JOAO@PADARIA.COM.BR  "))?.id).toBe(conta.id);
  });

  it("e-mail repetido é recusado", async () => {
    const { kv } = await contaCriada();
    const r = await criarConta(kv, { ...cadastro, email: "  joao@padaria.com.br" });
    expect(r).toMatchObject({ ok: false });
  });

  it("e-mail torto e senha curta são recusados", async () => {
    const kv = kvFalso();
    expect(await criarConta(kv, { email: "joao", senha: "senha-boa-123" })).toMatchObject({ ok: false });
    expect(await criarConta(kv, { email: "j@p.com", senha: "curta" })).toMatchObject({ ok: false });
    expect(emailValido("j@p.com")).toBe(true);
    expect(emailValido("j@p")).toBe(false);
  });

  it("A SENHA NÃO É GUARDADA — nem o hash sai para a tela", async () => {
    const { kv, conta } = await contaCriada();
    const cru = kv.dados.get(`conta:${conta.id}`) || "";
    expect(cru).not.toContain("senha-do-joao");
    const publica = semSegredos(conta) as Partial<Conta>;
    expect(publica.senhaHash).toBeUndefined();
    expect(publica.senhaSal).toBeUndefined();
    expect(publica.email).toBe("joao@padaria.com.br");
  });

  it("duas contas com a MESMA senha têm hashes diferentes", async () => {
    // Sal por conta: sem ele, uma tabela pronta quebraria as duas de uma vez.
    const kv = kvFalso();
    const a = await criarConta(kv, { email: "a@x.com", senha: "mesma-senha-aqui" });
    const b = await criarConta(kv, { email: "b@x.com", senha: "mesma-senha-aqui" });
    if (!a.ok || !b.ok) throw new Error("cadastro falhou");
    expect(a.conta.senhaHash).not.toBe(b.conta.senhaHash);
  });
});

describe("entrar", () => {
  it("senha certa entra, senha errada não", async () => {
    const { kv } = await contaCriada();
    expect(await autenticar(kv, "joao@padaria.com.br", "senha-do-joao")).not.toBeNull();
    expect(await autenticar(kv, "joao@padaria.com.br", "senha-do-joão")).toBeNull();
    expect(await autenticar(kv, "joao@padaria.com.br", "")).toBeNull();
  });

  it("e-mail que não existe não entra (e não diz que não existe)", async () => {
    const { kv } = await contaCriada();
    expect(await autenticar(kv, "ninguem@x.com", "senha-do-joao")).toBeNull();
  });

  it("trocar a senha invalida a anterior", async () => {
    const { kv, conta } = await contaCriada();
    const r = await trocarSenha(kv, conta, "outra-senha-boa");
    expect(r.ok).toBe(true);
    expect(await autenticar(kv, conta.email, "senha-do-joao")).toBeNull();
    expect(await autenticar(kv, conta.email, "outra-senha-boa")).not.toBeNull();
  });

  it("senha nova curta é recusada", async () => {
    const { kv, conta } = await contaCriada();
    expect(await trocarSenha(kv, conta, "curta")).toMatchObject({ ok: false });
  });
});

describe("O ISOLAMENTO ENTRE CLIENTES", () => {
  it("a mesma chave em contas diferentes dá endereços diferentes", async () => {
    // Este é o teste mais importante do arquivo: uma chave sem prefixo mistura
    // o dado de dois clientes, e o erro é silencioso.
    expect(chaveDaConta("conta-a", "api_keys")).not.toBe(chaveDaConta("conta-b", "api_keys"));
    expect(chaveDaConta("conta-a", "api_keys")).toBe("c:conta-a:api_keys");
    expect(pastaDaConta("conta-a")).not.toBe(pastaDaConta("conta-b"));
  });

  it("o endereço da conta nunca colide com as chaves globais de hoje", async () => {
    // "api_keys" e "profiles" ainda existem, do tempo de dono único.
    for (const chave of ["api_keys", "profiles", "video_job:123"]) {
      expect(chaveDaConta("qualquer", chave)).not.toBe(chave);
    }
  });
});

describe("liberar, renovar, suspender", () => {
  it("liberar dá acesso com prazo", async () => {
    const { kv, conta } = await contaCriada();
    const agora = 1_800_000_000;
    const ativa = await liberarConta(kv, conta, { dias: 30, plano: "mensal" }, agora);
    expect(ativa.estado).toBe("ativa");
    expect(ativa.expiraEm).toBe(agora + 30 * DIA);
    expect(avaliarConta(ativa, agora)).toMatchObject({ liberado: true, diasAteVencer: 30 });
  });

  it("RENOVAR CEDO SOMA AO QUE RESTA, não recomeça de hoje", async () => {
    // Se recomeçasse, renovar antes de vencer custaria dias ao cliente — e aí
    // ninguém renova antes de vencer.
    const { kv, conta } = await contaCriada();
    const agora = 1_800_000_000;
    const ativa = await liberarConta(kv, conta, { dias: 30 }, agora);
    const renovada = await liberarConta(kv, ativa, { dias: 30 }, agora + 10 * DIA);
    expect(renovada.expiraEm).toBe(agora + 60 * DIA);
  });

  it("renovar depois de vencida recomeça de hoje", async () => {
    const { kv, conta } = await contaCriada();
    const agora = 1_800_000_000;
    const ativa = await liberarConta(kv, conta, { dias: 30 }, agora);
    const depois = agora + 45 * DIA;
    const renovada = await liberarConta(kv, ativa, { dias: 30 }, depois);
    expect(renovada.expiraEm).toBe(depois + 30 * DIA);
  });

  it("VENCER NÃO DEPENDE DE NINGUÉM RODAR NADA", async () => {
    // O estado guardado continua "ativa"; quem decide é a data, no momento da
    // pergunta. Um estado guardado dependeria de uma varredura no horário certo.
    const { kv, conta } = await contaCriada();
    const agora = 1_800_000_000;
    const ativa = await liberarConta(kv, conta, { dias: 30 }, agora);
    expect(ativa.estado).toBe("ativa");
    const v = avaliarConta(ativa, agora + 31 * DIA);
    expect(v).toMatchObject({ liberado: false, motivo: "vencida" });
    expect(v.texto).toMatch(/Renove/);
  });

  it("suspender trava mesmo com plano em dia, e a nota do dono vira o texto", async () => {
    const { kv, conta } = await contaCriada();
    const agora = 1_800_000_000;
    const ativa = await liberarConta(kv, conta, { dias: 30 }, agora);
    const suspensa = await suspenderConta(kv, ativa, "Pagamento não identificado.");
    expect(avaliarConta(suspensa, agora)).toMatchObject({ liberado: false, motivo: "suspensa" });
    expect(avaliarConta(suspensa, agora).texto).toBe("Pagamento não identificado.");
  });

  it("reativar NÃO estica o prazo — quem venceu continua vencido", async () => {
    const { kv, conta } = await contaCriada();
    const agora = 1_800_000_000;
    const ativa = await liberarConta(kv, conta, { dias: 30 }, agora);
    const suspensa = await suspenderConta(kv, ativa);
    const reativada = await reativarConta(kv, suspensa);
    expect(avaliarConta(reativada, agora).liberado).toBe(true);
    expect(avaliarConta(reativada, agora + 31 * DIA).motivo).toBe("vencida");
  });

  it("o que foi liberado fica guardado", async () => {
    const { kv, conta } = await contaCriada();
    await liberarConta(kv, conta, { dias: 7, plano: "teste" });
    expect(await lerConta(kv, conta.id)).toMatchObject({ estado: "ativa", plano: "teste" });
  });
});

describe("o painel do dono", () => {
  it("lista as contas, da mais nova para a mais velha, sem segredo nenhum", async () => {
    const kv = kvFalso();
    const a = await criarConta(kv, { email: "a@x.com", senha: "senha-boa-123" });
    const b = await criarConta(kv, { email: "b@x.com", senha: "senha-boa-123" });
    if (!a.ok || !b.ok) throw new Error("cadastro falhou");
    // A ordem por data precisa de datas diferentes para ser observável.
    await kv.put(`conta:${a.conta.id}`, JSON.stringify({ ...a.conta, criadaEm: 100 }));
    await kv.put(`conta:${b.conta.id}`, JSON.stringify({ ...b.conta, criadaEm: 200 }));

    const lista = await listarContas(kv);
    expect(lista.map((c) => c.email)).toEqual(["b@x.com", "a@x.com"]);
    expect(JSON.stringify(lista)).not.toContain("senhaHash");
  });

  it("conta perdida do índice ainda aparece — o KV não tem transação", async () => {
    const { kv, conta } = await contaCriada();
    kv.dados.set("contas:indice", JSON.stringify([]));
    expect((await listarContas(kv)).map((c) => c.id)).toEqual([conta.id]);
  });

  it("o apontador de e-mail não é confundido com uma conta", async () => {
    const { kv } = await contaCriada();
    // "conta:" pega "conta_email:" também se ninguém conferir.
    expect(await listarContas(kv)).toHaveLength(1);
  });

  it("SEM PMIA_DONO_EMAIL, NINGUÉM É DONO", async () => {
    // Um painel que se abre para o primeiro que chegar é pior que não ter painel.
    const { conta } = await contaCriada();
    expect(ehDono(conta, {})).toBe(false);
    expect(ehDono(conta, { PMIA_DONO_EMAIL: "  JOAO@Padaria.com.br " })).toBe(true);
    expect(ehDono(conta, { PMIA_DONO_EMAIL: "outro@x.com" })).toBe(false);
  });
});

describe("a sessão passou a dizer QUEM é", () => {
  const pedido = (token: string) =>
    new Request("https://app.exemplo/api/keys", { headers: { authorization: `Bearer ${token}` } });

  it("a sessão de uma conta carrega o id dela", async () => {
    const env = { APP_PASSWORD: "segredo-do-servidor" };
    const token = await signSession(env.APP_PASSWORD, 3600, "conta-123");
    expect(await sessaoDaRequisicao(pedido(token), env)).toMatchObject({ uid: "conta-123" });
  });

  it("a sessão do dono por APP_PASSWORD continua valendo, sem conta", async () => {
    // Compatibilidade: o token que já está no navegador do dono não pode virar
    // inválido por causa desta mudança.
    const env = { APP_PASSWORD: "segredo-do-servidor" };
    const antigo = await signSession(env.APP_PASSWORD, 3600);
    const sessao = await sessaoDaRequisicao(pedido(antigo), env);
    expect(sessao).not.toBeNull();
    expect(sessao?.uid).toBeUndefined();
  });

  it("token de outro servidor não vira identidade nenhuma", async () => {
    const alheio = await signSession("outro-servidor", 3600, "conta-123");
    expect(await sessaoDaRequisicao(pedido(alheio), { APP_PASSWORD: "segredo-do-servidor" })).toBeNull();
  });

  it("token vencido não vira identidade nenhuma", async () => {
    const env = { APP_PASSWORD: "segredo-do-servidor" };
    const vencido = await signSession(env.APP_PASSWORD, -10, "conta-123");
    expect(await sessaoDaRequisicao(pedido(vencido), env)).toBeNull();
  });
});
