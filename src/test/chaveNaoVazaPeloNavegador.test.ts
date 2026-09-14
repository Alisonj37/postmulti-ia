// ============================================================================
// O NAVEGADOR NÃO TEM AS CHAVES — E NÃO PODE FINGIR QUE TEM.
//
// As chaves dos provedores foram movidas para o servidor por segurança. Desde
// então o navegador guarda só um MARCADOR de presença:
// `__configured_on_server__`.
//
// O aiService não foi migrado junto, e o defeito era pior que um erro claro: o
// marcador é uma string não vazia, então passava no teste de "tem chave?" e
// seguia como `Authorization: Bearer __configured_on_server__`. A OpenAI
// devolvia 401 "Incorrect API key provided: __config***********er__".
//
// A pessoa lia isso, ia em Configurações, via a chave cadastrada e certa, e não
// tinha o que fazer. Nenhuma geração funcionava.
// ============================================================================

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function arquivosDoNavegador(): string[] {
  const achados: string[] = [];
  const visitar = (dir: string) => {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const caminho = join(dir, item.name);
      if (item.isDirectory()) {
        if (item.name === "test" || item.name === "ui") continue;
        visitar(caminho);
      } else if (/\.(ts|tsx)$/.test(item.name)) {
        achados.push(caminho);
      }
    }
  };
  visitar("src");
  return achados;
}

const doNavegador = arquivosDoNavegador();

/**
 * O arquivo sem comentários.
 *
 * A primeira versão desta varredura acusou o próprio aiService, porque o
 * comentário que EXPLICA o defeito cita o marcador. Um guarda que proíbe
 * descrever o problema empurra a explicação para fora do código — que é o
 * contrário do que se quer.
 */
function semComentarios(caminho: string): string {
  return readFileSync(caminho, "utf-8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ");
}

describe("o navegador não chama provedor de IA direto", () => {
  it("nenhum arquivo do navegador tem endereço de provedor de IA", () => {
    // O endereço aqui é o convite: enquanto ele existir, a próxima pessoa
    // chama direto de novo e o defeito volta.
    const proibidos = ["api.openai.com", "openrouter.ai/api", "api.anthropic.com"];
    const culpados: string[] = [];
    for (const arquivo of doNavegador) {
      const fonte = semComentarios(arquivo);
      for (const alvo of proibidos) {
        if (fonte.includes(alvo)) culpados.push(`${arquivo} → ${alvo}`);
      }
    }
    expect(culpados, `chamada direta a provedor de IA: ${culpados.join(", ")}`).toEqual([]);
  });

  it("a geração de texto passa pelo proxy do servidor", () => {
    const servico = readFileSync("src/services/aiService.ts", "utf-8");
    expect(servico).toContain('apiFetch("/api/ai-generate"');
    // Se voltar a ler a chave daqui, volta a mandar o marcador.
    expect(servico, "o aiService voltou a ler chave do navegador").not.toContain("getApiKey");
  });
});

describe("o marcador de presença nunca vira credencial", () => {
  it("nenhum arquivo do navegador manda Authorization para fora do app", () => {
    // A sessão do próprio app (apiClient) é a única exceção legítima: o token
    // dela é do PostMulti IA e vai para o PostMulti IA.
    const permitidos = new Set([
      join("src", "lib", "apiClient.ts"),
      // Um comando de exemplo que a pessoa copia para o terminal — texto na
      // tela, não uma chamada.
      join("src", "pages", "Settings.tsx"),
    ]);
    const culpados: string[] = [];
    for (const arquivo of doNavegador) {
      if (permitidos.has(arquivo)) continue;
      const fonte = readFileSync(arquivo, "utf-8");
      if (/Authorization["'\s]*:\s*[`"']Bearer/i.test(fonte)) culpados.push(arquivo);
    }
    expect(culpados, `manda Authorization para fora: ${culpados.join(", ")}`).toEqual([]);
  });

  it("o marcador continua sendo só marcador, e ninguém o trata como chave", () => {
    const servico = readFileSync("src/services/apiKeyService.ts", "utf-8");
    expect(servico).toContain('"__configured_on_server__"');
    // Ele só pode nascer no apiKeyService. Aparecer em outro arquivo do
    // navegador significa que alguém passou a comparar ou repassar o marcador
    // — o caminho de volta para o mesmo defeito.
    const fora = doNavegador.filter(
      (a) => a !== join("src", "services", "apiKeyService.ts") &&
        semComentarios(a).includes("__configured_on_server__"),
    );
    expect(fora, `o marcador vazou para: ${fora.join(", ")}`).toEqual([]);
  });
});
