// Owner-only session auth for the app, shared by the Cloudflare Functions.
// A single password (APP_PASSWORD, a Cloudflare env var) gates the app; on
// login we issue an HMAC-signed session token (stateless, no DB).
//
// FALHA FECHADA, E ISTO MUDOU DE PROPÓSITO.
//
// Antes, sem APP_PASSWORD configurada, requireSession devolvia `true` e TODO
// endpoint protegido passava a aceitar qualquer requisição da internet. A
// intenção era não trancar o dono para fora antes de ele configurar a senha —
// mas o preço era alto demais: /api/keys devolve as chaves de API em texto
// puro, então "aberto" significava qualquer pessoa lendo a chave da OpenAI, da
// Kie.ai e os tokens das redes sociais.
//
// Um aplicativo que se recusa a funcionar até ser configurado é um problema de
// dois minutos. Um aplicativo que entrega as chaves para a internet é um
// problema que não dá para desfazer: a chave vazada continua vazada depois de
// qualquer conserto.
//
// Para o dono não ficar adivinhando o que houve, /api/auth-status continua
// público e informa `configured: false`, e a resposta de 401 diz exatamente
// qual variável falta e onde defini-la.

interface AuthEnv {
  APP_PASSWORD?: string;
}

const te = new TextEncoder();
const td = new TextDecoder();

function b64urlFromBytes(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlFromStr(str: string): string {
  return b64urlFromBytes(te.encode(str));
}
function b64urlToStr(s: string): string {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return td.decode(bytes);
}
async function hmac(secret: string, msg: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, te.encode(msg)));
}
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

/**
 * Assina uma sessão.
 *
 * O `uid` chegou com as contas de cliente. Antes o token não dizia QUEM era —
 * só que alguém sabia a senha —, o que bastava num aplicativo de dono único e
 * não basta mais: sem identidade dentro do token, toda rota teria de adivinhar
 * de quem é o dado que está devolvendo.
 *
 * Sem `uid` continua valendo: é a sessão do dono, aberta com APP_PASSWORD.
 */
export async function signSession(secret: string, ttlSeconds: number, uid?: string): Promise<string> {
  const agora = Math.floor(Date.now() / 1000);
  // `iat`: quando a sessão nasceu. Uma senha redefinida depois disso a invalida
  // (ver `senhaTrocadaEm` em contas.ts e `identificar` em acesso.ts).
  const payload: Record<string, unknown> = { typ: "session", iat: agora, exp: agora + ttlSeconds };
  if (uid) payload.uid = uid;
  const p = b64urlFromStr(JSON.stringify(payload));
  const sig = b64urlFromBytes(await hmac(secret, p));
  return `${p}.${sig}`;
}

export interface Sessao {
  /** Id da conta de cliente. Ausente na sessão do dono por APP_PASSWORD. */
  uid?: string;
  exp?: number;
  /** Quando a sessão nasceu. Sessões antigas (sem isto) não têm. */
  iat?: number;
}

/** Confere a assinatura e o prazo, e devolve o que o token diz. `null` se não presta. */
export async function lerSessao(secret: string, token: string): Promise<Sessao | null> {
  const dot = token.indexOf(".");
  if (dot < 0) return null;
  const p = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = b64urlFromBytes(await hmac(secret, p));
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(b64urlToStr(p));
    if (payload.typ !== "session") return null;
    if (typeof payload.exp === "number" && Date.now() / 1000 > payload.exp) return null;
    return {
      uid: typeof payload.uid === "string" ? payload.uid : undefined,
      exp: payload.exp,
      iat: typeof payload.iat === "number" ? payload.iat : undefined,
    };
  } catch {
    return null;
  }
}

async function verifySession(secret: string, token: string): Promise<boolean> {
  return (await lerSessao(secret, token)) !== null;
}

export function loginRequired(env: AuthEnv): boolean {
  return !!env.APP_PASSWORD;
}

/** Mensagem única para o 401 de instalação sem senha — a mesma em toda rota. */
export const SEM_SENHA_CONFIGURADA =
  "APP_PASSWORD não está configurada. Defina-a em Cloudflare Pages → Settings → " +
  "Environment variables e refaça o deploy. Sem ela o aplicativo não abre — antes " +
  "ele ficava aberto para a internet inteira, inclusive as chaves de API.";

function bearerFrom(request: Request): string {
  const header = request.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

/**
 * Verdadeiro quando a requisição pode passar.
 *
 * FALHA FECHADA: sem APP_PASSWORD nada passa — ver o comentário do topo.
 */
export async function requireSession(request: Request, env: AuthEnv): Promise<boolean> {
  if (!env.APP_PASSWORD) return false;
  const token = bearerFrom(request);
  if (!token) return false;
  return verifySession(env.APP_PASSWORD, token);
}

/**
 * De quem é esta requisição.
 *
 * `null` quando não há sessão válida; `{ uid: undefined }` quando a sessão é a
 * do dono por APP_PASSWORD, que não pertence a conta nenhuma.
 */
export async function sessaoDaRequisicao(request: Request, env: AuthEnv): Promise<Sessao | null> {
  if (!env.APP_PASSWORD) return null;
  const token = bearerFrom(request);
  if (!token) return null;
  return lerSessao(env.APP_PASSWORD, token);
}
