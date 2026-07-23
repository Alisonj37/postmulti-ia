import { describe, it, expect } from "vitest";
import { isRateLimited, recordFailedAttempt, clearAttempts, clientIp, MAX_ATTEMPTS } from "../../cf-shared/rateLimit";

interface FakeKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

function fakeKV(): FakeKV {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.has(key) ? store.get(key)! : null;
    },
    async put(key, value) {
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

describe("clientIp", () => {
  it("reads CF-Connecting-IP when present", () => {
    const req = new Request("https://x.com", { headers: { "CF-Connecting-IP": "1.2.3.4" } });
    expect(clientIp(req)).toBe("1.2.3.4");
  });
  it("falls back to X-Forwarded-For, then 'unknown'", () => {
    const req = new Request("https://x.com", { headers: { "X-Forwarded-For": "5.6.7.8" } });
    expect(clientIp(req)).toBe("5.6.7.8");
    expect(clientIp(new Request("https://x.com"))).toBe("unknown");
  });
});

describe("login rate limiting", () => {
  it("never blocks when KV isn't configured (fail open, same bootstrap philosophy as auth)", async () => {
    expect(await isRateLimited(undefined, "login_attempts:1.2.3.4")).toBe(false);
    await recordFailedAttempt(undefined, "login_attempts:1.2.3.4"); // must not throw
  });

  it("allows attempts under the threshold", async () => {
    const kv = fakeKV();
    const key = "login_attempts:1.2.3.4";
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) {
      await recordFailedAttempt(kv, key);
      expect(await isRateLimited(kv, key)).toBe(false);
    }
  });

  it("blocks once the failure count reaches the threshold", async () => {
    const kv = fakeKV();
    const key = "login_attempts:9.9.9.9";
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await recordFailedAttempt(kv, key);
    }
    expect(await isRateLimited(kv, key)).toBe(true);
  });

  it("clearAttempts resets the counter after a successful login", async () => {
    const kv = fakeKV();
    const key = "login_attempts:8.8.8.8";
    for (let i = 0; i < MAX_ATTEMPTS; i++) await recordFailedAttempt(kv, key);
    expect(await isRateLimited(kv, key)).toBe(true);
    await clearAttempts(kv, key);
    expect(await isRateLimited(kv, key)).toBe(false);
  });

  it("tracks separate IPs independently", async () => {
    const kv = fakeKV();
    for (let i = 0; i < MAX_ATTEMPTS; i++) await recordFailedAttempt(kv, "login_attempts:1.1.1.1");
    expect(await isRateLimited(kv, "login_attempts:1.1.1.1")).toBe(true);
    expect(await isRateLimited(kv, "login_attempts:2.2.2.2")).toBe(false);
  });
});
