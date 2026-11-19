// Feeds the Painel de Status page: infrastructure health, recent problems and
// uptime history. Route: /api/status   GET
//
// Health is checked live on each request (a stored "healthy" flag would go
// stale exactly when it matters); uptime comes from samples the scheduled
// tick records — see functions/api/process-comment-queue.ts.

import { contasHabilitadas, identificar, kvDoPedido, type AcessoEnv, type Identidade, type KVDoAcesso } from "../../cf-shared/acesso";
import { readList, type KVNamespace } from "../../cf-shared/kvStore";
import { lerMeuToken } from "../../cf-shared/mcpDaConta";
import { fetchWithTimeout } from "../../cf-shared/timeout";
import { summarizeAccountTokens } from "../../cf-shared/tokenValidity";
import {
  readStatusEvents,
  countRecentProblems,
  readUptime,
  uptimePercent,
} from "../../cf-shared/statusStore";
import { ZERNIO_BASE } from "../../cf-shared/zernio";

interface Env extends AcessoEnv {
  APP_PASSWORD?: string;
  PMIA_CONTAS?: string;
  PMIA_DONO_EMAIL?: string;
  PMIA_JWT_SECRET?: string;
  ZERNIO_API_KEY?: string;
  MCP_ACCESS_TOKEN?: string;
  PMIA_KV?: KVDoAcesso;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export type CheckStatus = "ok" | "warn" | "down";

export interface ServiceCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  actionTo?: string;
  actionLabel?: string;
}

async function readApiKeysMap(kv: KVNamespace | undefined): Promise<Record<string, string>> {
  if (!kv) return {};
  try {
    const raw = await kv.get("api_keys");
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Confirms publishing integration (Zernio when configured, or direct social APIs without false "down"). */
export async function checkZernio(
  env: Env,
  kvKeys: Record<string, string>,
  directAccountsCount: number,
): Promise<ServiceCheck> {
  const zernioKey = (kvKeys.zernio || env.ZERNIO_API_KEY || "").trim();
  if (!zernioKey) {
    if (directAccountsCount > 0) {
      return {
        id: "zernio",
        label: "Canais de Publicação",
        status: "ok",
        detail: `Operando via APIs diretas (${directAccountsCount} conta(s)) — Zernio não utilizado`,
      };
    }
    return {
      id: "zernio",
      label: "Canais de Publicação",
      status: "warn",
      detail: "Nenhuma conta direta ou chave Zernio conectada ainda",
      actionTo: "/accounts",
      actionLabel: "Conectar conta",
    };
  }
  try {
    const res = await fetchWithTimeout(`${ZERNIO_BASE}/profiles`, {
      headers: { Authorization: `Bearer ${zernioKey}` },
    });
    if (res.ok) return { id: "zernio", label: "Publicação (Zernio)", status: "ok", detail: "Respondendo normalmente" };
    if (res.status === 401 || res.status === 403) {
      return {
        id: "zernio",
        label: "Publicação (Zernio)",
        status: "down",
        detail: `Chave recusada (${res.status})`,
        actionTo: "/settings",
        actionLabel: "Atualizar chave",
      };
    }
    return { id: "zernio", label: "Publicação (Zernio)", status: "warn", detail: `Respondeu ${res.status}` };
  } catch {
    return { id: "zernio", label: "Publicação (Zernio)", status: "down", detail: "Sem resposta da API Zernio" };
  }
}

async function checkStorage(env: Env): Promise<ServiceCheck> {
  if (!env.PMIA_KV) {
    return { id: "kv", label: "Armazenamento (KV)", status: "down", detail: "Namespace PMIA_KV não vinculado" };
  }
  try {
    // A read proves the binding really works, not just that it's declared.
    await env.PMIA_KV.get("api_keys");
    return { id: "kv", label: "Armazenamento (KV)", status: "ok", detail: "Leitura e escrita disponíveis" };
  } catch {
    return { id: "kv", label: "Armazenamento (KV)", status: "down", detail: "Falha ao ler do KV" };
  }
}

export function checkAuth(env: Env): ServiceCheck {
  if (contasHabilitadas(env)) {
    return {
      id: "auth",
      label: "Acesso ao app",
      status: "ok",
      detail: env.APP_PASSWORD ? "Protegido por login de contas e senha mestre" : "Protegido por login de contas",
    };
  }
  if (!env.APP_PASSWORD) {
    return { id: "auth", label: "Acesso ao app", status: "warn", detail: "Sem senha — app aberto a qualquer visitante" };
  }
  return { id: "auth", label: "Acesso ao app", status: "ok", detail: "Protegido por senha" };
}

export async function checkMcp(
  env: Env,
  identidade: Identidade | null,
  kv: KVNamespace | undefined,
): Promise<ServiceCheck> {
  if (env.MCP_ACCESS_TOKEN) {
    return { id: "mcp", label: "Servidor MCP", status: "ok", detail: "Token global configurado" };
  }
  if (identidade?.conta && kv) {
    const contaToken = await lerMeuToken(kv).catch(() => null);
    if (contaToken) {
      return { id: "mcp", label: "Servidor MCP", status: "ok", detail: "Token MCP da conta ativo" };
    }
  }
  // MCP é opcional: não configurar um agente externo não significa falha do app.
  return {
    id: "mcp",
    label: "Servidor MCP",
    status: "ok",
    detail: "Opcional — sem token MCP configurado no momento",
    actionTo: "/meu-mcp",
    actionLabel: "Configurar MCP",
  };
}

export async function checkTokens(kv: KVNamespace | undefined, nowMs = Date.now()): Promise<ServiceCheck> {
  const [metaAccounts, linkedinAccounts] = await Promise.all([
    readList<{ id: string; label: string; obtainedAt?: string; expiresAt?: string; neverExpires?: boolean }>(kv, "meta_accounts"),
    readList<{ id: string; label: string; obtainedAt?: string; expiresAt?: string }>(kv, "linkedin_accounts"),
  ]);
  const summary = summarizeAccountTokens(metaAccounts, linkedinAccounts, nowMs);
  if (summary.total === 0) {
    return {
      id: "tokens",
      label: "Validade dos Tokens (Meta / LinkedIn)",
      status: "ok",
      detail: "Nenhuma conta direta Meta/LinkedIn cadastrada",
    };
  }
  if (summary.expired > 0) {
    const expiredNames = summary.items
      .filter((i) => i.validity.status === "expired")
      .map((i) => i.label)
      .slice(0, 3)
      .join(", ");
    return {
      id: "tokens",
      label: "Validade dos Tokens (Meta / LinkedIn)",
      status: "down",
      detail: `${summary.expired} token(s) expirado(s): ${expiredNames}`,
      actionTo: "/accounts",
      actionLabel: "Renovar em 1 clique",
    };
  }
  if (summary.expiring > 0) {
    const soonNames = summary.items
      .filter((i) => i.validity.status === "expiring")
      .map((i) => `${i.label} (${i.validity.daysRemaining}d)`)
      .slice(0, 3)
      .join(", ");
    return {
      id: "tokens",
      label: "Validade dos Tokens (Meta / LinkedIn)",
      status: "warn",
      detail: `${summary.expiring} token(s) expirando em breve: ${soonNames}`,
      actionTo: "/accounts",
      actionLabel: "Renovar agora",
    };
  }
  return {
    id: "tokens",
    label: "Validade dos Tokens (Meta / LinkedIn)",
    status: "ok",
    detail: `${summary.total} conta(s) direta(s) com token monitorado e válido`,
  };
}

/**
 * O dono é reconhecível nesta instalação?
 *
 * Com o regime de contas ligado e PMIA_DONO_EMAIL faltando, NINGUÉM é dono —
 * nem quem administra o produto. Os limites de plano então se desligam por
 * conta própria (ver `planoEfetivo`), porque trancar nesse estado não protege
 * receita nenhuma e deixa o administrador sem porta de volta por dentro.
 *
 * O aviso existe para esse estado não virar permanente: enquanto ele durar,
 * TODO cliente usa o produto sem teto, pagando ou não.
 */
function checkDono(env: Env): ServiceCheck {
  const comContas = (env.PMIA_CONTAS || "").trim().toLowerCase() === "true";
  if (!comContas) {
    return { id: "dono", label: "Dono da instalação", status: "ok", detail: "Instalação de dono único — não usa planos" };
  }
  if (!(env.PMIA_DONO_EMAIL || "").trim()) {
    return {
      id: "dono",
      label: "Dono da instalação",
      status: "warn",
      detail: "Sem PMIA_DONO_EMAIL — os limites de plano estão DESLIGADOS e todo cliente usa sem teto",
    };
  }
  return { id: "dono", label: "Dono da instalação", status: "ok", detail: "Limites de plano valendo" };
}

/** A single "down" drags the whole system down; warnings only degrade it. */
export function overallStatus(checks: ServiceCheck[]): CheckStatus {
  if (checks.some((c) => c.status === "down")) return "down";
  if (checks.some((c) => c.status === "warn")) return "warn";
  return "ok";
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "GET") return json({ error: "Método não suportado" }, 405);

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  const kv = kvDoPedido(env, identidade);
  const [kvKeys, metaList, ytList, liList, ttList] = await Promise.all([
    readApiKeysMap(kv),
    readList<unknown>(kv, "meta_accounts"),
    readList<unknown>(kv, "youtube_accounts"),
    readList<unknown>(kv, "linkedin_accounts"),
    readList<unknown>(kv, "tiktok_accounts"),
  ]);
  const directAccountsCount = metaList.length + ytList.length + liList.length + ttList.length;

  const [zernio, storage, mcp, tokens, events, uptimeDays] = await Promise.all([
    checkZernio(env, kvKeys, directAccountsCount),
    checkStorage(env),
    checkMcp(env, identidade, kv),
    checkTokens(kv),
    readStatusEvents(env.PMIA_KV),
    readUptime(env.PMIA_KV),
  ]);
  const checks = [zernio, tokens, storage, checkAuth(env), mcp, checkDono(env)];

  return json({
    overall: overallStatus(checks),
    checks,
    problems24h: countRecentProblems(events),
    uptime: {
      percent: uptimePercent(uptimeDays),
      days: [...uptimeDays].reverse(), // oldest → newest, ready to chart
    },
    events: events.slice(0, 25),
    checkedAt: new Date().toISOString(),
  });
};
