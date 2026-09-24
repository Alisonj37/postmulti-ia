import { describe, it, expect } from "vitest";
import { linkDoWhatsapp, normalizarNumero, validarContato } from "../../cf-shared/whatsappContato";
import { onRequest } from "../../functions/api/whatsapp-contato";
import { signSession } from "../../cf-shared/session";
import { ROTAS_SEMPRE_ABERTAS } from "../../cf-shared/bloqueio";

function kv() {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); } };
}
const env = () => ({ PMIA_KV: kv(), APP_PASSWORD: "senha-de-teste" });
const req = (method: string, body?: unknown, token?: string) => new Request("https://app.example/api/whatsapp-contato", {
  method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

describe("número e link do WhatsApp", () => {
  it("aceita número com máscara e completa o DDI do Brasil", () => {
    expect(normalizarNumero("+55 (11) 99999-8888")).toBe("5511999998888");
    expect(normalizarNumero("(11) 99999-8888")).toBe("5511999998888");
    expect(() => normalizarNumero("12345")).toThrow("inválido");
  });
  it("ligado exige número; desligado pode ficar vazio", () => {
    expect(() => validarContato({ ativo: true, numero: "" })).toThrow();
    expect(validarContato({ ativo: false })).toMatchObject({ ativo: false, numero: "" });
  });
  it("monta o link wa.me com a mensagem e a página de origem", () => {
    expect(linkDoWhatsapp({ numero: "5511999998888", mensagem: "Olá!" }, "planos"))
      .toBe("https://wa.me/5511999998888?text=Ol%C3%A1!%20(planos)");
  });
});

describe("/api/whatsapp-contato", () => {
  it("só o dono grava; o público vê o botão só quando ligado", async () => {
    const e = env();
    expect((await onRequest({ request: req("POST", { ativo: true, numero: "11999998888" }), env: e })).status).toBe(401);
    expect(await (await onRequest({ request: req("GET"), env: e })).json()).toEqual({ contato: { ativo: false } });
    const token = await signSession(e.APP_PASSWORD, 3600);
    const salvo = await onRequest({ request: req("POST", { ativo: true, numero: "11999998888", mensagem: "Oi" }, token), env: e });
    expect(salvo.status).toBe(200);
    expect(await (await onRequest({ request: req("GET"), env: e })).json())
      .toEqual({ contato: { ativo: true, numero: "5511999998888", mensagem: "Oi" } });
    expect((await onRequest({ request: req("POST", { ativo: true, numero: "1" }, token), env: e })).status).toBe(400);
  });
  it("continua aberta para quem está com a conta bloqueada (checkout)", () => {
    expect(ROTAS_SEMPRE_ABERTAS).toContain("/api/whatsapp-contato");
  });
});
