// Owner-only session auth for the app, shared by the Cloudflare Functions.
// A single password (APP_PASSWORD, a Cloudflare env var) gates the app; on
// login we issue an HMAC-signed session token (stateless, no DB). Endpoints
// verify it. Bootstrap-safe: when APP_PASSWORD is unset, the app stays open
// (as it is today) so the owner is never locked out before configuring it.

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

export async function signSession(secret: string, ttlSeconds: number): Promise<string> {
  const payload = { typ: "session", exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const p = b64urlFromStr(JSON.stringify(payload));
  const sig = b64urlFromBytes(await hmac(secret, p));
  return `${p}.${sig}`;
}

async function verifySession(secret: string, token: string): Promise<boolean> {
  const dot = token.indexOf(".");
  if (dot < 0) return false;
  const p = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = b64urlFromBytes(await hmac(secret, p));
  if (!timingSafeEqual(sig, expected)) return false;
  try {
    const payload = JSON.parse(b64urlToStr(p));
    if (payload.typ !== "session") return false;
    if (typeof payload.exp === "number" && Date.now() / 1000 > payload.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function loginRequired(env: AuthEnv): boolean {
  return !!env.APP_PASSWORD;
}

function bearerFrom(request: Request): string {
  const header = request.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

/**
 * Returns true if the request is allowed. Fail-open when APP_PASSWORD is unset
 * (app not yet locked down); otherwise requires a valid session token.
 */
export async function requireSession(request: Request, env: AuthEnv): Promise<boolean> {
  if (!env.APP_PASSWORD) return true;
  const token = bearerFrom(request);
  if (!token) return false;
  return verifySession(env.APP_PASSWORD, token);
}
