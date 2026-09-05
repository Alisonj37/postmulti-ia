// A licença de uma instalação, e o contato com a central.
//
// POR QUE ISTO EXISTE, E POR QUE DESTE JEITO:
//
// A escolha foi UMA INSTALAÇÃO POR CLIENTE: cada cliente tem o PostMulti IA só
// dele — projeto, KV, R2 e senha separados —, publicado pelo dono a partir do
// repositório privado, e usando as chaves de API do próprio cliente. Um cliente
// não enxerga dado do outro porque não existe banco em comum, e ninguém gasta
// crédito de ninguém.
//
// Só que instalações espalhadas tiram do dono a visão do que acontece. Uma
// licença puramente offline — um arquivo assinado que vence sozinho — VENCE mas
// NÃO REVOGA: enquanto o prazo não chega, não há como cancelar quem parou de
// pagar, nem saber quantas instalações existem, em que versão, se estão dando
// erro.
//
// Daí a central: um serviço do dono, pequeno, que cada instalação procura de
// tempos em tempos para dizer "sou eu, esta versão" e ouvir de volta "pode
// continuar" — assinado. É o que transforma "vence em algum momento" em
// "cancela hoje".
//
// ===================== O QUE A CENTRAL CAIR NÃO PODE CAUSAR =====================
//
// Trancar o cliente. A sessão do aplicativo falha FECHADA de propósito (ver
// session.ts) porque lá o risco é vazar chave. Aqui o risco é o oposto: o
// serviço do dono fica fora do ar por meia hora e o cliente que pagou não
// consegue trabalhar. Por isso a licença tem CARÊNCIA: a instalação guarda a
// última resposta assinada e continua funcionando por dias sem conseguir falar
// com ninguém. Só depois de a carência acabar é que ela trava — e trava
// dizendo que o motivo é falta de contato, não "licença inválida".
//
// A revogação é a exceção, e é GRUDENTA: uma vez que a central disse
// "revogada", a instalação não volta a liberar só porque a central sumiu
// depois. Sai da revogação apenas com uma resposta assinada dizendo "ativa".
//
// ============================== ASSINATURA: ECDSA ==============================
//
// Chave assimétrica, não HMAC. Com HMAC o segredo que CONFERE a licença é o
// mesmo que a EMITE, e ele teria de morar dentro da instalação do cliente —
// quem hospeda o aplicativo poderia emitir a própria licença vitalícia. Com
// ECDSA a instalação carrega só a chave PÚBLICA: confere tudo, não emite nada.
//
// ============================ QUEM HOSPEDA O QUÊ ============================
//
// O CÓDIGO-FONTE NÃO VAI PARA O CLIENTE. Cada cliente tem a instalação dele —
// projeto próprio, KV próprio, R2 próprio, senha própria, chaves de API dele —,
// mas quem publica é o dono, a partir do repositório privado. O cliente recebe
// endereço e senha; nunca o repositório.
//
// Isso muda o que esta verificação vale. Se o cliente hospedasse o código, ele
// poderia apagar estas linhas e o controle central seria só boa-fé. Como o
// deploy é do dono, não há como arrancá-la: a licença vira controle de verdade,
// com data e com motivo.
//
// E o que ela acrescenta a "o dono apaga o projeto no painel da Cloudflare" é
// ordem: vencimento que chega sozinho, motivo que aparece na tela do cliente em
// vez de um erro seco, e um lugar só para enxergar todas as instalações.

export interface LicencaEnv {
  /** Liga o regime de licença. Ausente = instalação do dono, nada muda. */
  PMIA_LICENCA_ATIVA?: string;
  /** A licença assinada, entregue ao cliente na instalação. */
  PMIA_LICENCA?: string;
  /** Chave pública da central, base64 do SPKI. Confere; não emite. */
  PMIA_LICENCA_PUBKEY?: string;
  /** Endereço da central, ex.: https://central.postmulti.com.br */
  PMIA_CENTRAL_URL?: string;
}

export interface Licenca {
  /** Id da instalação. É por ele que a central conhece este cliente. */
  ins: string;
  /** Nome do cliente, para aparecer no painel do dono e na tela dele. */
  cli: string;
  /** Emissão e vencimento, em segundos desde a época. */
  emitidaEm: number;
  exp: number;
  /** Quanto tempo a instalação pode passar sem falar com a central. */
  carenciaS: number;
  plano?: string;
}

export type EstadoCentral = "ativa" | "suspensa" | "revogada";

/** A última palavra da central, guardada para sobreviver à queda dela. */
export interface EstadoGuardado {
  estado: EstadoCentral;
  /** Relógio local no momento em que a resposta assinada chegou. */
  verificadoEm: number;
  mensagem?: string;
}

export type MotivoVeredito =
  | "sem-licenca-exigida"
  | "ativa"
  | "carencia"
  | "sem-contato"
  | "vencida"
  | "revogada"
  | "suspensa"
  | "licenca-invalida";

export interface Veredito {
  liberado: boolean;
  motivo: MotivoVeredito;
  /** Frase pronta para a tela: o cliente precisa saber o que fazer. */
  texto: string;
  /** Dias até o vencimento da licença, quando faz sentido mostrar. */
  diasAteVencer?: number;
  /** Dias que ainda restam de carência sem contato com a central. */
  diasDeCarencia?: number;
}

/** Intervalo entre contatos com a central. Não precisa ser frequente. */
export const INTERVALO_CHECKIN_S = 6 * 60 * 60;

/** Carência usada quando a licença não diz outra. Uma semana inteira. */
export const CARENCIA_PADRAO_S = 7 * 24 * 60 * 60;

/** Chave do KV onde a última resposta da central fica guardada. */
export const CHAVE_ESTADO = "licenca:estado";

const CHECKIN_TIMEOUT_MS = 10_000;
const DIA_S = 24 * 60 * 60;

const td = new TextDecoder();

function b64urlParaBytes(s: string): Uint8Array {
  const normal = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normal.length % 4 === 0 ? "" : "=".repeat(4 - (normal.length % 4));
  const bin = atob(normal + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Verdadeiro quando esta instalação roda sob licença. */
export function licencaExigida(env: LicencaEnv): boolean {
  return env.PMIA_LICENCA_ATIVA === "true";
}

async function importarChave(pubkeyBase64: string): Promise<CryptoKey | null> {
  try {
    return await crypto.subtle.importKey(
      "spki",
      b64urlParaBytes(pubkeyBase64).buffer as ArrayBuffer,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
  } catch {
    return null;
  }
}

/**
 * Confere um documento assinado pela central e devolve o conteúdo.
 *
 * Serve para os dois documentos que a central assina — a licença e a resposta
 * do contato —, porque o formato é o mesmo: `base64url(json).base64url(assinatura)`.
 */
export async function conferirAssinado<T>(pubkeyBase64: string | undefined, documento: string | undefined): Promise<T | null> {
  if (!pubkeyBase64 || !documento) return null;
  const ponto = documento.indexOf(".");
  if (ponto <= 0) return null;

  const chave = await importarChave(pubkeyBase64);
  if (!chave) return null;

  const corpo = documento.slice(0, ponto);
  const assinatura = documento.slice(ponto + 1);
  try {
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      chave,
      b64urlParaBytes(assinatura).buffer as ArrayBuffer,
      new TextEncoder().encode(corpo).buffer as ArrayBuffer,
    );
    if (!ok) return null;
    return JSON.parse(td.decode(b64urlParaBytes(corpo))) as T;
  } catch {
    return null;
  }
}

/** Lê a licença desta instalação. `null` quando falta, está torta ou é de outra chave. */
export async function lerLicenca(env: LicencaEnv): Promise<Licenca | null> {
  const dados = await conferirAssinado<Record<string, unknown>>(env.PMIA_LICENCA_PUBKEY, env.PMIA_LICENCA);
  if (!dados || dados.typ !== "pmia-licenca") return null;
  const ins = typeof dados.ins === "string" ? dados.ins : "";
  const exp = Number(dados.exp);
  if (!ins || !Number.isFinite(exp)) return null;
  return {
    ins,
    cli: typeof dados.cli === "string" ? dados.cli : ins,
    emitidaEm: Number.isFinite(Number(dados.emitidaEm)) ? Number(dados.emitidaEm) : 0,
    exp,
    carenciaS: Number.isFinite(Number(dados.carenciaS)) && Number(dados.carenciaS) > 0 ? Number(dados.carenciaS) : CARENCIA_PADRAO_S,
    plano: typeof dados.plano === "string" ? dados.plano : undefined,
  };
}

const emDias = (segundos: number) => Math.max(0, Math.floor(segundos / DIA_S));

/**
 * A decisão: esta instalação pode trabalhar agora?
 *
 * A ordem das regras é o desenho todo. Revogação vem antes de qualquer coisa
 * porque é a única que precisa valer no mesmo instante; falta de contato vem
 * por último porque é a única que a queda da central pode causar.
 */
export function avaliar(licenca: Licenca | null, guardado: EstadoGuardado | null, agoraS: number): Veredito {
  if (guardado?.estado === "revogada") {
    return {
      liberado: false,
      motivo: "revogada",
      texto: guardado.mensagem || "Esta instalação foi cancelada. Fale com quem forneceu o PostMulti IA.",
    };
  }

  if (!licenca) {
    return {
      liberado: false,
      motivo: "licenca-invalida",
      texto:
        "Licença ausente ou inválida. Confira as variáveis PMIA_LICENCA e PMIA_LICENCA_PUBKEY " +
        "em Cloudflare Pages → Settings → Environment variables e refaça o deploy.",
    };
  }

  if (agoraS > licenca.exp) {
    return { liberado: false, motivo: "vencida", texto: "A licença venceu. Renove para voltar a usar." };
  }

  if (guardado?.estado === "suspensa") {
    return {
      liberado: false,
      motivo: "suspensa",
      texto: guardado.mensagem || "Esta instalação está suspensa no momento.",
    };
  }

  // Nunca falou com a central: a carência conta a partir da emissão, senão uma
  // instalação recém-entregue já nasceria travada.
  const ultimoContato = guardado?.verificadoEm ?? licenca.emitidaEm;
  const semContatoHa = agoraS - ultimoContato;
  const diasAteVencer = emDias(licenca.exp - agoraS);

  if (semContatoHa > licenca.carenciaS) {
    return {
      liberado: false,
      motivo: "sem-contato",
      texto:
        "Esta instalação está há muito tempo sem conseguir falar com o servidor de licenças. " +
        "Verifique a conexão com a internet; se o problema continuar, avise o suporte.",
      diasAteVencer,
    };
  }

  // Funcionando, mas sem confirmação recente: vale dizer, sem atrapalhar.
  if (guardado && semContatoHa > INTERVALO_CHECKIN_S * 4) {
    return {
      liberado: true,
      motivo: "carencia",
      texto: "Trabalhando com a última autorização guardada — o servidor de licenças não respondeu nas últimas horas.",
      diasAteVencer,
      diasDeCarencia: emDias(licenca.carenciaS - semContatoHa),
    };
  }

  return { liberado: true, motivo: "ativa", texto: "Licença ativa.", diasAteVencer };
}

interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export async function lerEstado(kv: KV | undefined): Promise<EstadoGuardado | null> {
  if (!kv) return null;
  const bruto = await kv.get(CHAVE_ESTADO);
  if (!bruto) return null;
  try {
    const dados = JSON.parse(bruto) as EstadoGuardado;
    if (dados.estado !== "ativa" && dados.estado !== "suspensa" && dados.estado !== "revogada") return null;
    return dados;
  } catch {
    return null;
  }
}

export interface ResultadoDoCheckin {
  falou: boolean;
  estado: EstadoGuardado | null;
  erro?: string;
}

/**
 * Fala com a central e guarda a resposta.
 *
 * O NONCE não é enfeite: sem ele, quem controla a rede da instalação poderia
 * gravar um "pode continuar" assinado de ontem e repetir para sempre depois do
 * cancelamento. A central assina o número que mandamos agora, então a resposta
 * só serve para este pedido.
 */
export async function fazerCheckin(
  env: LicencaEnv,
  kv: KV | undefined,
  licenca: Licenca,
  extras: { versao?: string } = {},
  buscar: typeof fetch = fetch,
): Promise<ResultadoDoCheckin> {
  if (!env.PMIA_CENTRAL_URL) return { falou: false, estado: null, erro: "sem central configurada" };

  const nonce = crypto.randomUUID();
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), CHECKIN_TIMEOUT_MS);

  try {
    const resposta = await buscar(`${env.PMIA_CENTRAL_URL.replace(/\/+$/, "")}/checkin`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        // Só isto sai daqui. Nenhuma chave do cliente, nenhum conteúdo dele.
        ins: licenca.ins,
        nonce,
        versao: extras.versao || "",
        licenca: env.PMIA_LICENCA,
      }),
      signal: controle.signal,
    });
    if (!resposta.ok) return { falou: false, estado: null, erro: `central respondeu ${resposta.status}` };

    const { autorizacao } = (await resposta.json()) as { autorizacao?: string };
    const dados = await conferirAssinado<Record<string, unknown>>(env.PMIA_LICENCA_PUBKEY, autorizacao);
    if (!dados || dados.typ !== "pmia-checkin") return { falou: false, estado: null, erro: "resposta sem assinatura válida" };
    if (dados.nonce !== nonce) return { falou: false, estado: null, erro: "resposta repetida (nonce diferente)" };
    if (dados.ins !== licenca.ins) return { falou: false, estado: null, erro: "resposta de outra instalação" };

    const estado = dados.estado;
    if (estado !== "ativa" && estado !== "suspensa" && estado !== "revogada") {
      return { falou: false, estado: null, erro: "estado desconhecido" };
    }

    const guardado: EstadoGuardado = {
      estado,
      verificadoEm: Math.floor(Date.now() / 1000),
      mensagem: typeof dados.mensagem === "string" ? dados.mensagem : undefined,
    };
    if (kv) await kv.put(CHAVE_ESTADO, JSON.stringify(guardado));
    return { falou: true, estado: guardado };
  } catch (erro) {
    return { falou: false, estado: null, erro: erro instanceof Error ? erro.message : "falha ao falar com a central" };
  } finally {
    clearTimeout(relogio);
  }
}

/** Já passou tempo bastante desde o último contato para tentar de novo? */
export function horaDeFalarComACentral(guardado: EstadoGuardado | null, agoraS: number): boolean {
  if (!guardado) return true;
  return agoraS - guardado.verificadoEm >= INTERVALO_CHECKIN_S;
}
