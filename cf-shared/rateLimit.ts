// Simple KV-backed rate limiter — protects /api/login from brute-forcing
// APP_PASSWORD (a single password gates every connected client's publish
// access, so this is worth throttling even without a full user system).
// Best-effort: if KV isn't configured, every check passes (fail open, same
// bootstrap philosophy as the rest of the auth — never lock the owner out
// harder than "no rate limiting configured").

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

const MAX_ATTEMPTS = 6;
const WINDOW_SECONDS = 10 * 60; // 10 minutes

export function clientIp(request: Request): string {
  const cfIp = request.headers.get("CF-Connecting-IP")?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get("X-Forwarded-For");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return "unknown";
}

export async function isRateLimited(kv: KVNamespace | undefined, key: string): Promise<boolean> {
  if (!kv) return false;
  const raw = await kv.get(key).catch(() => null);
  if (!raw) return false;
  try {
    const data = JSON.parse(raw) as { count?: number };
    return (data.count || 0) >= MAX_ATTEMPTS;
  } catch {
    return false;
  }
}

export async function recordFailedAttempt(kv: KVNamespace | undefined, key: string): Promise<void> {
  if (!kv) return;
  try {
    const raw = await kv.get(key);
    const count = raw ? (JSON.parse(raw).count || 0) + 1 : 1;
    await kv.put(key, JSON.stringify({ count }), { expirationTtl: WINDOW_SECONDS });
  } catch {
    /* best-effort — never block login on a KV hiccup */
  }
}

export async function clearAttempts(kv: KVNamespace | undefined, key: string): Promise<void> {
  if (!kv) return;
  await kv.delete(key).catch(() => {});
}

export { MAX_ATTEMPTS, WINDOW_SECONDS };
