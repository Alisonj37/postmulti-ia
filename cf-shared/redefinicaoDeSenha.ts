// "Esqueci minha senha": o pedido de redefinição por link.
//
// O link carrega um token aleatório de 32 bytes. No KV fica só o SHA-256 dele
// — quem ler o armazenamento não consegue montar um link válido. O pedido vale
// uma hora e uma vez: usar apaga.

import { type KVNamespace } from "./kvStore";

export const VALIDADE_DO_LINK_S = 60 * 60;
/** Pedidos por e-mail por hora: o link não pode virar ferramenta de spam. */
export const MAX_PEDIDOS_POR_EMAIL = 3;

const chavePedido = (hash: string) => `senha_reset:${hash}`;
const chaveContagem = (email: string) => `senha_reset_email:${email}`;

async function sha256(texto: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function tokenAleatorio(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Este e-mail ainda pode pedir link nesta hora? Conta o pedido quando pode. */
export async function podePedir(kv: KVNamespace, email: string): Promise<boolean> {
  const feitos = Number(await kv.get(chaveContagem(email))) || 0;
  if (feitos >= MAX_PEDIDOS_POR_EMAIL) return false;
  await kv.put(chaveContagem(email), String(feitos + 1), { expirationTtl: VALIDADE_DO_LINK_S });
  return true;
}

/** Cria o pedido e devolve o token que vai no link. */
export async function criarPedido(kv: KVNamespace, contaId: string): Promise<string> {
  const token = tokenAleatorio();
  await kv.put(chavePedido(await sha256(token)), contaId, { expirationTtl: VALIDADE_DO_LINK_S });
  return token;
}

/** Usa o pedido: devolve a conta e apaga, para o link não servir duas vezes. */
export async function consumirPedido(kv: KVNamespace, token: string): Promise<string | null> {
  const limpo = String(token || "").trim();
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(limpo)) return null;
  const chave = chavePedido(await sha256(limpo));
  const contaId = await kv.get(chave);
  if (!contaId) return null;
  await kv.delete?.(chave);
  // Sem `delete` (dublê de teste antigo), sobrescreve com prazo mínimo.
  if (!kv.delete) await kv.put(chave, "", { expirationTtl: 60 });
  return contaId;
}
