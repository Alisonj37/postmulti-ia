import { describe, it, expect } from "vitest";
import { signSession, timingSafeEqual, requireSession, loginRequired } from "../../cf-shared/session";

function fakeRequest(token?: string): Request {
  const headers = new Headers();
  if (token) headers.set("authorization", `Bearer ${token}`);
  return new Request("https://example.com/api/whatever", { headers });
}

describe("timingSafeEqual", () => {
  it("returns true for identical strings", () => {
    expect(timingSafeEqual("hunter2", "hunter2")).toBe(true);
  });
  it("returns false for different strings of the same length", () => {
    expect(timingSafeEqual("hunter2", "hunter3")).toBe(false);
  });
  it("returns false for different lengths", () => {
    expect(timingSafeEqual("short", "muchlonger")).toBe(false);
  });
});

describe("requireSession", () => {
  it("fails CLOSED when APP_PASSWORD is unset", async () => {
    // Este teste exigia o contrário: sem senha, tudo passava. A intenção era
    // não trancar o dono para fora antes de ele configurar — mas o preço era
    // /api/keys devolvendo as chaves de API para qualquer requisição da
    // internet. Um app que se recusa a abrir até ser configurado é um problema
    // de dois minutos; uma chave vazada não tem desfazer.
    expect(await requireSession(fakeRequest(), {})).toBe(false);
  });

  it("rejects requests with no bearer token once a password is set", async () => {
    const allowed = await requireSession(fakeRequest(), { APP_PASSWORD: "secret123" });
    expect(allowed).toBe(false);
  });

  it("accepts a freshly signed, valid session token", async () => {
    const token = await signSession("secret123", 3600);
    const allowed = await requireSession(fakeRequest(token), { APP_PASSWORD: "secret123" });
    expect(allowed).toBe(true);
  });

  it("rejects a token signed with the wrong secret", async () => {
    const token = await signSession("wrong-secret", 3600);
    const allowed = await requireSession(fakeRequest(token), { APP_PASSWORD: "secret123" });
    expect(allowed).toBe(false);
  });

  it("rejects an expired token", async () => {
    const token = await signSession("secret123", -10); // already expired
    const allowed = await requireSession(fakeRequest(token), { APP_PASSWORD: "secret123" });
    expect(allowed).toBe(false);
  });

  it("rejects a tampered token (payload changed, signature stale)", async () => {
    const token = await signSession("secret123", 3600);
    const [payload] = token.split(".");
    const tampered = `${payload}x.${token.split(".")[1]}`;
    const allowed = await requireSession(fakeRequest(tampered), { APP_PASSWORD: "secret123" });
    expect(allowed).toBe(false);
  });
});

describe("loginRequired", () => {
  it("is false when no password is configured", () => {
    expect(loginRequired({})).toBe(false);
  });
  it("is true once a password is configured", () => {
    expect(loginRequired({ APP_PASSWORD: "x" })).toBe(true);
  });
});
