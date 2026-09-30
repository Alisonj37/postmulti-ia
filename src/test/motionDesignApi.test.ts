import { describe, it, expect, vi } from "vitest";
import { signSession } from "../../cf-shared/session";
import { salvarConta, type Conta } from "../../cf-shared/contas";
import { DEFAULT_MOTION_DESIGN } from "../../cf-shared/motionDesign";
import { onRequest } from "../../functions/api/hyperframes-motion";
import { generateServerText } from "../../cf-shared/serverAi";
vi.mock("../../cf-shared/serverAi", () => ({ generateServerText: vi.fn() }));

function memoryKV() {
  const map = new Map<string, string>();
  return { get: async (key: string) => map.get(key) ?? null, put: async (key: string, value: string) => { map.set(key, value); }, delete: async (key: string) => { map.delete(key); }, list: async ({ prefix }: { prefix: string }) => ({ keys: [...map.keys()].filter((key) => key.startsWith(prefix)).map((name) => ({ name })) }) };
}
async function setup() {
  const kv = memoryKV();
  const env = { APP_PASSWORD: "test-motion-secret", HYPERFRAMES_ENABLED: "true", PMIA_CONTAS: "true", PMIA_KV: kv };
  for (const id of ["a", "b"]) {
    const account: Conta = { id, email: `${id}@example.com`, nome: id, senhaHash: "test", senhaSal: "test", criadaEm: 1, estado: "ativa", expiraEm: Math.floor(Date.now() / 1000) + 3600 };
    await salvarConta(kv, account);
  }
  const tokens = { a: await signSession(env.APP_PASSWORD, 3600, "a"), b: await signSession(env.APP_PASSWORD, 3600, "b") };
  const request = async (account: "a" | "b", body?: unknown) => onRequest({ env, request: new Request("https://app.example/api/hyperframes-motion", { method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer ${tokens[account]}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }) });
  return { env, kv, request };
}
describe("perfis de movimento", () => {
  it("salva, reabre e exclui estilos sem expor outra conta", async () => {
    const { request } = await setup();
    const result = await request("a", { action: "save", design: { ...DEFAULT_MOTION_DESIGN, name: "Minha marca" } });
    expect(result.status).toBe(200);
    const { profile } = await result.json();
    expect((await (await request("a")).json()).profiles[0].design.name).toBe("Minha marca");
    expect((await (await request("b")).json()).profiles).toEqual([]);
    await request("b", { action: "delete", id: profile.id });
    expect((await (await request("a")).json()).profiles).toHaveLength(1);
    await request("a", { action: "delete", id: profile.id });
    expect((await (await request("a")).json()).profiles).toEqual([]);
  });
  it("preserva dois estilos salvos ao mesmo tempo em abas diferentes", async () => {
    const { request } = await setup();
    await Promise.all([request("a", { action: "save", design: { ...DEFAULT_MOTION_DESIGN, name: "Um" } }), request("a", { action: "save", design: { ...DEFAULT_MOTION_DESIGN, name: "Dois" } })]);
    expect((await (await request("a")).json()).profiles).toHaveLength(2);
  });
  it("exige sessão válida e respeita o módulo desligado", async () => {
    const { env } = await setup();
    const request = new Request("https://app.example/api/hyperframes-motion");
    expect((await onRequest({ env, request })).status).toBe(401);
    expect((await onRequest({ env: { ...env, HYPERFRAMES_ENABLED: "false" }, request })).status).toBe(503);
  });
  it("gera um estilo validado usando somente a chave da conta escolhida", async () => {
    const { kv, request } = await setup();
    await kv.put("c:a:api_keys", JSON.stringify({ openai: "test-account-key" }));
    vi.mocked(generateServerText).mockResolvedValue(JSON.stringify({ ...DEFAULT_MOTION_DESIGN, primary: "#00ff00", camera: "invalid-code" }));
    const result = await request("a", { action: "design", prompt: "Tecnológico verde", provider: "openai" });
    expect(result.status).toBe(200);
    expect((await result.json()).design.camera).toBe(DEFAULT_MOTION_DESIGN.camera);
    expect(vi.mocked(generateServerText).mock.calls.at(-1)?.[0]).toMatchObject({ openai: "test-account-key" });
    expect((await request("b", { action: "design", prompt: "Verde", provider: "openai" })).status).toBe(400);
  });
});
