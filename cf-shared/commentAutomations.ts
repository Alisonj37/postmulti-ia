// "Comentário vira DM" — Instagram comment-triggered automations, native to
// this app (no ManyChat/n8n/VPS needed). Config lives in Cloudflare KV.
//
// Delay model: Cloudflare Pages Functions have no scheduled/cron handler (a
// Pages project isn't a standalone Worker, so it can't register a Cron
// Trigger), so a "wait N minutes" rule can't sleep inside a single request.
// Instead, matched delayed sends are queued in KV with a runAt timestamp, and
// processDueDms() flushes whatever is due. That function is called both
// opportunistically (from the webhook handler, on every incoming comment) and
// on a fixed schedule via a GitHub Actions workflow that pings
// /api/process-comment-queue every few minutes — see
// .github/workflows/process-comment-queue.yml.

import { readList, writeList, type KVNamespace } from "./kvStore";
import { sendInstagramDirectMessage, sendInstagramPrivateReply } from "./metaGraph";
import { logStatusEvent } from "./statusStore";

export type CommentMatchType = "contains" | "exact";

export interface CommentRule {
  id: string;
  name: string;
  /** id in the meta_accounts KV list (functions/api/meta-accounts.ts) */
  metaAccountId: string;
  /** Instagram Business Account id — denormalized so incoming webhook events can be matched without a second lookup */
  igUserId: string;
  keywords: string[];
  matchType: CommentMatchType;
  /** 0 = reply immediately; otherwise minutes to wait before sending the DM */
  delayMinutes: number;
  dmMessage: string;
  is_active: boolean;
  runs: number;
  last_run: string | null;
}

export interface PendingDm {
  id: string;
  ruleId: string;
  igUserId: string;
  recipientId: string;
  /** O comentário que originou a DM. Ausente nos itens enfileirados antes da Resposta Privada. */
  commentId?: string;
  message: string;
  runAt: string;
  createdAt: string;
}

export const COMMENT_RULES_KV_KEY = "comment_rules";
export const PENDING_DMS_KV_KEY = "pending_dms";
// Must match KV_KEY in functions/api/meta-accounts.ts.
const META_ACCOUNTS_KV_KEY = "meta_accounts";

interface MetaAccountLite {
  id: string;
  igUserId?: string;
  pageAccessToken: string;
}

export async function loadCommentRules(kv: KVNamespace | undefined): Promise<CommentRule[]> {
  return readList<CommentRule>(kv, COMMENT_RULES_KV_KEY);
}

export async function saveCommentRules(kv: KVNamespace, list: CommentRule[]): Promise<void> {
  await writeList(kv, COMMENT_RULES_KV_KEY, list);
}

export interface NewCommentRuleInput {
  name: string;
  metaAccountId: string;
  igUserId: string;
  keywords: string[];
  matchType?: CommentMatchType;
  delayMinutes?: number;
  dmMessage: string;
  is_active?: boolean;
}

/** Shared create logic — used by both /api/comment-rules and (optionally) future MCP tools. */
/**
 * O maior atraso aceito: seis dias.
 *
 * A Resposta Privada da Meta só vale até 7 dias depois do comentário. Uma
 * regra com atraso maior enfileiraria DMs que a Meta recusaria na hora de
 * sair — com um dia de folga para o relógio do agendador.
 */
export const ATRASO_MAXIMO_MIN = 6 * 24 * 60;

export async function createCommentRule(kv: KVNamespace, input: NewCommentRuleInput): Promise<CommentRule> {
  if (!input.name?.trim()) throw new Error("name é obrigatório");
  if (!input.igUserId) throw new Error("igUserId é obrigatório — selecione uma conta Instagram conectada em Meta Business Direto");
  const keywords = (input.keywords || []).map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (keywords.length === 0) throw new Error("keywords é obrigatório (ao menos 1 palavra-chave)");
  if (!input.dmMessage?.trim()) throw new Error("dmMessage é obrigatório");

  const list = await loadCommentRules(kv);
  const item: CommentRule = {
    id: `crule-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: input.name.trim(),
    metaAccountId: input.metaAccountId,
    igUserId: input.igUserId,
    keywords,
    matchType: input.matchType || "contains",
    delayMinutes: Math.min(ATRASO_MAXIMO_MIN, Math.max(0, input.delayMinutes ?? 0)),
    dmMessage: input.dmMessage.trim(),
    is_active: input.is_active ?? true,
    runs: 0,
    last_run: null,
  };
  await saveCommentRules(kv, [...list, item]);
  return item;
}

export async function setCommentRuleActive(kv: KVNamespace, id: string, active: boolean): Promise<CommentRule[]> {
  const list = await loadCommentRules(kv);
  const updated = list.map((r) => (r.id === id ? { ...r, is_active: active } : r));
  await saveCommentRules(kv, updated);
  return updated;
}

export async function deleteCommentRule(kv: KVNamespace, id: string): Promise<CommentRule[]> {
  const list = await loadCommentRules(kv);
  const updated = list.filter((r) => r.id !== id);
  await saveCommentRules(kv, updated);
  return updated;
}

async function recordRuleRun(kv: KVNamespace, id: string): Promise<void> {
  const list = await loadCommentRules(kv);
  const updated = list.map((r) => (r.id === id ? { ...r, runs: r.runs + 1, last_run: new Date().toISOString() } : r));
  await saveCommentRules(kv, updated);
}

function matchesRule(rule: CommentRule, commentText: string): boolean {
  const text = commentText.toLowerCase().trim();
  if (rule.matchType === "exact") return rule.keywords.some((k) => text === k);
  return rule.keywords.some((k) => text.includes(k));
}

async function findMetaAccount(kv: KVNamespace, igUserId: string): Promise<MetaAccountLite | undefined> {
  const accounts = await readList<MetaAccountLite>(kv, META_ACCOUNTS_KV_KEY);
  return accounts.find((a) => a.igUserId === igUserId);
}

/**
 * Manda a DM de uma regra.
 *
 * Com o id do comentário, vai como Resposta Privada — o único jeito que a Meta
 * aceita de escrever para quem só comentou. Sem ele (itens enfileirados antes
 * desta versão), cai no envio antigo pelo id da pessoa, que só funciona se ela
 * tiver mandado mensagem nas últimas 24 horas.
 */
async function enviar(igUserId: string, commentId: string | undefined, recipientId: string, message: string, token: string) {
  if (commentId) return sendInstagramPrivateReply(igUserId, commentId, message, token);
  return sendInstagramDirectMessage(igUserId, recipientId, message, token);
}

async function sendDmForRule(kv: KVNamespace, rule: CommentRule, comment: IncomingComment): Promise<void> {
  const account = await findMetaAccount(kv, rule.igUserId);
  if (!account) {
    await logStatusEvent(kv, "warning", "Comentário vira DM", `Nenhuma conta Meta com igUserId=${rule.igUserId} para a regra "${rule.name}"`);
    return;
  }
  try {
    await enviar(rule.igUserId, comment.commentId || undefined, comment.commenterId, rule.dmMessage, account.pageAccessToken);
    await recordRuleRun(kv, rule.id);
  } catch (err) {
    await logStatusEvent(
      kv,
      "error",
      "Comentário vira DM",
      `Falha ao enviar DM da regra "${rule.name}": ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

/** Marca de "este comentário já foi atendido". Oito dias: cobre a janela de 7 da Meta. */
const CHAVE_ATENDIDO = (commentId: string) => `dm_comentario:${commentId}`;
const TTL_ATENDIDO = 8 * 24 * 60 * 60;

export interface IncomingComment {
  igUserId: string;
  commentId: string;
  commentText: string;
  commenterId: string;
}

/**
 * Matches an incoming Instagram comment against active rules for that
 * account. Rules with delayMinutes === 0 send the DM right away; the rest are
 * queued in KV for processDueDms() to pick up later.
 */
export async function handleIncomingComment(kv: KVNamespace | undefined, comment: IncomingComment): Promise<void> {
  if (!kv) return;
  // A PRÓPRIA CONTA NÃO RECEBE DM DELA MESMA. Quando o dono responde "o link
  // está na DM" embaixo do post, a palavra-chave casa e a regra dispararia
  // contra a própria conta.
  if (comment.commenterId && comment.commenterId === comment.igUserId) return;

  const rules = (await loadCommentRules(kv)).filter((r) => r.is_active && r.igUserId === comment.igUserId);
  const matched = rules.filter((r) => matchesRule(r, comment.commentText));
  if (matched.length === 0) return;

  // UM COMENTÁRIO, UMA RESPOSTA. A Meta reentrega o mesmo evento quando não
  // recebe o "ok" a tempo, e só aceita uma Resposta Privada por comentário:
  // sem esta marca, a segunda entrega viraria uma falha registrada no painel
  // de status — ou, nas regras com atraso, um segundo item na fila.
  if (comment.commentId) {
    if (await kv.get(CHAVE_ATENDIDO(comment.commentId))) return;
    await kv.put(CHAVE_ATENDIDO(comment.commentId), "1", { expirationTtl: TTL_ATENDIDO });
  }

  const now = Date.now();
  const toQueue: PendingDm[] = [];

  for (const rule of matched) {
    if (rule.delayMinutes <= 0) {
      await sendDmForRule(kv, rule, comment);
    } else {
      toQueue.push({
        id: `dm-${now}-${Math.random().toString(36).slice(2, 8)}`,
        ruleId: rule.id,
        igUserId: rule.igUserId,
        recipientId: comment.commenterId,
        commentId: comment.commentId || undefined,
        message: rule.dmMessage,
        runAt: new Date(now + rule.delayMinutes * 60_000).toISOString(),
        createdAt: new Date(now).toISOString(),
      });
    }
  }

  if (toQueue.length > 0) {
    const pending = await readList<PendingDm>(kv, PENDING_DMS_KV_KEY);
    await writeList(kv, PENDING_DMS_KV_KEY, [...pending, ...toQueue]);
  }
}

/**
 * Sends every queued DM whose delay has elapsed and removes it from the
 * queue. Safe to call frequently/concurrently-ish — each call re-reads the
 * list, so at worst a DM already sent in a racing call gets resent once (no
 * dedupe token is kept). Returns how many were sent and how many remain queued.
 */
export async function processDueDms(kv: KVNamespace | undefined): Promise<{ processed: number; remaining: number }> {
  if (!kv) return { processed: 0, remaining: 0 };
  const pending = await readList<PendingDm>(kv, PENDING_DMS_KV_KEY);
  const now = Date.now();
  const due = pending.filter((p) => new Date(p.runAt).getTime() <= now);
  const notDue = pending.filter((p) => new Date(p.runAt).getTime() > now);
  if (due.length === 0) return { processed: 0, remaining: notDue.length };

  // Remove due items from the queue up-front so a slow Graph API call can't
  // cause the next tick (opportunistic or scheduled) to double-send them.
  await writeList(kv, PENDING_DMS_KV_KEY, notDue);

  for (const item of due) {
    try {
      const account = await findMetaAccount(kv, item.igUserId);
      if (!account) throw new Error(`Nenhuma conta Meta com igUserId=${item.igUserId}`);
      await enviar(item.igUserId, item.commentId, item.recipientId, item.message, account.pageAccessToken);
      await recordRuleRun(kv, item.ruleId);
    } catch (err) {
      await logStatusEvent(
        kv,
        "error",
        "Comentário vira DM",
        `Falha ao enviar DM enfileirado: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return { processed: due.length, remaining: notDue.length };
}
