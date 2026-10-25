// Autenticação restrita por escopo (Chaves de API do Agente Hermes `pmia_hermes_...`)
// e Sistema de Webhooks de Eventos em Tempo Real para notificar o Agente Hermes
// sobre ações concluídas (criação de posts, falhas de agendamento, automações, etc.).

import { readList, writeList, type KVNamespace } from "./kvStore";
import { categorizeMcpTool, normalizeHermesToolName, type HermesToolCategory } from "./hermesAgent";
import type { ActivityLogEntry } from "./activityLog";

export type HermesScope = "hermes:read" | "hermes:write" | "hermes:delete";

export type HermesWebhookEventType =
  | "post.created"
  | "post.scheduled"
  | "post.failed"
  | "automation.triggered"
  | "account.connected"
  | "hermes.command_executed";

export const HERMES_WEBHOOK_EVENT_OPTIONS: {
  id: HermesWebhookEventType;
  label: string;
  description: string;
}[] = [
  {
    id: "post.created",
    label: "Post ou Artigo Criado (`post.created`)",
    description: "Dispara quando um post social, carrossel ou artigo WordPress é publicado com sucesso.",
  },
  {
    id: "post.scheduled",
    label: "Post Agendado (`post.scheduled`)",
    description: "Dispara quando uma publicação ou vídeo é agendado para envio futuro.",
  },
  {
    id: "post.failed",
    label: "Falha de Publicação ou Agendamento (`post.failed`)",
    description: "Dispara imediatamente quando uma tentativa de publicação ou agendamento falha.",
  },
  {
    id: "automation.triggered",
    label: "Automação Disparada (`automation.triggered`)",
    description: "Dispara quando uma regra de repost, webhook ou Comentário → DM é executada.",
  },
  {
    id: "account.connected",
    label: "Conta ou Credencial Conectada (`account.connected`)",
    description: "Dispara quando uma conta OAuth, site WordPress ou chave de API é configurada.",
  },
  {
    id: "hermes.command_executed",
    label: "Comando do Agente Hermes Concluído (`hermes.command_executed`)",
    description: "Dispara quando o próprio Agente Hermes conclui uma ação de escrita no PostMulti IA.",
  },
];

export interface HermesApiKeyRecord {
  id: string;
  name: string;
  contaId: string;
  prefixo: string;
  hash: string;
  scopes: HermesScope[];
  allowedCategories: HermesToolCategory[];
  createdAt: string;
  lastUsedAt: string | null;
}

export interface HermesWebhookSubscription {
  id: string;
  name: string;
  url: string;
  /** Mascarado ao retornar para a UI exceto na criação. */
  secret: string;
  events: HermesWebhookEventType[];
  is_active: boolean;
  createdAt: string;
  lastTriggeredAt: string | null;
  lastStatus: "ok" | "error" | null;
  lastHttpCode: number | null;
  totalDeliveries: number;
  failedDeliveries: number;
}

export interface HermesWebhookDeliveryLog {
  id: string;
  webhookId: string;
  webhookName: string;
  event: HermesWebhookEventType | "webhook.test";
  timestamp: string;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  error?: string;
  payloadSummary: string;
}

interface KVWithDelete extends KVNamespace {
  delete?(key: string): Promise<void>;
}

export const HERMES_KEYS_LIST_KV = "hermes_api_keys:v1";
export const HERMES_WEBHOOKS_KV = "hermes_webhooks:v1";
export const HERMES_WEBHOOK_DELIVERIES_KV = "hermes_webhook_deliveries:v1";
const MAX_WEBHOOK_DELIVERIES = 40;

const globalKeyByHash = (hash: string) => `hermes_api_key:${hash}`;
const te = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function generateHermesApiKeyToken(): string {
  return `pmia_hermes_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
}

export function generateHermesWebhookSecret(): string {
  return `whsec_${b64url(crypto.getRandomValues(new Uint8Array(24)))}`;
}

export async function hashHermesToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", te.encode(token));
  return b64url(new Uint8Array(digest));
}

export async function signHermesWebhookPayload(secret: string, body: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    te.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, te.encode(body));
  return `sha256=${toHex(new Uint8Array(sig))}`;
}

/**
 * Classifica o tipo de operação de uma ferramenta MCP em leitura (`hermes:read`),
 * escrita (`hermes:write`) ou exclusão (`hermes:delete`).
 */
export function requiredScopeForTool(rawToolName: string): HermesScope {
  const name = normalizeHermesToolName(rawToolName);
  if (
    name.startsWith("delete_") ||
    name.startsWith("cancel_") ||
    name.includes("_delete")
  ) {
    return "hermes:delete";
  }
  if (
    name.startsWith("list_") ||
    name.startsWith("get_") ||
    name.startsWith("search_") ||
    name === "scrape_url" ||
    name === "analyze_viral_opportunity" ||
    name === "research_viral_opportunity"
  ) {
    return "hermes:read";
  }
  return "hermes:write";
}

/**
 * Verifica se uma ferramenta é permitida pelos escopos e categorias de uma chave restrita do Agente Hermes.
 */
export function isToolAllowedByHermesKey(
  rawToolName: string,
  scopes: HermesScope[],
  allowedCategories?: HermesToolCategory[],
): { allowed: boolean; reason?: string } {
  const name = normalizeHermesToolName(rawToolName);
  const neededScope = requiredScopeForTool(name);

  if (!scopes.includes(neededScope)) {
    return {
      allowed: false,
      reason: `A chave do Agente Hermes não possui o escopo necessário (${neededScope}) para executar "${name}".`,
    };
  }

  if (Array.isArray(allowedCategories) && allowedCategories.length > 0) {
    const cat = categorizeMcpTool(name);
    if (!allowedCategories.includes(cat)) {
      return {
        allowed: false,
        reason: `A chave do Agente Hermes não está autorizada para a categoria "${cat}" (ferramenta "${name}").`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Cria uma nova chave de API restrita para o Agente Hermes e salva apenas o hash SHA-256 no KV.
 */
export async function createHermesScopedKey(
  kvGlobal: KVWithDelete | undefined,
  kvAccount: KVWithDelete | undefined,
  input: {
    contaId: string;
    name: string;
    scopes: HermesScope[];
    allowedCategories?: HermesToolCategory[];
  },
): Promise<{ token: string; record: Omit<HermesApiKeyRecord, "hash"> } | null> {
  if (!kvGlobal || !kvAccount) return null;

  const validScopes: HermesScope[] = Array.from(
    new Set(
      (input.scopes || []).filter(
        (s): s is HermesScope =>
          s === "hermes:read" || s === "hermes:write" || s === "hermes:delete",
      ),
    ),
  );
  if (validScopes.length === 0) {
    validScopes.push("hermes:read");
  }

  const defaultCats: HermesToolCategory[] = [
    "social",
    "wordpress",
    "content_studio",
    "media_ai",
    "video",
    "automations",
  ];
  const validCategories: HermesToolCategory[] =
    Array.isArray(input.allowedCategories) && input.allowedCategories.length > 0
      ? input.allowedCategories
      : defaultCats;

  const token = generateHermesApiKeyToken();
  const hash = await hashHermesToken(token);
  const id = `hkey_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const fullRecord: HermesApiKeyRecord = {
    id,
    name: String(input.name || "Agente Hermes").trim().slice(0, 64),
    contaId: input.contaId || "owner",
    prefixo: `${token.slice(0, 18)}…`,
    hash,
    scopes: validScopes,
    allowedCategories: validCategories,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };

  const existing = await readList<HermesApiKeyRecord>(kvAccount, HERMES_KEYS_LIST_KV);
  const updated = [fullRecord, ...existing].slice(0, 20);
  await writeList(kvAccount, HERMES_KEYS_LIST_KV, updated);
  await kvGlobal.put(globalKeyByHash(hash), JSON.stringify(fullRecord));

  const { hash: _hidden, ...publicRecord } = fullRecord;
  return { token, record: publicRecord };
}

export async function listHermesScopedKeys(
  kvAccount: KVNamespace | undefined,
): Promise<Omit<HermesApiKeyRecord, "hash">[]> {
  if (!kvAccount) return [];
  const list = await readList<HermesApiKeyRecord>(kvAccount, HERMES_KEYS_LIST_KV);
  return list.map(({ hash: _h, ...rest }) => rest);
}

export async function revokeHermesScopedKey(
  kvGlobal: KVWithDelete | undefined,
  kvAccount: KVWithDelete | undefined,
  keyId: string,
): Promise<boolean> {
  if (!kvAccount) return false;
  const list = await readList<HermesApiKeyRecord>(kvAccount, HERMES_KEYS_LIST_KV);
  const target = list.find((k) => k.id === keyId);
  if (!target) return false;

  const remaining = list.filter((k) => k.id !== keyId);
  await writeList(kvAccount, HERMES_KEYS_LIST_KV, remaining);
  if (kvGlobal && target.hash) {
    await kvGlobal.delete?.(globalKeyByHash(target.hash));
  }
  return true;
}

export async function verifyHermesScopedKey(
  kvGlobal: KVNamespace | undefined,
  token: string,
): Promise<HermesApiKeyRecord | null> {
  if (!kvGlobal || !token.startsWith("pmia_hermes_")) return null;
  const hash = await hashHermesToken(token);
  const raw = await kvGlobal.get(globalKeyByHash(hash));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as HermesApiKeyRecord;
  } catch {
    return null;
  }
}

// ============================================================================
// Validação Anti-SSRF e Gestão de Webhooks de Eventos do Agente Hermes
// ============================================================================

export function assertSafeHermesWebhookUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) throw new Error("Informe a URL do Webhook do Agente Hermes.");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("URL de Webhook inválida.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("O Webhook do Agente Hermes exige HTTPS por segurança.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("A URL do Webhook não pode conter credenciais embutidas.");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new Error("URL de Webhook bloqueada: endereços de rede privada ou interna não são permitidos.");
  }
  return parsed.toString();
}

export async function listHermesWebhooks(
  kvAccount: KVNamespace | undefined,
): Promise<HermesWebhookSubscription[]> {
  if (!kvAccount) return [];
  const list = await readList<HermesWebhookSubscription>(kvAccount, HERMES_WEBHOOKS_KV);
  return list.map((w) => ({
    ...w,
    secret: w.secret ? `${w.secret.slice(0, 10)}••••••••` : "",
  }));
}

export async function listHermesWebhookDeliveries(
  kvAccount: KVNamespace | undefined,
): Promise<HermesWebhookDeliveryLog[]> {
  if (!kvAccount) return [];
  return readList<HermesWebhookDeliveryLog>(kvAccount, HERMES_WEBHOOK_DELIVERIES_KV);
}

export async function createHermesWebhook(
  kvAccount: KVNamespace | undefined,
  input: {
    name: string;
    url: string;
    events: HermesWebhookEventType[];
    secret?: string;
  },
): Promise<{ webhook: HermesWebhookSubscription; rawSecret: string }> {
  if (!kvAccount) throw new Error("Armazenamento KV não disponível.");
  const safeUrl = assertSafeHermesWebhookUrl(input.url);
  const validEvents = Array.from(
    new Set(
      (input.events || []).filter((e): e is HermesWebhookEventType =>
        HERMES_WEBHOOK_EVENT_OPTIONS.some((opt) => opt.id === e),
      ),
    ),
  );
  if (validEvents.length === 0) {
    throw new Error("Selecione pelo menos um evento para notificar o Agente Hermes.");
  }

  const rawSecret =
    input.secret && input.secret.trim().length >= 12
      ? input.secret.trim()
      : generateHermesWebhookSecret();

  const sub: HermesWebhookSubscription = {
    id: `hwh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: String(input.name || "Webhook Agente Hermes").trim().slice(0, 64),
    url: safeUrl,
    secret: rawSecret,
    events: validEvents,
    is_active: true,
    createdAt: new Date().toISOString(),
    lastTriggeredAt: null,
    lastStatus: null,
    lastHttpCode: null,
    totalDeliveries: 0,
    failedDeliveries: 0,
  };

  const list = await readList<HermesWebhookSubscription>(kvAccount, HERMES_WEBHOOKS_KV);
  await writeList(kvAccount, HERMES_WEBHOOKS_KV, [sub, ...list].slice(0, 15));

  return {
    webhook: {
      ...sub,
      secret: `${rawSecret.slice(0, 10)}••••••••`,
    },
    rawSecret,
  };
}

export async function toggleHermesWebhook(
  kvAccount: KVNamespace | undefined,
  id: string,
  active: boolean,
): Promise<HermesWebhookSubscription[]> {
  if (!kvAccount) return [];
  const list = await readList<HermesWebhookSubscription>(kvAccount, HERMES_WEBHOOKS_KV);
  const updated = list.map((w) => (w.id === id ? { ...w, is_active: Boolean(active) } : w));
  await writeList(kvAccount, HERMES_WEBHOOKS_KV, updated);
  return listHermesWebhooks(kvAccount);
}

export async function deleteHermesWebhook(
  kvAccount: KVNamespace | undefined,
  id: string,
): Promise<boolean> {
  if (!kvAccount) return false;
  const list = await readList<HermesWebhookSubscription>(kvAccount, HERMES_WEBHOOKS_KV);
  const filtered = list.filter((w) => w.id !== id);
  if (filtered.length === list.length) return false;
  await writeList(kvAccount, HERMES_WEBHOOKS_KV, filtered);
  return true;
}

/**
 * Converte um registro do Activity Log em um tipo de evento de Webhook do Agente Hermes.
 */
export function mapActivityToHermesWebhookEvent(
  entry: ActivityLogEntry,
): HermesWebhookEventType {
  if (entry.actor === "hermes" || entry.action.startsWith("hermes_")) {
    return "hermes.command_executed";
  }
  if (entry.category === "post_creation") {
    if (entry.status === "error" || entry.action.includes("failed")) {
      return "post.failed";
    }
    if (entry.action.includes("scheduled")) {
      return "post.scheduled";
    }
    return "post.created";
  }
  if (entry.category === "automation_trigger") {
    return "automation.triggered";
  }
  return "account.connected";
}

/**
 * Dispara notificações de Webhook em tempo real para todas as inscrições ativas
 * do Agente Hermes que assinam o evento informado.
 */
export async function dispatchHermesWebhookEvent(
  kvAccount: KVNamespace | undefined,
  eventType: HermesWebhookEventType | "webhook.test",
  payload: Record<string, unknown>,
  targetWebhookId?: string,
): Promise<HermesWebhookDeliveryLog[]> {
  if (!kvAccount) return [];
  const hooks = await readList<HermesWebhookSubscription>(kvAccount, HERMES_WEBHOOKS_KV);
  const activeHooks = hooks.filter((w) => {
    if (targetWebhookId) return w.id === targetWebhookId;
    if (!w.is_active) return false;
    if (eventType === "webhook.test") return true;
    return w.events.includes(eventType);
  });

  if (activeHooks.length === 0) return [];

  const deliveries: HermesWebhookDeliveryLog[] = [];
  const nowIso = new Date().toISOString();

  for (const hook of activeHooks) {
    const deliveryId = `del_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const startedAt = Date.now();
    let ok = false;
    let statusCode: number | null = null;
    let errText: string | undefined;

    try {
      const safeUrl = assertSafeHermesWebhookUrl(hook.url);
      const envelope = {
        id: deliveryId,
        event: eventType,
        timestamp: nowIso,
        source: "postmulti-ia",
        agent: "hermes",
        data: payload,
      };
      const bodyStr = JSON.stringify(envelope);
      const signature = await signHermesWebhookPayload(hook.secret || "pmia", bodyStr);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch(safeUrl, {
          method: "POST",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "PostMulti-IA-Hermes-Webhook/2.11",
            "X-PostMulti-Event": eventType,
            "X-PostMulti-Delivery-Id": deliveryId,
            "X-PostMulti-Timestamp": nowIso,
            "X-Hermes-Signature-256": signature,
          },
          body: bodyStr,
        });
        statusCode = res.status;
        ok = res.status >= 200 && res.status < 300;
        if (!ok) {
          errText = `HTTP ${res.status}`;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      ok = false;
      errText = e instanceof Error ? e.message : "Falha de conexão";
    }

    const latencyMs = Date.now() - startedAt;
    hook.lastTriggeredAt = nowIso;
    hook.lastStatus = ok ? "ok" : "error";
    hook.lastHttpCode = statusCode;
    hook.totalDeliveries = (hook.totalDeliveries || 0) + 1;
    if (!ok) {
      hook.failedDeliveries = (hook.failedDeliveries || 0) + 1;
    }

    deliveries.push({
      id: deliveryId,
      webhookId: hook.id,
      webhookName: hook.name,
      event: eventType,
      timestamp: nowIso,
      ok,
      statusCode,
      latencyMs,
      ...(errText ? { error: errText } : {}),
      payloadSummary: String(
        payload.title || payload.action || payload.message || eventType,
      ).slice(0, 120),
    });
  }

  try {
    await writeList(kvAccount, HERMES_WEBHOOKS_KV, hooks);
    const prevDeliveries = await readList<HermesWebhookDeliveryLog>(
      kvAccount,
      HERMES_WEBHOOK_DELIVERIES_KV,
    );
    await writeList(
      kvAccount,
      HERMES_WEBHOOK_DELIVERIES_KV,
      [...deliveries, ...prevDeliveries].slice(0, MAX_WEBHOOK_DELIVERIES),
    );
  } catch {
    // Best-effort
  }

  return deliveries;
}
