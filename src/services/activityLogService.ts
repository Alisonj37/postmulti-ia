// Serviço cliente do Registro de Atividades (Activity Log).
// Mantém persistência híbrida (localStorage imediato + sincronização com /api/activity-log no KV)
// e notifica ouvintes em tempo real via CustomEvent e BroadcastChannel.

import { apiFetch } from "@/lib/apiClient";
import {
  createActivityEntry,
  isHermesActivityEntry,
  summarizeActivityLog,
  MAX_ACTIVITY_EVENTS,
  type ActivityActor,
  type ActivityCategory,
  type ActivityLogEntry,
  type ActivityLogSummary,
  type ActivityStatus,
} from "../../cf-shared/activityLog";

export { isHermesActivityEntry };
export type {
  ActivityActor,
  ActivityCategory,
  ActivityLogEntry,
  ActivityLogSummary,
  ActivityStatus,
};

const LOCAL_STORAGE_KEY = "pmia_user_activity_log_v1";
const EVENT_NAME = "pmia:activity-log-updated";
const CHANNEL_NAME = "pmia_activity_log_channel";

function readLocalEntries(): ActivityLogEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalEntries(entries: ActivityLogEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LOCAL_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_ACTIVITY_EVENTS)),
    );
  } catch {
    // Ignora quota exceeded no localStorage
  }
}

function mergeEntries(
  primary: ActivityLogEntry[],
  secondary: ActivityLogEntry[],
): ActivityLogEntry[] {
  const map = new Map<string, ActivityLogEntry>();
  for (const item of [...primary, ...secondary]) {
    if (!item || typeof item.id !== "string" || !item.id) continue;
    if (!map.has(item.id)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, MAX_ACTIVITY_EVENTS);
}

function notifySubscribers(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(EVENT_NAME));
  } catch {
    // Ignore
  }
  try {
    if ("BroadcastChannel" in window) {
      const bc = new BroadcastChannel(CHANNEL_NAME);
      bc.postMessage({ type: "updated", ts: Date.now() });
      bc.close();
    }
  } catch {
    // Ignore
  }
}

export function notifyActivityRecorded(): void {
  notifySubscribers();
}

export interface LogUserActivityInput {
  id?: string;
  timestamp?: string;
  category: ActivityCategory;
  action: string;
  title: string;
  detail?: string;
  status?: ActivityStatus;
  actor?: ActivityActor;
  platform?: string;
}

/**
 * Registra uma ação do usuário imediatamente no armazenamento local e sincroniza
 * em segundo plano com `/api/activity-log` sem bloquear a operação principal.
 */
export function logUserActivity(input: LogUserActivityInput): ActivityLogEntry {
  const entry = createActivityEntry(input);
  const current = readLocalEntries();
  const updated = mergeEntries([entry], current);
  writeLocalEntries(updated);
  notifySubscribers();

  if (typeof window !== "undefined") {
    void apiFetch("/api/activity-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "record", entry }),
    }).catch(() => {
      // Best-effort: o evento já está salvo localmente
    });
  }

  return entry;
}

export interface ActivityLogSnapshot {
  entries: ActivityLogEntry[];
  summary: ActivityLogSummary;
  kvConfigured: boolean;
}

/**
 * Busca o registro consolidado de atividades (mesclando o histórico do servidor KV
 * com eventos locais recentes) e devolve o resumo estatístico atualizado.
 */
export async function fetchActivityLog(): Promise<ActivityLogSnapshot> {
  const local = readLocalEntries();
  try {
    const res = await apiFetch("/api/activity-log");
    if (res.ok) {
      const data = (await res.json()) as {
        kvConfigured?: boolean;
        entries?: ActivityLogEntry[];
      };
      const serverEntries = Array.isArray(data.entries) ? data.entries : [];
      const merged = mergeEntries(serverEntries, local);
      writeLocalEntries(merged);

      // Se havia itens apenas no cliente e o KV está ativo, sincroniza em lote
      const serverIds = new Set(serverEntries.map((e) => e.id));
      const unsynced = local.filter((e) => !serverIds.has(e.id));
      if (data.kvConfigured && unsynced.length > 0) {
        void apiFetch("/api/activity-log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ op: "sync_batch", entries: unsynced.slice(0, 25) }),
        }).catch(() => {});
      }

      return {
        entries: merged,
        summary: summarizeActivityLog(merged),
        kvConfigured: Boolean(data.kvConfigured),
      };
    }
  } catch {
    // Fallback offline/local
  }

  return {
    entries: local,
    summary: summarizeActivityLog(local),
    kvConfigured: false,
  };
}

/**
 * Limpa o histórico de atividades local e no servidor.
 */
export async function clearActivityLog(): Promise<ActivityLogSnapshot> {
  writeLocalEntries([]);
  try {
    await apiFetch("/api/activity-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "clear" }),
    });
  } catch {
    // Ignore
  }
  notifySubscribers();
  const empty: ActivityLogEntry[] = [];
  return {
    entries: empty,
    summary: summarizeActivityLog(empty),
    kvConfigured: true,
  };
}

/**
 * Inscreve um callback para receber atualizações em tempo real sempre que uma
 * ação for registrada na aba atual ou em outras abas abertas.
 */
export function subscribeToActivityLog(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const handler = () => callback();
  window.addEventListener(EVENT_NAME, handler);

  let bc: BroadcastChannel | null = null;
  try {
    if ("BroadcastChannel" in window) {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.onmessage = () => callback();
    }
  } catch {
    bc = null;
  }

  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    if (bc) {
      try {
        bc.close();
      } catch {
        // Ignore
      }
    }
  };
}

/**
 * Gera conteúdo CSV formatado (UTF-8 com BOM para Excel) a partir de uma lista de atividades.
 */
export function buildActivityLogCsv(entries: ActivityLogEntry[]): string {
  const header = [
    "ID",
    "Data_Hora_ISO",
    "Categoria",
    "Acao",
    "Titulo",
    "Detalhes",
    "Status",
    "Origem",
    "Plataforma",
  ];

  const escapeCsv = (val: string | undefined) => {
    const str = String(val ?? "").replace(/\r?\n/g, " ");
    if (str.includes(",") || str.includes('"') || str.includes(";")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = entries.map((e) =>
    [
      e.id,
      e.timestamp,
      e.category,
      e.action,
      e.title,
      e.detail,
      e.status,
      e.actor,
      e.platform || "",
    ]
      .map(escapeCsv)
      .join(","),
  );

  return "\uFEFF" + [header.join(","), ...rows].join("\n");
}
