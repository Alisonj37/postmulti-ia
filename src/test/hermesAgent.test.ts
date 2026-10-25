import { describe, expect, it } from "vitest";
import { onRequest as middleware, type Env } from "../../functions/_middleware";
import {
  buildHermesConfigYaml,
  categorizeMcpTool,
  normalizeHermesToolName,
  parseHermesToolCallPayload,
} from "../../cf-shared/hermesAgent";
import { MEDIA_KEY } from "../../cf-shared/mediaLibrary";

const SECRET = "pmia_hermes_master_secret_123";

function createFakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => void store.set(k, v),
    delete: async (k: string) => void store.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({
      keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
    }),
  };
}

describe("Hermes Agent — Integração e Paridade Total com MCP", () => {
  it("normaliza nomes com namespace do Hermes Agent (mcp__postmulti__<tool>) e classifica categorias", () => {
    expect(normalizeHermesToolName("mcp__postmulti__create_post")).toBe("create_post");
    expect(normalizeHermesToolName("mcp__postmulti_ia__publish_article")).toBe("publish_article");
    expect(normalizeHermesToolName("hermes__generate_video")).toBe("generate_video");
    expect(normalizeHermesToolName("list_accounts")).toBe("list_accounts");

    expect(categorizeMcpTool("mcp__postmulti__create_post")).toBe("social");
    expect(categorizeMcpTool("publish_article")).toBe("wordpress");
    expect(categorizeMcpTool("create_article")).toBe("content_studio");
    expect(categorizeMcpTool("generate_carousel")).toBe("media_ai");
    expect(categorizeMcpTool("edit_video")).toBe("video");
    expect(categorizeMcpTool("create_automation")).toBe("automations");
  });

  it("interpreta chamadas de ferramentas nos formatos REST, OpenAI tool_calls e XML nativo <tool_call>", () => {
    const fromRest = parseHermesToolCallPayload({
      name: "mcp__postmulti__list_accounts",
      arguments: { profile_id: "default" },
    });
    expect(fromRest).toHaveLength(1);
    expect(fromRest[0].name).toBe("list_accounts");
    expect(fromRest[0].arguments).toEqual({ profile_id: "default" });

    const fromOpenAi = parseHermesToolCallPayload({
      tool_calls: [
        {
          id: "call_abc",
          type: "function",
          function: {
            name: "mcp__postmulti__list_sites",
            arguments: "{}",
          },
        },
      ],
    });
    expect(fromOpenAi).toHaveLength(1);
    expect(fromOpenAi[0].id).toBe("call_abc");
    expect(fromOpenAi[0].name).toBe("list_sites");

    const fromXml = parseHermesToolCallPayload(
      'Vou consultar suas pastas:\n<tool_call>\n{"name": "list_media_folders", "arguments": {}}\n</tool_call>',
    );
    expect(fromXml).toHaveLength(1);
    expect(fromXml[0].name).toBe("list_media_folders");
  });

  it("expõe catálogo completo de ferramentas em /hermes-agent/tools nos formatos MCP, OpenAI e Hermes XML", async () => {
    const kv = createFakeKv();
    const env = { MCP_ACCESS_TOKEN: SECRET, PMIA_KV: kv } as unknown as Env;

    const resMcp = await middleware({
      request: new Request("https://app.test/hermes-agent/tools", {
        headers: { "x-hermes-token": SECRET },
      }),
      env,
      next: async () => new Response("not found", { status: 404 }),
    });
    expect(resMcp.status).toBe(200);
    const bodyMcp = (await resMcp.json()) as {
      agent: string;
      totalTools: number;
      tools: { name: string }[];
    };
    expect(bodyMcp.agent).toBe("hermes");
    expect(bodyMcp.totalTools).toBeGreaterThanOrEqual(80);
    expect(bodyMcp.tools.some((t) => t.name === "create_post")).toBe(true);
    expect(bodyMcp.tools.some((t) => t.name === "create_article")).toBe(true);
    expect(bodyMcp.tools.some((t) => t.name === "publish_article")).toBe(true);

    const resXml = await middleware({
      request: new Request("https://app.test/hermes-agent/tools?format=hermes_xml&category=social", {
        headers: { Authorization: `Bearer ${SECRET}` },
      }),
      env,
      next: async () => new Response("not found", { status: 404 }),
    });
    expect(resXml.status).toBe(200);
    const bodyXml = (await resXml.json()) as { systemPromptXml: string; matchedTools: number };
    expect(bodyXml.matchedTools).toBeGreaterThan(0);
    expect(bodyXml.systemPromptXml).toContain("<tools>");
    expect(bodyXml.systemPromptXml).toContain("<tool_call>");
  });

  it("executa ferramentas via POST /hermes-agent/call (JSON, <tool_call> XML e JSON-RPC 2.0) com paridade total ao MCP", async () => {
    const kv = createFakeKv();
    await kv.put(
      MEDIA_KEY,
      JSON.stringify([{ id: "item-hermes-1", url: "https://cdn.test/img.png", kind: "image", createdAt: 100 }]),
    );
    const env = { MCP_ACCESS_TOKEN: SECRET, PMIA_KV: kv } as unknown as Env;

    // 1. Chamada com prefixo de namespace do Hermes (mcp__postmulti__list_media_library)
    const resCall = await middleware({
      request: new Request("https://app.test/hermes-agent/call", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hermes-token": SECRET,
        },
        body: JSON.stringify({
          name: "mcp__postmulti__list_media_library",
          arguments: {},
        }),
      }),
      env,
      next: async () => new Response("not found", { status: 404 }),
    });
    expect(resCall.status).toBe(200);
    const dataCall = (await resCall.json()) as {
      ok: boolean;
      name: string;
      result: { items: { id: string }[] };
      toolResponseXml: string;
    };
    expect(dataCall.ok).toBe(true);
    expect(dataCall.name).toBe("list_media_library");
    expect(JSON.stringify(dataCall.result)).toContain("item-hermes-1");
    expect(dataCall.toolResponseXml).toContain("<tool_response>");

    // 2. Chamada via protocolo JSON-RPC 2.0 no mesmo endpoint /hermes-agent
    const resRpc = await middleware({
      request: new Request("https://app.test/hermes-agent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${SECRET}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 42,
          method: "tools/call",
          params: {
            name: "mcp__postmulti__list_media_library",
            arguments: {},
          },
        }),
      }),
      env,
      next: async () => new Response("not found", { status: 404 }),
    });
    expect(resRpc.status).toBe(200);
    const dataRpc = (await resRpc.json()) as { result: { content: { text: string }[] } };
    expect(dataRpc.result.content[0].text).toContain("item-hermes-1");

    // 3. Handshake SSE e arquivos config.yaml / SKILL.md
    const resSse = await middleware({
      request: new Request("https://app.test/hermes-agent", {
        method: "GET",
        headers: { Accept: "text/event-stream" },
      }),
      env,
      next: async () => new Response("not found", { status: 404 }),
    });
    expect(resSse.status).toBe(200);
    expect(resSse.headers.get("Content-Type")).toContain("text/event-stream");
    expect(await resSse.text()).toContain("event: endpoint");

    const yaml = buildHermesConfigYaml("https://app.test", "pmia_token");
    expect(yaml).toContain("mcp_servers:");
    expect(yaml).toContain('url: "https://app.test/hermes-agent"');
  });

  it("autentica chaves restritas do Agente Hermes (pmia_hermes_...) e aplica escopos hermes:read / hermes:write / hermes:delete", async () => {
    const { onRequest: meuHermesEndpoint } = await import("../../functions/api/meu-hermes");
    const kv = createFakeKv();
    const env = { MCP_ACCESS_TOKEN: SECRET, PMIA_KV: kv } as unknown as Env;

    // 1. Cria uma chave restrita somente leitura (hermes:read) via endpoint /api/meu-hermes
    const resCreateKey = await meuHermesEndpoint({
      request: new Request("https://app.test/api/meu-hermes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_key",
          label: "Hermes Somente Leitura",
          scopes: ["hermes:read"],
        }),
      }),
      env,
    });
    expect(resCreateKey.status).toBe(200);
    const createdKeyData = (await resCreateKey.json()) as {
      ok: boolean;
      token: string;
      key: { id: string; scopes: string[] };
    };
    expect(createdKeyData.ok).toBe(true);
    expect(createdKeyData.token).toMatch(/^pmia_hermes_/);
    expect(createdKeyData.key.scopes).toEqual(["hermes:read"]);

    // 2. Com a chave somente-leitura, /hermes-agent/tools filtra ferramentas de escrita
    const resToolsReadOnly = await middleware({
      request: new Request("https://app.test/hermes-agent/tools", {
        headers: { Authorization: `Bearer ${createdKeyData.token}` },
      }),
      env,
      next: async () => new Response("not found", { status: 404 }),
    });
    expect(resToolsReadOnly.status).toBe(200);
    const toolsData = (await resToolsReadOnly.json()) as { tools: { name: string }[] };
    expect(toolsData.tools.some((t) => t.name === "list_accounts")).toBe(true);
    expect(toolsData.tools.some((t) => t.name === "create_post")).toBe(false);
    expect(toolsData.tools.some((t) => t.name === "delete_post")).toBe(false);

    // 3. Permite executar ferramenta de leitura (list_media_folders)
    const resAllowed = await middleware({
      request: new Request("https://app.test/hermes-agent/call", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hermes-token": createdKeyData.token,
        },
        body: JSON.stringify({ name: "list_media_folders", arguments: {} }),
      }),
      env,
      next: async () => new Response("not found", { status: 404 }),
    });
    expect(resAllowed.status).toBe(200);

    // 4. Bloqueia tentativa de escrita (create_profile) com chave somente-leitura
    const resBlocked = await middleware({
      request: new Request("https://app.test/hermes-agent/call", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hermes-token": createdKeyData.token,
        },
        body: JSON.stringify({ name: "create_profile", arguments: { name: "Cliente X" } }),
      }),
      env,
      next: async () => new Response("not found", { status: 404 }),
    });
    expect(resBlocked.status).toBe(400);
    const blockedBody = (await resBlocked.json()) as { ok: boolean; error: string };
    expect(blockedBody.ok).toBe(false);
    expect(blockedBody.error).toContain("hermes:write");
  });

  it("dispara Webhooks de eventos em tempo real para o Agente Hermes ao concluir ações ou ocorrer falhas", async () => {
    const { createHermesWebhook, dispatchHermesWebhookEvent, listHermesWebhookDeliveries } = await import(
      "../../cf-shared/hermesWebhooks"
    );
    const { recordServerActivity, readServerActivityLog, summarizeActivityLog } = await import(
      "../../cf-shared/activityLog"
    );
    const kv = createFakeKv();

    const receivedRequests: { url: string; headers: Record<string, string>; body: string }[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const headersObj: Record<string, string> = {};
      if (init?.headers) {
        for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
          headersObj[k.toLowerCase()] = String(v);
        }
      }
      receivedRequests.push({
        url: String(input),
        headers: headersObj,
        body: String(init?.body || ""),
      });
      return new Response(JSON.stringify({ received: true }), { status: 200 });
    };

    try {
      const { webhook: wh } = await createHermesWebhook(kv, {
        name: "Hermes Reactive Listener",
        url: "https://hermes-listener.example.com/webhook",
        secret: "segredo_hmac_hermes_123",
        events: ["post.created", "post.failed", "hermes.command_executed"],
      });
      expect(wh.id).toMatch(/^hwh_/);

      // Dispara evento post.created em tempo real
      const deliveries = await dispatchHermesWebhookEvent(kv, "post.created", {
        title: "Post publicado no Instagram pelo Agente Hermes",
        detail: "Campanha Black Friday publicada com sucesso",
        status: "success",
        actor: "hermes",
        platform: "Agente Hermes",
        action: "hermes_create_post",
        category: "post_creation",
      });

      expect(deliveries).toHaveLength(1);
      expect(deliveries[0].ok).toBe(true);
      expect(deliveries[0].statusCode).toBe(200);
      expect(receivedRequests).toHaveLength(1);
      expect(receivedRequests[0].headers["x-postmulti-event"]).toBe("post.created");
      expect(receivedRequests[0].headers["x-hermes-signature-256"]).toMatch(/^sha256=[0-9a-f]{64}$/);

      const storedDeliveries = await listHermesWebhookDeliveries(kv);
      expect(storedDeliveries.length).toBeGreaterThanOrEqual(1);
      expect(storedDeliveries[0].event).toBe("post.created");

      // Verifica que ações com actor="hermes" aparecem contabilizadas na aba do Agente Hermes do Activity Log
      await recordServerActivity(kv, {
        category: "post_creation",
        action: "hermes_create_post",
        title: "Agente Hermes executou: create_post",
        detail: '{"content":"Novo post"}',
        status: "success",
        actor: "hermes",
        platform: "Agente Hermes",
      });

      const entries = await readServerActivityLog(kv);
      const summary = summarizeActivityLog(entries);
      expect(summary.hermesCount).toBe(1);
      expect(summary.byActor.hermes).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("exporta e restaura backup completo do KV para migração VPS (sem Cloudflare) via /api/vps-migration", async () => {
    const { onRequest: vpsMigrationEndpoint } = await import("../../functions/api/vps-migration");
    const sourceKv = createFakeKv();
    await sourceKv.put("api_keys", JSON.stringify({ openai: "sk-test-vps" }));
    await sourceKv.put("wp_sites", JSON.stringify([{ id: "s1", name: "Meu Blog", url: "https://blog.test" }]));

    const resExport = await vpsMigrationEndpoint({
      request: new Request("https://app.test/api/vps-migration?hermesToken=pmia_hermes_xyz"),
      env: { MCP_ACCESS_TOKEN: SECRET, PMIA_KV: sourceKv } as unknown as Env,
    });
    expect(resExport.status).toBe(200);
    const exported = (await resExport.json()) as {
      ok: boolean;
      snapshot: { totalKeys: number; entries: Record<string, string> };
      dockerComposeYaml: string;
      installScriptSh: string;
    };
    expect(exported.ok).toBe(true);
    expect(exported.snapshot.totalKeys).toBeGreaterThanOrEqual(2);
    expect(exported.snapshot.entries.api_keys).toContain("sk-test-vps");
    expect(exported.dockerComposeYaml).toContain("postmulti-app:");
    expect(exported.dockerComposeYaml).toContain("hermes-agent-24x7:");
    expect(exported.installScriptSh).toContain("scripts/vps-server.mjs");

    // Restaura numa nova instância KV (simulando a VPS nova)
    const targetVpsKv = createFakeKv();
    const resImport = await vpsMigrationEndpoint({
      request: new Request("https://vps.test/api/vps-migration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(exported.snapshot),
      }),
      env: { MCP_ACCESS_TOKEN: SECRET, PMIA_KV: targetVpsKv } as unknown as Env,
    });
    expect(resImport.status).toBe(200);
    const imported = (await resImport.json()) as { ok: boolean; restoredKeys: number };
    expect(imported.ok).toBe(true);
    expect(imported.restoredKeys).toBeGreaterThanOrEqual(2);
    expect(await targetVpsKv.get("api_keys")).toContain("sk-test-vps");
    expect(await targetVpsKv.get("wp_sites")).toContain("Meu Blog");
  });
});


