import { describe, it, expect, vi } from "vitest";
import {
  avaliar,
  fazerCheckin,
  horaDeFalarComACentral,
  lerEstado,
  lerLicenca,
  licencaExigida,
  CARENCIA_PADRAO_S,
  CHAVE_ESTADO,
  INTERVALO_CHECKIN_S,
  type EstadoGuardado,
  type Licenca,
} from "../../cf-shared/licenca";
import { onRequest } from "../../functions/api/licenca";
import { envAutenticado, pedidoAutenticado } from "./helpers/sessao";

// A licença decide se o cliente consegue trabalhar. Cada teste aqui guarda uma
// decisão que, errada, causa um dos dois estragos: ou o dono perde o controle
// da instalação, ou o cliente que pagou fica trancado por causa de um servidor
// do dono que caiu.

const DIA = 24 * 60 * 60;
const AGORA = 1_800_000_000;

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Uma central de mentira, com o mesmo par de chaves que a de verdade usaria. */
async function novaCentral() {
  const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pubkey = b64url(new Uint8Array(await crypto.subtle.exportKey("spki", par.publicKey)));

  const assinar = async (payload: Record<string, unknown>) => {
    const corpo = b64url(new TextEncoder().encode(JSON.stringify(payload)));
    const sig = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      par.privateKey,
      new TextEncoder().encode(corpo),
    );
    return `${corpo}.${b64url(new Uint8Array(sig))}`;
  };

  const licenca = (over: Record<string, unknown> = {}) =>
    assinar({
      typ: "pmia-licenca",
      ins: "ins-do-cliente",
      cli: "Padaria do João",
      emitidaEm: AGORA - DIA,
      exp: AGORA + 30 * DIA,
      carenciaS: 7 * DIA,
      plano: "mensal",
      ...over,
    });

  return { pubkey, assinar, licenca };
}

const licencaBoa = (over: Partial<Licenca> = {}): Licenca => ({
  ins: "ins-do-cliente",
  cli: "Padaria do João",
  emitidaEm: AGORA - DIA,
  exp: AGORA + 30 * DIA,
  carenciaS: 7 * DIA,
  ...over,
});

function kvFalso(inicial?: EstadoGuardado) {
  const dados = new Map<string, string>();
  if (inicial) dados.set(CHAVE_ESTADO, JSON.stringify(inicial));
  return {
    dados,
    get: async (k: string) => dados.get(k) ?? null,
    put: async (k: string, v: string) => void dados.set(k, v),
  };
}

describe("a licença só vale assinada pela central", () => {
  it("licença legítima é lida inteira", async () => {
    const central = await novaCentral();
    const lida = await lerLicenca({ PMIA_LICENCA_PUBKEY: central.pubkey, PMIA_LICENCA: await central.licenca() });
    expect(lida).toMatchObject({ ins: "ins-do-cliente", cli: "Padaria do João", plano: "mensal" });
  });

  it("LICENÇA DE OUTRA CHAVE É RECUSADA", async () => {
    // É isto que impede o cliente de emitir a própria licença vitalícia. Com
    // HMAC seria impossível: o segredo que confere seria o mesmo que emite, e
    // ele estaria dentro da instalação dele.
    const dono = await novaCentral();
    const impostor = await novaCentral();
    expect(await lerLicenca({ PMIA_LICENCA_PUBKEY: dono.pubkey, PMIA_LICENCA: await impostor.licenca() })).toBeNull();
  });

  it("licença mexida depois de assinada é recusada", async () => {
    const central = await novaCentral();
    const assinada = await central.licenca();
    const [corpo, sig] = assinada.split(".");
    const dados = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(corpo.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
    dados.exp = AGORA + 3650 * DIA; // dez anos de graça
    const outroCorpo = b64url(new TextEncoder().encode(JSON.stringify(dados)));
    expect(await lerLicenca({ PMIA_LICENCA_PUBKEY: central.pubkey, PMIA_LICENCA: `${outroCorpo}.${sig}` })).toBeNull();
  });

  it("faltando licença ou chave, não vale", async () => {
    const central = await novaCentral();
    expect(await lerLicenca({ PMIA_LICENCA_PUBKEY: central.pubkey })).toBeNull();
    expect(await lerLicenca({ PMIA_LICENCA: await central.licenca() })).toBeNull();
    expect(await lerLicenca({ PMIA_LICENCA_PUBKEY: central.pubkey, PMIA_LICENCA: "isso-nao-e-token" })).toBeNull();
  });

  it("sem carência declarada, usa a padrão em vez de zero", async () => {
    const central = await novaCentral();
    const lida = await lerLicenca({
      PMIA_LICENCA_PUBKEY: central.pubkey,
      PMIA_LICENCA: await central.licenca({ carenciaS: undefined }),
    });
    // Zero de carência trancaria a instalação no primeiro soluço de rede.
    expect(lida?.carenciaS).toBe(CARENCIA_PADRAO_S);
  });

  it("o regime de licença é opcional — a instalação do dono não tem", () => {
    expect(licencaExigida({})).toBe(false);
    expect(licencaExigida({ PMIA_LICENCA_ATIVA: "true" })).toBe(true);
  });
});

describe("a central cair NÃO pode trancar quem pagou", () => {
  it("dentro da carência, segue trabalhando sem contato nenhum", () => {
    const guardado: EstadoGuardado = { estado: "ativa", verificadoEm: AGORA - 3 * DIA };
    const v = avaliar(licencaBoa(), guardado, AGORA);
    expect(v.liberado).toBe(true);
    expect(v.motivo).toBe("carencia");
    // Sete dias de carência, três já gastos: restam quatro.
    expect(v.diasDeCarencia).toBe(4);
  });

  it("passada a carência, trava DIZENDO que o motivo é falta de contato", () => {
    // A frase importa: "licença inválida" mandaria o cliente procurar problema
    // no lugar errado quando o problema é do lado do dono.
    const v = avaliar(licencaBoa(), { estado: "ativa", verificadoEm: AGORA - 8 * DIA }, AGORA);
    expect(v.liberado).toBe(false);
    expect(v.motivo).toBe("sem-contato");
    expect(v.texto).toMatch(/servidor de licenças/i);
  });

  it("instalação recém-entregue funciona antes do primeiro contato", () => {
    // Sem isto, o cliente novo abriria o aplicativo travado no primeiro dia.
    const v = avaliar(licencaBoa({ emitidaEm: AGORA - 60 }), null, AGORA);
    expect(v.liberado).toBe(true);
    expect(v.motivo).toBe("ativa");
  });

  it("contato recente é simplesmente ativa, sem aviso na tela", () => {
    const v = avaliar(licencaBoa(), { estado: "ativa", verificadoEm: AGORA - 60 }, AGORA);
    expect(v).toMatchObject({ liberado: true, motivo: "ativa", diasAteVencer: 30 });
    expect(v.diasDeCarencia).toBeUndefined();
  });
});

describe("o que TRAVA de verdade", () => {
  it("REVOGADA trava na hora, mesmo com licença válida e recente", () => {
    const v = avaliar(licencaBoa(), { estado: "revogada", verificadoEm: AGORA - 60 }, AGORA);
    expect(v).toMatchObject({ liberado: false, motivo: "revogada" });
  });

  it("A REVOGAÇÃO É GRUDENTA: sumir com a central não a desfaz", () => {
    // O cancelado desligaria a internet para "voltar à carência" se a revogação
    // se dissolvesse com o tempo.
    const antiga: EstadoGuardado = { estado: "revogada", verificadoEm: AGORA - 90 * DIA };
    expect(avaliar(licencaBoa(), antiga, AGORA).motivo).toBe("revogada");
  });

  it("suspensa trava, mas com texto de coisa temporária", () => {
    const v = avaliar(licencaBoa(), { estado: "suspensa", verificadoEm: AGORA - 60, mensagem: "Pagamento em atraso." }, AGORA);
    expect(v.liberado).toBe(false);
    expect(v.texto).toBe("Pagamento em atraso.");
  });

  it("licença vencida trava mesmo com a central dizendo ativa", () => {
    const v = avaliar(licencaBoa({ exp: AGORA - 1 }), { estado: "ativa", verificadoEm: AGORA - 60 }, AGORA);
    expect(v).toMatchObject({ liberado: false, motivo: "vencida" });
  });

  it("sem licença, a resposta diz onde configurar", () => {
    const v = avaliar(null, null, AGORA);
    expect(v.liberado).toBe(false);
    expect(v.texto).toMatch(/PMIA_LICENCA/);
  });
});

describe("o contato com a central", () => {
  const responder = (autorizacao: string) =>
    vi.fn(async () => new Response(JSON.stringify({ autorizacao }), { headers: { "Content-Type": "application/json" } }));

  async function checkinCom(central: Awaited<ReturnType<typeof novaCentral>>, resposta: (nonce: string) => Promise<string>, kv = kvFalso()) {
    const buscar = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const corpo = JSON.parse(String(init?.body)) as { nonce: string };
      return new Response(JSON.stringify({ autorizacao: await resposta(corpo.nonce) }), {
        headers: { "Content-Type": "application/json" },
      });
    });
    const env = {
      PMIA_LICENCA_PUBKEY: central.pubkey,
      PMIA_LICENCA: await central.licenca(),
      PMIA_CENTRAL_URL: "https://central.exemplo/",
    };
    const r = await fazerCheckin(env, kv, licencaBoa(), { versao: "abc123" }, buscar as unknown as typeof fetch);
    return { r, kv, buscar };
  }

  it("resposta assinada e com o nonce certo vira estado guardado", async () => {
    const central = await novaCentral();
    const { r, kv } = await checkinCom(central, (nonce) =>
      central.assinar({ typ: "pmia-checkin", ins: "ins-do-cliente", nonce, estado: "ativa" }),
    );
    expect(r.falou).toBe(true);
    expect(r.estado?.estado).toBe("ativa");
    expect(await lerEstado(kv)).toMatchObject({ estado: "ativa" });
  });

  it("SÓ SAI DAQUI O ID DA INSTALAÇÃO — nenhuma chave, nenhum conteúdo do cliente", async () => {
    const central = await novaCentral();
    const { buscar } = await checkinCom(central, (nonce) =>
      central.assinar({ typ: "pmia-checkin", ins: "ins-do-cliente", nonce, estado: "ativa" }),
    );
    const enviado = JSON.parse(String((buscar.mock.calls[0][1] as RequestInit).body));
    expect(Object.keys(enviado).sort()).toEqual(["ins", "licenca", "nonce", "versao"]);
  });

  it("RESPOSTA REPETIDA DE ONTEM NÃO VALE (nonce diferente)", async () => {
    // Sem esta conferência, quem controla a rede da instalação gravaria um
    // "pode continuar" assinado e o repetiria para sempre depois do cancelamento.
    const central = await novaCentral();
    const { r, kv } = await checkinCom(central, () =>
      central.assinar({ typ: "pmia-checkin", ins: "ins-do-cliente", nonce: "de-ontem", estado: "ativa" }),
    );
    expect(r.falou).toBe(false);
    expect(r.erro).toMatch(/nonce/);
    expect(await lerEstado(kv)).toBeNull();
  });

  it("resposta assinada por outra chave não vale", async () => {
    const central = await novaCentral();
    const impostor = await novaCentral();
    const { r } = await checkinCom(central, (nonce) =>
      impostor.assinar({ typ: "pmia-checkin", ins: "ins-do-cliente", nonce, estado: "ativa" }),
    );
    expect(r.falou).toBe(false);
  });

  it("resposta destinada a outra instalação não vale", async () => {
    const central = await novaCentral();
    const { r } = await checkinCom(central, (nonce) =>
      central.assinar({ typ: "pmia-checkin", ins: "ins-de-outro-cliente", nonce, estado: "ativa" }),
    );
    expect(r.falou).toBe(false);
    expect(r.erro).toMatch(/outra instalação/);
  });

  it("central fora do ar NÃO apaga o que já estava guardado", async () => {
    const kv = kvFalso({ estado: "ativa", verificadoEm: AGORA - 60 });
    const central = await novaCentral();
    const buscar = vi.fn(async () => {
      throw new Error("rede caiu");
    });
    const r = await fazerCheckin(
      { PMIA_LICENCA_PUBKEY: central.pubkey, PMIA_CENTRAL_URL: "https://central.exemplo" },
      kv,
      licencaBoa(),
      {},
      buscar as unknown as typeof fetch,
    );
    expect(r.falou).toBe(false);
    expect(await lerEstado(kv)).toMatchObject({ estado: "ativa" });
  });

  it("sem central configurada, não tenta nem inventa erro de rede", async () => {
    const r = await fazerCheckin({}, kvFalso(), licencaBoa());
    expect(r).toMatchObject({ falou: false, erro: "sem central configurada" });
  });

  it("estado guardado ilegível é tratado como ausente", async () => {
    const kv = kvFalso();
    kv.dados.set(CHAVE_ESTADO, "{ nao é json");
    expect(await lerEstado(kv)).toBeNull();
  });
});

describe("quando vale a pena falar com a central", () => {
  it("nunca falou: fala agora", () => {
    expect(horaDeFalarComACentral(null, AGORA)).toBe(true);
  });

  it("falou há pouco: não repete a cada tela aberta", () => {
    expect(horaDeFalarComACentral({ estado: "ativa", verificadoEm: AGORA - 60 }, AGORA)).toBe(false);
  });

  it("passado o intervalo, fala de novo", () => {
    expect(horaDeFalarComACentral({ estado: "ativa", verificadoEm: AGORA - INTERVALO_CHECKIN_S - 1 }, AGORA)).toBe(true);
  });
});

describe("a rota /api/licenca", () => {
  it("exige sessão — o estado da licença diz o nome do cliente", async () => {
    const r = await onRequest({
      request: new Request("https://app.exemplo/api/licenca"),
      env: envAutenticado() as Parameters<typeof onRequest>[0]["env"],
    });
    expect(r.status).toBe(401);
  });

  it("na instalação do dono responde que não há regime de licença", async () => {
    // Sem isto a tela inventaria aviso de licença onde não existe licença.
    const r = await onRequest({
      request: await pedidoAutenticado("https://app.exemplo/api/licenca"),
      env: envAutenticado() as Parameters<typeof onRequest>[0]["env"],
    });
    expect(await r.json()).toEqual({ exigida: false });
  });

  it("com licença boa, responde liberado e diz de quem é a instalação", async () => {
    const central = await novaCentral();
    const agora = Math.floor(Date.now() / 1000);
    const r = await onRequest({
      request: await pedidoAutenticado("https://app.exemplo/api/licenca"),
      env: envAutenticado({
        PMIA_LICENCA_ATIVA: "true",
        PMIA_LICENCA_PUBKEY: central.pubkey,
        PMIA_LICENCA: await central.licenca({ emitidaEm: agora - 60, exp: agora + 30 * DIA }),
      }) as Parameters<typeof onRequest>[0]["env"],
    });
    expect(await r.json()).toMatchObject({ exigida: true, liberado: true, cliente: "Padaria do João" });
  });

  it("central fora do ar NÃO derruba a resposta — avisa e segue liberado", async () => {
    const central = await novaCentral();
    const agora = Math.floor(Date.now() / 1000);
    const antes = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => {
      throw new Error("rede caiu");
    }) as unknown as typeof fetch;
    try {
      const r = await onRequest({
        request: await pedidoAutenticado("https://app.exemplo/api/licenca"),
        env: envAutenticado({
          PMIA_LICENCA_ATIVA: "true",
          PMIA_LICENCA_PUBKEY: central.pubkey,
          PMIA_LICENCA: await central.licenca({ emitidaEm: agora - 60, exp: agora + 30 * DIA }),
          PMIA_CENTRAL_URL: "https://central.exemplo",
        }) as Parameters<typeof onRequest>[0]["env"],
      });
      const corpo = (await r.json()) as Record<string, unknown>;
      expect(corpo.liberado).toBe(true);
      expect(corpo.avisoDoContato).toBeTruthy();
    } finally {
      globalThis.fetch = antes;
    }
  });
});
