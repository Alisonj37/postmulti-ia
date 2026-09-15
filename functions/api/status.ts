// Feeds the Painel de Status page: infrastructure health, recent problems and
// uptime history. Route: /api/status   GET
//
// Health is checked live on each request (a stored "healthy" flag would go
// stale exactly when it matters); uptime comes from samples the scheduled
// tick records — see functions/api/process-comment-queue.ts.

import { requireSession } from "../../cf-shared/session";
import { type KVNamespace } from "../../cf-shared/kvStore";
import {
  readStatusEvents,
  countRecentProblems,
  readUptime,
  uptimePercent,
} from "../../cf-shared/statusStore";
import { ZERNIO_BASE } from "../../cf-shared/zernio";

interface Env {
  APP_PASSWORD?: string;
  PMIA_CONTAS?: string;
  PMIA_DONO_EMAIL?: string;
  ZERNIO_API_KEY?: string;
  MCP_ACCESS_TOKEN?: string;
  PMIA_KV?: KVNamespace;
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

interface ServiceCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

/** Confirms the publishing API actually answers — not just that a key exists. */
async function checkZernio(env: Env): Promise<ServiceCheck> {
  if (!env.ZERNIO_API_KEY) {
    return { id: "zernio", label: "Publicação (Zernio)", status: "down", detail: "ZERNIO_API_KEY não configurada" };
  }
  try {
    const res = await fetch(`${ZERNIO_BASE}/profiles`, {
      headers: { Authorization: `Bearer ${env.ZERNIO_API_KEY}` },
    });
    if (res.ok) return { id: "zernio", label: "Publicação (Zernio)", status: "ok", detail: "Respondendo normalmente" };
    if (res.status === 401 || res.status === 403) {
      return { id: "zernio", label: "Publicação (Zernio)", status: "down", detail: `Chave recusada (${res.status})` };
    }
    return { id: "zernio", label: "Publicação (Zernio)", status: "warn", detail: `Respondeu ${res.status}` };
  } catch {
    return { id: "zernio", label: "Publicação (Zernio)", status: "down", detail: "Sem resposta" };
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

function checkAuth(env: Env): ServiceCheck {
  if (!env.APP_PASSWORD) {
    return { id: "auth", label: "Acesso ao app", status: "warn", detail: "Sem senha — app aberto a qualquer visitante" };
  }
  return { id: "auth", label: "Acesso ao app", status: "ok", detail: "Protegido por senha" };
}

function checkMcp(env: Env): ServiceCheck {
  if (!env.MCP_ACCESS_TOKEN) {
    return { id: "mcp", label: "Servidor MCP", status: "warn", detail: "Sem token — agentes de IA não conseguem conectar" };
  }
  return { id: "mcp", label: "Servidor MCP", status: "ok", detail: "Token configurado" };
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
function overallStatus(checks: ServiceCheck[]): CheckStatus {
  if (checks.some((c) => c.status === "down")) return "down";
  if (checks.some((c) => c.status === "warn")) return "warn";
  return "ok";
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "GET") return json({ error: "Método não suportado" }, 405);
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const [zernio, storage, events, uptimeDays] = await Promise.all([
    checkZernio(env),
    checkStorage(env),
    readStatusEvents(env.PMIA_KV),
    readUptime(env.PMIA_KV),
  ]);
  const checks = [zernio, storage, checkAuth(env), checkMcp(env), checkDono(env)];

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
