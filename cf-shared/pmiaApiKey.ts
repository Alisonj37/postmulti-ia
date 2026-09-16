import { type KVNamespace } from "./kvStore";

export interface RegistroDaApiKey {
  contaId: string;
  criadoEm: number;
  prefixo: string;
  scopes: string[];
}

interface KVComDelete extends KVNamespace {
  delete?(key: string): Promise<void>;
}

export const CHAVE_DA_MINHA_API = "pmia_api_key";
const chaveGlobal = (hash: string) => `pmia_api_key:${hash}`;
const te = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function gerarApiKey(): string {
  return `pmia_key_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
}

export async function hashDaApiKey(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", te.encode(token));
  return b64url(new Uint8Array(digest));
}

export function prefixoDaApiKey(token: string): string {
  return `${token.slice(0, 16)}…`;
}

export async function lerMinhaApiKey(kvDaConta: KVComDelete | undefined): Promise<(RegistroDaApiKey & { hash: string }) | null> {
  if (!kvDaConta) return null;
  const bruto = await kvDaConta.get(CHAVE_DA_MINHA_API);
  if (!bruto) return null;
  try {
    return JSON.parse(bruto) as RegistroDaApiKey & { hash: string };
  } catch {
    return null;
  }
}

export async function revogarApiKey(
  kvGlobal: KVComDelete | undefined,
  kvDaConta: KVComDelete | undefined,
): Promise<boolean> {
  const atual = await lerMinhaApiKey(kvDaConta);
  if (!atual) return false;
  await kvGlobal?.delete?.(chaveGlobal(atual.hash));
  await kvDaConta?.delete?.(CHAVE_DA_MINHA_API);
  return true;
}

export async function criarApiKey(
  kvGlobal: KVComDelete | undefined,
  kvDaConta: KVComDelete | undefined,
  contaId: string,
  scopes: string[] = ["account:read"],
): Promise<{ token: string; registro: RegistroDaApiKey } | null> {
  if (!kvGlobal || !kvDaConta || !contaId) return null;
  await revogarApiKey(kvGlobal, kvDaConta);

  const token = gerarApiKey();
  const hash = await hashDaApiKey(token);
  const registro: RegistroDaApiKey = {
    contaId,
    criadoEm: Math.floor(Date.now() / 1000),
    prefixo: prefixoDaApiKey(token),
    scopes: [...new Set(scopes)],
  };

  await kvGlobal.put(chaveGlobal(hash), JSON.stringify(registro));
  await kvDaConta.put(CHAVE_DA_MINHA_API, JSON.stringify({ ...registro, hash }));
  return { token, registro };
}

export async function registroDaApiKey(
  kvGlobal: KVComDelete | undefined,
  token: string,
): Promise<RegistroDaApiKey | null> {
  if (!kvGlobal || !token.startsWith("pmia_key_")) return null;
  const bruto = await kvGlobal.get(chaveGlobal(await hashDaApiKey(token)));
  if (!bruto) return null;
  try {
    return JSON.parse(bruto) as RegistroDaApiKey;
  } catch {
    return null;
  }
}
