// O token de MCP de cada cliente.
//
// POR QUE ISTO EXISTE:
//
// O servidor MCP tem 84 ferramentas — publicar, apagar vídeo, editar site — e
// até agora era aberto por UM token só, o MCP_ACCESS_TOKEN do dono. Num
// aplicativo de dono único isso bastava. Com clientes, um token único
// significaria que qualquer cliente com o token trabalharia sobre os dados de
// todos: a mesma biblioteca, as mesmas contas conectadas, as mesmas chaves.
//
// Cada conta passa a ter o próprio token, e é ele que diz ao servidor de quem
// são os dados daquela chamada.
//
// ========================== O TOKEN NÃO FICA GUARDADO ==========================
//
// O que fica no KV é a IMPRESSÃO dele — SHA-256 —, não o token. Vazar a base
// não entrega acesso a ninguém, do mesmo jeito que a senha não é guardada em
// texto. Por isso o token só aparece UMA vez, no momento em que é criado: nem o
// servidor consegue mostrá-lo de novo.
//
// SHA-256 direto, e não PBKDF2 como na senha, porque a diferença aqui não
// existe: um token de 256 bits sorteado não tem o que adivinhar. PBKDF2 protege
// senha humana, que é curta e escolhida; força bruta contra isto é o mesmo que
// contra a chave em si.

import { type KVNamespace } from "./kvStore";

export interface TokenDoMcp {
  contaId: string;
  criadoEm: number;
  /** Os primeiros caracteres, para a tela dizer QUAL token é sem revelá-lo. */
  prefixo: string;
}

/** Onde a impressão vive. Chave GLOBAL de propósito: a busca acontece antes de sabermos de quem é. */
export const chaveDaImpressao = (impressao: string) => `mcp_token:${impressao}`;

/** Onde a conta guarda o que sabe do próprio token. Vai no KV já escopado. */
export const CHAVE_DO_MEU_TOKEN = "mcp_token";

const te = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** `pmia_` + 256 bits de acaso. O prefixo ajuda quem procura o segredo vazado num log. */
export function gerarToken(): string {
  return `pmia_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
}

export async function impressaoDo(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", te.encode(token));
  return b64url(new Uint8Array(digest));
}

export function prefixoVisivel(token: string): string {
  return `${token.slice(0, 12)}…`;
}

interface KVComDelete extends KVNamespace {
  delete?(key: string): Promise<void>;
}

/**
 * Cria (ou troca) o token daquela conta e devolve o texto UMA vez.
 *
 * Recebe os dois KVs porque são dois endereços diferentes de propósito: a
 * impressão é global, senão a busca teria de adivinhar a conta antes de
 * conhecê-la; o registro do dono do token é escopado, como todo dado de conta.
 */
export async function criarTokenDaConta(
  kvGlobal: KVComDelete | undefined,
  kvDaConta: KVComDelete | undefined,
  contaId: string,
): Promise<{ token: string; registro: TokenDoMcp } | null> {
  if (!kvGlobal || !kvDaConta || !contaId) return null;

  // Troca de token revoga o anterior: dois tokens vivos para a mesma conta
  // seriam um deles esquecido em algum lugar, valendo para sempre.
  await revogarTokenDaConta(kvGlobal, kvDaConta);

  const token = gerarToken();
  const registro: TokenDoMcp = { contaId, criadoEm: Math.floor(Date.now() / 1000), prefixo: prefixoVisivel(token) };
  const impressao = await impressaoDo(token);

  await kvGlobal.put(chaveDaImpressao(impressao), JSON.stringify(registro));
  await kvDaConta.put(CHAVE_DO_MEU_TOKEN, JSON.stringify({ ...registro, impressao }));
  return { token, registro };
}

export async function lerMeuToken(kvDaConta: KVComDelete | undefined): Promise<(TokenDoMcp & { impressao: string }) | null> {
  if (!kvDaConta) return null;
  const bruto = await kvDaConta.get(CHAVE_DO_MEU_TOKEN);
  if (!bruto) return null;
  try {
    return JSON.parse(bruto) as TokenDoMcp & { impressao: string };
  } catch {
    return null;
  }
}

export async function revogarTokenDaConta(kvGlobal: KVComDelete | undefined, kvDaConta: KVComDelete | undefined): Promise<boolean> {
  const atual = await lerMeuToken(kvDaConta);
  if (!atual) return false;
  await kvGlobal?.delete?.(chaveDaImpressao(atual.impressao));
  await kvDaConta?.delete?.(CHAVE_DO_MEU_TOKEN);
  return true;
}

/** De quem é este token? `null` quando não é de conta nenhuma. */
export async function contaDoToken(kvGlobal: KVComDelete | undefined, token: string): Promise<string | null> {
  if (!kvGlobal || !token.startsWith("pmia_")) return null;
  const bruto = await kvGlobal.get(chaveDaImpressao(await impressaoDo(token)));
  if (!bruto) return null;
  try {
    return (JSON.parse(bruto) as TokenDoMcp).contaId || null;
  } catch {
    return null;
  }
}
