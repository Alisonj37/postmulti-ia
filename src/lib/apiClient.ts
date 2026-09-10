// Client for the app's own Cloudflare backend (/api/*), with owner session auth.
// The session token is stored in localStorage and attached to every request.

const TOKEN_KEY = "pmia_session";

export function getSessionToken(): string | null {
  try { return globalThis.localStorage?.getItem(TOKEN_KEY) || null; } catch { return null; }
}
export function setSessionToken(token: string): void {
  try { globalThis.localStorage?.setItem(TOKEN_KEY, token); } catch { /* privacidade/SSR */ }
}
export function clearSessionToken(): void {
  try { globalThis.localStorage?.removeItem(TOKEN_KEY); } catch { /* privacidade/SSR */ }
}

/** Cheap client-side expiry check (server still enforces the signature). */
export function hasValidLocalSession(): boolean {
  const token = getSessionToken();
  if (!token) return false;
  try {
    const part = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(part + "=".repeat((4 - (part.length % 4)) % 4)));
    return !payload.exp || Date.now() / 1000 < payload.exp;
  } catch {
    return false;
  }
}

/** fetch() wrapper that attaches the session token to same-origin /api calls. */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  const token = getSessionToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}

export interface AuthStatus {
  required: boolean;
  authed: boolean;
  /** A instalação usa contas de cliente (e não a senha única do dono). */
  contas?: boolean;
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  try {
    const res = await apiFetch("/api/auth-status");
    if (!res.ok) return { required: false, authed: true };
    return (await res.json()) as AuthStatus;
  } catch {
    // Backend unreachable (e.g. not on Cloudflare) → don't lock the user out.
    return { required: false, authed: true };
  }
}

export async function login(password: string): Promise<void> {
  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  setSessionToken(data.token);
}
