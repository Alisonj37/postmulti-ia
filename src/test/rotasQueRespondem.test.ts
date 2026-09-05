import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { onRequest as roteiro } from "../../functions/api/hyperframes-script";
import { onRequest as gerarImagem } from "../../functions/api/generate-image";
import { onRequest as kie } from "../../functions/api/kie-generate";
import { onRequest as reformatar } from "../../functions/api/reformat-image";
import { onRequest as modelos } from "../../functions/api/markupgo-template";
import { envAutenticado, pedidoAutenticado } from "./helpers/sessao";

// ============================================================================
// O ERRO 500 QUE CHEGOU DA PRODUÇÃO.
//
// Ao isolar as rotas por conta, uma troca mecânica trocou `env.PMIA_KV` por
// `kv` — inclusive DENTRO de funções auxiliares que recebiam `env` e não `kv`.
// Nelas, `kv` não existe: a rota lançava ReferenceError na primeira chamada e
// o navegador via "Erro 500".
//
// Onze rotas ficaram assim, e nada acusou: o `functions/` só passava pelo
// compilador quando algum teste o importava, e a maioria não é importada por
// teste nenhum. Estes testes chamam as rotas de verdade — e o typecheck da
// pasta, agora ligado ao `npm run typecheck`, pega o resto.
// ============================================================================

type Env<T extends (...args: never[]) => unknown> = Parameters<T>[0]["env"];

function kvFalso(chaves: Record<string, string> = {}) {
  const dados = new Map<string, string>([["api_keys", JSON.stringify(chaves)]]);
  return {
    get: async (k: string) => dados.get(k) ?? null,
    put: async (k: string, v: string) => void dados.set(k, v),
    delete: async (k: string) => void dados.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({
      keys: [...dados.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
    }),
  };
}

const corpo = (url: string, dados: unknown) =>
  pedidoAutenticado(url, { method: "POST", body: JSON.stringify(dados) });

describe("as rotas respondem em vez de estourar", () => {
  it("GERAR ROTEIRO: sem a chave da OpenAI, recusa com 400 — e não com 500", async () => {
    // Este é o caminho exato do relato: apertar "Gerar roteiro" e receber 500.
    // O 500 vinha de uma variável inexistente, ANTES de qualquer validação.
    const r = await roteiro({
      request: await corpo("https://app.exemplo/api/hyperframes-script", { topic: "Motorola G86", durationSeconds: 15 }),
      env: envAutenticado({ HYPERFRAMES_ENABLED: "true", PMIA_KV: kvFalso() }) as Env<typeof roteiro>,
    });
    expect(r.status).toBe(400);
    expect(await r.text()).toMatch(/chave da OpenAI/i);
  });

  it("GERAR ROTEIRO: com a chave, chega a chamar a IA", async () => {
    const buscar = vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"title":"T","script":"S"}' } }] }), {
        headers: { "Content-Type": "application/json" },
      }),
    );
    const antes = globalThis.fetch;
    globalThis.fetch = buscar as unknown as typeof fetch;
    try {
      const r = await roteiro({
        request: await corpo("https://app.exemplo/api/hyperframes-script", {
          topic: "Motorola G86",
          durationSeconds: 15,
          research: false,
        }),
        env: envAutenticado({
          HYPERFRAMES_ENABLED: "true",
          PMIA_KV: kvFalso({ openai: "sk-do-cliente" }),
        }) as Env<typeof roteiro>,
      });
      expect(r.status).toBe(200);
      expect(buscar).toHaveBeenCalled();
    } finally {
      globalThis.fetch = antes;
    }
  });

  it("as outras rotas do mesmo conserto também respondem", async () => {
    // Todas tinham a mesma variável inexistente. Basta chamá-las: se a falha
    // voltar, elas estouram antes de devolver qualquer resposta.
    const env = () => envAutenticado({ PMIA_KV: kvFalso() });

    const respostas = await Promise.all([
      gerarImagem({ request: await corpo("https://app.exemplo/api/generate-image", {}), env: env() as Env<typeof gerarImagem> }),
      kie({ request: await corpo("https://app.exemplo/api/kie-generate", {}), env: env() as Env<typeof kie> }),
      reformatar({ request: await corpo("https://app.exemplo/api/reformat-image", {}), env: env() as Env<typeof reformatar> }),
      modelos({
        request: await pedidoAutenticado("https://app.exemplo/api/markupgo-template"),
        env: env() as Env<typeof modelos>,
      }),
    ]);

    for (const r of respostas) {
      expect(r.status, `status ${r.status}`).toBeLessThan(500);
    }
  });
});

describe("o compilador cobre as Cloudflare Functions", () => {
  it("existe um tsconfig da pasta, e ele está ligado ao npm run typecheck", () => {
    // Sem isto, uma rota sem teste volta a poder ir para produção com uma
    // variável que não existe — que foi exatamente o que aconteceu.
    const pkg = JSON.parse(readFileSync("package.json", "utf-8"));
    expect(pkg.scripts.typecheck).toContain("tsconfig.functions.json");
    const conf = readFileSync("tsconfig.functions.json", "utf-8");
    expect(conf).toContain("functions/**/*.ts");
    expect(conf).toContain("cf-shared/**/*.ts");
  });

});
