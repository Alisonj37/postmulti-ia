import { describe, expect, it } from "vitest";
import { criarApiKey, registroDaApiKey, revogarApiKey } from "../../cf-shared/pmiaApiKey";

class MemKV {
  private data = new Map<string, string>();
  async get(key: string) { return this.data.get(key) ?? null; }
  async put(key: string, value: string) { this.data.set(key, value); }
  async delete(key: string) { this.data.delete(key); }
}

describe("PMIA API key", () => {
  it("gera chave forte e guarda apenas hash no KV", async () => {
    const global = new MemKV();
    const tenant = new MemKV();
    const criada = await criarApiKey(global, tenant, "conta-a");

    expect(criada).not.toBeNull();
    expect(criada!.token.startsWith("pmia_key_")).toBe(true);
    expect(criada!.token.length).toBeGreaterThan(40);
    expect(await global.get(`pmia_api_key:${criada!.token}`)).toBeNull();
    expect(await registroDaApiKey(global, criada!.token)).toMatchObject({ contaId: "conta-a" });
  });

  it("não confunde tenants", async () => {
    const global = new MemKV();
    const a = new MemKV();
    const b = new MemKV();
    const ka = await criarApiKey(global, a, "conta-a");
    const kb = await criarApiKey(global, b, "conta-b");

    expect((await registroDaApiKey(global, ka!.token))?.contaId).toBe("conta-a");
    expect((await registroDaApiKey(global, kb!.token))?.contaId).toBe("conta-b");
  });

  it("revoga imediatamente a chave", async () => {
    const global = new MemKV();
    const tenant = new MemKV();
    const criada = await criarApiKey(global, tenant, "conta-a");

    expect(await revogarApiKey(global, tenant)).toBe(true);
    expect(await registroDaApiKey(global, criada!.token)).toBeNull();
  });
});
