import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  CONTENT_STUDIO_MCP_TOOLS,
  executeContentStudioMcpTool,
  isContentStudioMcpTool,
} from "../../cf-shared/contentStudioMcp";
import { recursoDaFerramenta } from "../../cf-shared/recursosDoPlano";

const EXPECTED = [
  "manage_content_strategy",
  "manage_content_batch",
  "manage_wordpress_interlinks",
  "recover_wordpress_images",
  "youtube_article_source",
  "manage_content_calendar",
  "content_operations",
  "audit_content_site",
  "manage_wordpress_llms_txt",
  "scan_duplicate_content",
  "manage_content_automations",
];

describe("Content Studio no MCP", () => {
  it("expõe todas as operações migradas sem nomes duplicados", () => {
    const names = CONTENT_STUDIO_MCP_TOOLS.map((tool) => tool.name);
    expect(names).toEqual(EXPECTED);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(isContentStudioMcpTool(name)).toBe(true);
  });

  it("tranca cada ferramenta no plano Agency como Content Studio", () => {
    for (const name of EXPECTED) {
      expect(recursoDaFerramenta(name), name).toBe("contentStudio");
    }
  });

  it("registra lista e executor no middleware compartilhado", () => {
    const middleware = readFileSync("functions/_middleware.ts", "utf-8");
    expect(middleware).toContain("...CONTENT_STUDIO_MCP_TOOLS");
    expect(middleware).toContain("executeContentStudioMcpTool(env, name, args)");
    expect(middleware).toContain("isContentStudioMcpTool(name)");
  });

  it("mantém o armazenamento no KV já escopado pelo token MCP", () => {
    const source = readFileSync("cf-shared/contentStudioMcp.ts", "utf-8");
    expect(source).toContain("PMIA_KV?: KVNamespace");
    expect(source).not.toContain("identificar(");
    expect(source).not.toContain("kvDoPedido(");
    expect(source).not.toContain("password");
    expect(source).not.toContain("appPassword");
  });

  it("recusa nomes fora do módulo", async () => {
    await expect(executeContentStudioMcpTool({}, "not_a_content_tool", {})).rejects.toThrow(
      "Ferramenta do Content Studio desconhecida",
    );
  });
});
