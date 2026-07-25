import { describe, it, expect, vi, afterEach } from "vitest";
import type { KVNamespace } from "../../cf-shared/kvStore";
import {
  logStatusEvent,
  readStatusEvents,
  countRecentProblems,
  recordUptimeSample,
  readUptime,
  uptimePercent,
  STATUS_EVENTS_KEY,
  UPTIME_KEY,
  type StatusEvent,
} from "../../cf-shared/statusStore";

function fakeKV(initial: Record<string, string> = {}): KVNamespace {
  const store = new Map(Object.entries(initial));
  return {
    async get(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
  };
}

/** A KV whose writes always fail — status logging must never propagate that. */
function brokenKV(): KVNamespace {
  return {
    async get() {
      throw new Error("kv down");
    },
    async put() {
      throw new Error("kv down");
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("logStatusEvent", () => {
  it("prepends events so the newest is first", async () => {
    const kv = fakeKV();
    await logStatusEvent(kv, "warning", "Automações", "primeiro");
    await logStatusEvent(kv, "error", "Instagram", "segundo");

    const events = await readStatusEvents(kv);
    expect(events.map((e) => e.message)).toEqual(["segundo", "primeiro"]);
    expect(events[0]).toMatchObject({ level: "error", source: "Instagram" });
    expect(events[0].id).toMatch(/^evt-/);
  });

  it("caps the log at 200 entries so the blob can't grow without bound", async () => {
    const seeded: StatusEvent[] = Array.from({ length: 200 }, (_, i) => ({
      id: `evt-${i}`,
      level: "info",
      source: "s",
      message: `m${i}`,
      at: new Date().toISOString(),
    }));
    const kv = fakeKV({ [STATUS_EVENTS_KEY]: JSON.stringify(seeded) });

    await logStatusEvent(kv, "error", "Nova", "mais recente");

    const events = await readStatusEvents(kv);
    expect(events).toHaveLength(200);
    expect(events[0].message).toBe("mais recente");
    // The oldest entry fell off the end.
    expect(events.some((e) => e.message === "m199")).toBe(false);
  });

  it("truncates very long upstream error bodies", async () => {
    const kv = fakeKV();
    await logStatusEvent(kv, "error", "Publicação", "x".repeat(500));

    expect((await readStatusEvents(kv))[0].message).toHaveLength(300);
  });

  it("never throws when the KV itself is broken", async () => {
    await expect(logStatusEvent(brokenKV(), "error", "s", "m")).resolves.toBeUndefined();
  });

  it("does nothing when there is no KV bound", async () => {
    await expect(logStatusEvent(undefined, "error", "s", "m")).resolves.toBeUndefined();
    expect(await readStatusEvents(undefined)).toEqual([]);
  });
});

describe("countRecentProblems", () => {
  const evt = (level: StatusEvent["level"], hoursAgo: number): StatusEvent => ({
    id: `e${hoursAgo}${level}`,
    level,
    source: "s",
    message: "m",
    at: new Date(Date.now() - hoursAgo * 3600_000).toISOString(),
  });

  it("counts only errors and warnings from the last 24h", () => {
    const events = [
      evt("error", 1),
      evt("warning", 5),
      evt("info", 2), // info isn't a "problem"
      evt("error", 30), // outside the window
    ];

    expect(countRecentProblems(events)).toBe(2);
  });

  it("is zero for an empty log", () => {
    expect(countRecentProblems([])).toBe(0);
  });
});

describe("recordUptimeSample", () => {
  it("aggregates repeated samples into a single record per day", async () => {
    const kv = fakeKV();
    await recordUptimeSample(kv, true);
    await recordUptimeSample(kv, true);
    await recordUptimeSample(kv, false);

    const days = await readUptime(kv);
    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({ ok: 2, total: 3 });
  });

  it("starts a new record when the day changes, newest first", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-24T10:00:00Z"));
    const kv = fakeKV();
    await recordUptimeSample(kv, true);

    vi.setSystemTime(new Date("2026-07-25T10:00:00Z"));
    await recordUptimeSample(kv, false);

    const days = await readUptime(kv);
    expect(days.map((d) => d.date)).toEqual(["2026-07-25", "2026-07-24"]);
  });

  it("keeps at most 30 days of history, dropping the oldest", async () => {
    vi.useFakeTimers();
    const kv = fakeKV();
    // Walk 35 consecutive real days forward from a fixed start, so month
    // boundaries are handled by Date rather than by string arithmetic.
    const start = new Date("2026-06-01T10:00:00Z");
    const dayAt = (offset: number) => new Date(start.getTime() + offset * 86_400_000);
    for (let i = 0; i < 35; i++) {
      vi.setSystemTime(dayAt(i));
      await recordUptimeSample(kv, true);
    }

    const days = await readUptime(kv);
    expect(days).toHaveLength(30);
    expect(days[0].date).toBe(dayAt(34).toISOString().slice(0, 10)); // newest kept
    expect(days[29].date).toBe(dayAt(5).toISOString().slice(0, 10)); // 5 oldest dropped
  });

  it("never throws when the KV is broken", async () => {
    await expect(recordUptimeSample(brokenKV(), true)).resolves.toBeUndefined();
  });
});

describe("uptimePercent", () => {
  it("computes the percentage across every retained day", () => {
    expect(
      uptimePercent([
        { date: "2026-07-25", ok: 9, total: 10 },
        { date: "2026-07-24", ok: 10, total: 10 },
      ])
    ).toBe(95);
  });

  it("rounds to one decimal", () => {
    expect(uptimePercent([{ date: "d", ok: 2, total: 3 }])).toBe(66.7);
  });

  it("returns null before anything has been sampled, so the UI can say so", () => {
    expect(uptimePercent([])).toBeNull();
  });
});

describe("KV keys", () => {
  it("uses distinct keys for events and uptime", () => {
    expect(STATUS_EVENTS_KEY).not.toBe(UPTIME_KEY);
  });
});
