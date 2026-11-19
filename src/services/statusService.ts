// Client for the Painel de Status page (/api/status).
import { apiFetch } from "@/lib/apiClient";

export type CheckStatus = "ok" | "warn" | "down";
export type StatusLevel = "error" | "warning" | "info";

export interface ServiceCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  actionTo?: string;
  actionLabel?: string;
}

export interface StatusEvent {
  id: string;
  level: StatusLevel;
  source: string;
  message: string;
  at: string;
}

export interface UptimeDay {
  date: string;
  ok: number;
  total: number;
}

export interface SystemStatus {
  overall: CheckStatus;
  checks: ServiceCheck[];
  problems24h: number;
  uptime: { percent: number | null; days: UptimeDay[] };
  events: StatusEvent[];
  checkedAt: string;
}

export async function fetchSystemStatus(): Promise<SystemStatus> {
  const res = await apiFetch("/api/status");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status} ao consultar o status`);
  return data as SystemStatus;
}
