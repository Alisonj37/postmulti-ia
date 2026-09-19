import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  DATA_DELAY_DAYS,
  SEARCH_CONSOLE_SCOPE,
  buildSearchConsoleAuthUrl,
  defaultDateRange,
} from "../../cf-shared/searchConsole";
import {
  SEARCH_CONSOLE_MCP_TOOLS,
  executeSearchConsoleMcpTool,
  isSearchConsoleMcpTool,
} from "../../cf-shared/searchConsoleMcp";
import { recursoDaFerramenta } from "../../cf-shared/recursosDoPlano";

const EXPECTED = ["list_search_console_sites", "get_search_console_performance"];

describe("URL de consentimento", () => {
  const url = () =>
    new URL(buildSearchConsoleAuthUrl({ clientId: "cid", redirectUri: "https://app.exemplo/cb", state: "xyz" }));

  it("pede refresh token explicitamente", () => {
    // Sem os dois o Google só devolve refresh token na primeira autorização de
    // cada conta, e reconectar deixaria a integração sem como se renovar.
    expect(url().searchParams.get("access_type")).toBe("offline");
    expect(url().searchParams.get("prompt")).toBe("consent");
  });

  it("pede apenas leitura", () => {
    expect(url().searchParams.get("scope")).toBe(SEARCH_CONSOLE_SCOPE);
    expect(SEARCH_CONSOLE_SCOPE).toContain("readonly");
  });

  it("leva state e redirectUri para o Google", () => {
    expect(url().searchParams.get("state")).toBe("xyz");
    expect(url().searchParams.get("redirect_uri")).toBe("https://app.exemplo/cb");
  });

  it("erra antes de mandar o usuário para lugar nenhum sem credencial da plataforma", () => {
    expect(() => buildSearchConsoleAuthUrl({ clientId: "", redirectUri: "https://app.exemplo/cb", state: "x" })).toThrow(
      /GOOGLE_OAUTH_CLIENT_ID/,
    );
  });
});

describe("janela padrão", () => {
  it("termina antes dos dias que o Google ainda não consolidou", () => {
    const { endDate } = defaultDateRange(28, new Date("2026-09-19T00:00:00Z"));
    expect(endDate).toBe("2026-09-16");
    expect(DATA_DELAY_DAYS).toBe(3);
  });

  it("cobre exatamente os dias pedidos, com as duas pontas incluídas", () => {
    const { startDate, endDate } = defaultDateRange(28, new Date("2026-09-19T00:00:00Z"));
    const dias = (Date.parse(endDate) - Date.parse(startDate)) / 86400000 + 1;
    expect(dias).toBe(28);
  });
});

describe("Search Console no MCP", () => {
  it("expõe as duas leituras sem nomes duplicados", () => {
    const names = SEARCH_CONSOLE_MCP_TOOLS.map((tool) => tool.name);
    expect(names).toEqual(EXPECTED);
    for (const name of names) expect(isSearchConsoleMcpTool(name)).toBe(true);
  });

  it("tranca cada ferramenta no plano como Content Studio", () => {
    for (const name of EXPECTED) expect(recursoDaFerramenta(name), name).toBe("contentStudio");
  });

  it("avisa que falta conectar em vez de estourar sem explicação", async () => {
    const env = { PMIA_KV: { get: async () => null, put: async () => {} } };
    const resultado = (await executeSearchConsoleMcpTool(env, "list_search_console_sites", {})) as { total: number };
    expect(resultado.total).toBe(0);
  });

  it("recusa nomes fora do módulo", async () => {
    await expect(executeSearchConsoleMcpTool({}, "not_a_gsc_tool", {})).rejects.toThrow(
      "Ferramenta do Search Console desconhecida",
    );
  });

  it("registra lista e executor no middleware compartilhado", () => {
    const middleware = readFileSync("functions/_middleware.ts", "utf-8");
    expect(middleware).toContain("...SEARCH_CONSOLE_MCP_TOOLS");
    expect(middleware).toContain("executeSearchConsoleMcpTool(env, name, args)");
    expect(middleware).toContain("isSearchConsoleMcpTool(name)");
  });

  it("mantém o segredo da plataforma fora do blob de chaves por conta", () => {
    // api_keys é escopado por conta e só o dono herda as globais: o Client
    // Secret lá dentro ficaria invisível para todo cliente que não o dono.
    // Procura a LEITURA do blob, não a menção: os dois arquivos citam api_keys
    // em comentário justamente para explicar por que não o usam.
    const leituraDoBlob = /get\(\s*["'`]api_keys["'`]/;
    expect(readFileSync("cf-shared/searchConsole.ts", "utf-8")).not.toMatch(leituraDoBlob);
    expect(readFileSync("cf-shared/searchConsoleMcp.ts", "utf-8")).not.toMatch(leituraDoBlob);
    expect(readFileSync("functions/api/searchconsole-oauth.ts", "utf-8")).not.toMatch(leituraDoBlob);
  });

  it("nunca devolve o refresh token para a tela", () => {
    const rota = readFileSync("functions/api/searchconsole-oauth.ts", "utf-8");
    expect(rota).toContain("function publicAccount");
    expect(rota).toMatch(/saved\.map\(publicAccount\)/);
  });
});
