// System status: problem log + uptime history, behind the app's Painel de
// Status page.
//
// Two separate concerns, stored under two KV keys:
//
//  • Event log — every failure the app already knew about but only ever
//    console.warn'd into a log nobody reads (a webhook that answered 500, a
//    DM that couldn't be sent, a publish the platform rejected). Capped, so
//    it can't grow without bound.
//
//  • Uptime — sampled by the scheduled tick that already runs every few
//    minutes. Samples are aggregated into ONE record per day rather than
//    kept individually: 30 days at a 5-minute cadence would be ~8.6k entries
//    in a single KV blob, versus 30.

import { readList, writeList, type KVNamespace } from "./kvStore";

export const STATUS_EVENTS_KEY = "status_events";
export const UPTIME_KEY = "status_uptime";

/** Keeps the blob small enough to read and write cheaply on every event. */
const MAX_EVENTS = 200;
const MAX_UPTIME_DAYS = 30;

export type StatusLevel = "error" | "warning" | "info";

export interface StatusEvent {
  id: string;
  level: StatusLevel;
  /** Which part of the app produced it, e.g. "Automações", "Instagram", "Publicação". */
  source: string;
  message: string;
  at: string;
}

export interface UptimeDay {
  /** YYYY-MM-DD */
  date: string;
  ok: number;
  total: number;
}

/** Best-effort: recording an event must never break the operation that failed. */
export async function logStatusEvent(
  kv: KVNamespace | undefined,
  level: StatusLevel,
  source: string,
  message: string
): Promise<void> {
  if (!kv) return;
  try {
    const list = await readList<StatusEvent>(kv, STATUS_EVENTS_KEY);
    list.unshift({
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      level,
      source,
      // Long upstream error bodies would bloat the blob; the first line is
      // what identifies the problem.
      message: message.slice(0, 300),
      at: new Date().toISOString(),
    });
    await writeList(kv, STATUS_EVENTS_KEY, list.slice(0, MAX_EVENTS));
  } catch {
    /* the status log is a nice-to-have, never block the caller */
  }
}

export async function readStatusEvents(kv: KVNamespace | undefined): Promise<StatusEvent[]> {
  return readList<StatusEvent>(kv, STATUS_EVENTS_KEY);
}

export function countRecentProblems(events: StatusEvent[], withinHours = 24): number {
  const cutoff = Date.now() - withinHours * 3600_000;
  return events.filter((e) => e.level !== "info" && new Date(e.at).getTime() >= cutoff).length;
}

/** Adds one sample to today's bucket, trimming history beyond MAX_UPTIME_DAYS. */
export async function recordUptimeSample(kv: KVNamespace | undefined, ok: boolean): Promise<void> {
  if (!kv) return;
  try {
    const today = new Date().toISOString().slice(0, 10);
    const days = await readList<UptimeDay>(kv, UPTIME_KEY);
    const existing = days.find((d) => d.date === today);
    if (existing) {
      existing.total += 1;
      if (ok) existing.ok += 1;
    } else {
      days.unshift({ date: today, ok: ok ? 1 : 0, total: 1 });
    }
    days.sort((a, b) => (a.date < b.date ? 1 : -1));
    await writeList(kv, UPTIME_KEY, days.slice(0, MAX_UPTIME_DAYS));
  } catch {
    /* never block the tick */
  }
}

export async function readUptime(kv: KVNamespace | undefined): Promise<UptimeDay[]> {
  return readList<UptimeDay>(kv, UPTIME_KEY);
}

/** Overall uptime across the retained window, as a percentage. Null when nothing has been sampled yet. */
export function uptimePercent(days: UptimeDay[]): number | null {
  const total = days.reduce((sum, d) => sum + d.total, 0);
  if (total === 0) return null;
  const ok = days.reduce((sum, d) => sum + d.ok, 0);
  return Math.round((ok / total) * 1000) / 10;
}
