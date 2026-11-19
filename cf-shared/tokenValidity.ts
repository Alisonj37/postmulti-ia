// Avaliação pura da validade dos tokens diretos (Meta 60 dias e LinkedIn 60 dias).
//
// Usado tanto no servidor (/api/status, /api/meta-oauth) quanto na interface
// (Contas, Meta Business, LinkedIn Direto, Painel de Status) para garantir uma
// única regra de vencimento sem divergência entre telas.

export type TokenPlatform = "meta" | "linkedin";

export type TokenHealthStatus = "healthy" | "expiring" | "expired" | "permanent" | "unknown";

export const DEFAULT_META_TOKEN_DAYS = 60;
export const DEFAULT_LINKEDIN_TOKEN_DAYS = 60;
export const TOKEN_EXPIRING_SOON_DAYS = 10;

const DAY_MS = 86_400_000;

export interface TokenValidityInput {
  platform: TokenPlatform;
  obtainedAt?: string;
  expiresAt?: string;
  neverExpires?: boolean;
  nowMs?: number;
}

export interface TokenValiditySummary {
  status: TokenHealthStatus;
  daysRemaining: number | null;
  daysElapsed: number | null;
  totalDays: number;
  expiresAt: string | null;
  neverExpires: boolean;
  needsRenewal: boolean;
}

function parseTimestampMs(raw?: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return null;
    // Heuristic: <= 10^10 is Unix seconds; above is ms
    return num < 10_000_000_000 ? num * 1000 : num;
  }
  const ms = new Date(trimmed).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function evaluateTokenValidity(input: TokenValidityInput): TokenValiditySummary {
  const totalDays = input.platform === "meta" ? DEFAULT_META_TOKEN_DAYS : DEFAULT_LINKEDIN_TOKEN_DAYS;
  const nowMs = input.nowMs ?? Date.now();

  if (input.neverExpires) {
    return {
      status: "permanent",
      daysRemaining: null,
      daysElapsed: null,
      totalDays,
      expiresAt: null,
      neverExpires: true,
      needsRenewal: false,
    };
  }

  const obtainedMs = parseTimestampMs(input.obtainedAt);
  let expiresMs = parseTimestampMs(input.expiresAt);
  if (expiresMs === null && obtainedMs !== null) {
    expiresMs = obtainedMs + totalDays * DAY_MS;
  }

  if (expiresMs === null) {
    return {
      status: "unknown",
      daysRemaining: null,
      daysElapsed: obtainedMs !== null ? Math.max(0, Math.floor((nowMs - obtainedMs) / DAY_MS)) : null,
      totalDays,
      expiresAt: null,
      neverExpires: false,
      needsRenewal: false,
    };
  }

  const daysElapsed = obtainedMs !== null ? Math.max(0, Math.floor((nowMs - obtainedMs) / DAY_MS)) : null;
  const expiresAtIso = new Date(expiresMs).toISOString();

  if (expiresMs <= nowMs) {
    return {
      status: "expired",
      daysRemaining: 0,
      daysElapsed,
      totalDays,
      expiresAt: expiresAtIso,
      neverExpires: false,
      needsRenewal: true,
    };
  }

  const daysRemaining = Math.max(1, Math.ceil((expiresMs - nowMs) / DAY_MS));
  const status: TokenHealthStatus = daysRemaining <= TOKEN_EXPIRING_SOON_DAYS ? "expiring" : "healthy";

  return {
    status,
    daysRemaining,
    daysElapsed,
    totalDays,
    expiresAt: expiresAtIso,
    neverExpires: false,
    needsRenewal: status === "expiring",
  };
}

export interface MonitoredAccountItem {
  id: string;
  platform: TokenPlatform;
  label: string;
  obtainedAt?: string;
  expiresAt?: string;
  neverExpires?: boolean;
  validity: TokenValiditySummary;
}

export interface TokenMonitorSummary {
  total: number;
  healthy: number;
  expiring: number;
  expired: number;
  unknown: number;
  items: MonitoredAccountItem[];
}

export function summarizeAccountTokens(
  metaAccounts: { id: string; label: string; obtainedAt?: string; expiresAt?: string; neverExpires?: boolean }[],
  linkedinAccounts: { id: string; label: string; obtainedAt?: string; expiresAt?: string }[],
  nowMs = Date.now(),
): TokenMonitorSummary {
  const items: MonitoredAccountItem[] = [
    ...metaAccounts.map((acc) => ({
      id: acc.id,
      platform: "meta" as const,
      label: acc.label,
      obtainedAt: acc.obtainedAt,
      expiresAt: acc.expiresAt,
      neverExpires: acc.neverExpires,
      validity: evaluateTokenValidity({
        platform: "meta",
        obtainedAt: acc.obtainedAt,
        expiresAt: acc.expiresAt,
        neverExpires: acc.neverExpires,
        nowMs,
      }),
    })),
    ...linkedinAccounts.map((acc) => ({
      id: acc.id,
      platform: "linkedin" as const,
      label: acc.label,
      obtainedAt: acc.obtainedAt,
      expiresAt: acc.expiresAt,
      validity: evaluateTokenValidity({
        platform: "linkedin",
        obtainedAt: acc.obtainedAt,
        expiresAt: acc.expiresAt,
        nowMs,
      }),
    })),
  ];

  let healthy = 0;
  let expiring = 0;
  let expired = 0;
  let unknown = 0;

  for (const item of items) {
    if (item.validity.status === "healthy" || item.validity.status === "permanent") healthy += 1;
    else if (item.validity.status === "expiring") expiring += 1;
    else if (item.validity.status === "expired") expired += 1;
    else unknown += 1;
  }

  return {
    total: items.length,
    healthy,
    expiring,
    expired,
    unknown,
    items,
  };
}
