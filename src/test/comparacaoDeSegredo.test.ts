import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { timingSafeEqual } from "../../cf-shared/session";

// ============================================================================
// SEGREDO NÃO SE COMPARA COM `===`.
//
// `===` para de comparar no primeiro byte diferente. A diferença de tempo é
// minúscula, mas medida muitas vezes ela entrega o segredo byte a byte — sem
// que quem ataca precise adivinhar nada de uma vez só.
//
// O aplicativo já sabia disso: `timingSafeEqual` existe desde o login, e é
// usada na senha do dono, no cron do Instagram, na fila de comentários e no
// token MCP do middleware. O que faltava era consistência — sete portas
// tinham ficado de fora, todas em código do HyperFrames e do webhook da Meta,
// comparando token e segredo interno com `===` a poucas linhas de uma
// comparação correta do MESMO valor.
//
// O teste existe porque a próxima porta é escrita por quem não leu este
// comentário. Uma comparação insegura não quebra nada, não aparece em lint e
// não falha em produção: ela só está lá.
// ============================================================================

function arquivosDeServidor(): string[] {
  const achados: string[] = [];
  const varrer = (pasta: string) => {
    for (const item of readdirSync(pasta, { withFileTypes: true })) {
      const caminho = `${pasta}/${item.name}`;
      if (item.isDirectory()) {
        if (item.name === "node_modules") continue;
        varrer(caminho);
      } else if (/\.ts$/.test(item.name)) {
        achados.push(caminho);
      }
    }
  };
  for (const raiz of ["functions", "cf-shared", "workers"]) varrer(raiz);
  return achados;
}

const SEGREDO = "[A-Z_]*(?:SECRET|TOKEN|PASSWORD|API_KEY)";

/**
 * O segredo do lado DIREITO de uma comparação — `x === env.ALGUM_SECRET`.
 *
 * Também casa `bearer === `Bearer ${env.X}``, que é a forma que passou
 * despercebida por mais tempo: o segredo estava dentro de um template, e
 * procurar por "=== env." não a encontrava.
 */
const SEGREDO_A_DIREITA = new RegExp(`[=!]==[^\\n;]{0,40}env\\.${SEGREDO}`);

/**
 * O segredo do lado ESQUERDO, comparado com uma VARIÁVEL — `env.X === algo`.
 *
 * Comparar com um literal entre aspas não entra: `env.MCP_ALLOW_URL_TOKEN ===
 * "true"` é leitura de chave liga/desliga, não conferência de segredo. O nome
 * termina em _TOKEN e o valor é uma flag; tratar os dois como a mesma coisa
 * encheria o teste de alarme falso, e teste que grita à toa é teste que alguém
 * desliga.
 */
const SEGREDO_A_ESQUERDA = new RegExp(`env\\.${SEGREDO}\\s*[=!]==\\s*[^"'\`\\s]`);

describe("todo segredo é comparado em tempo constante", () => {
  it("timingSafeEqual faz o que promete", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "ab")).toBe(false);
    expect(timingSafeEqual("", "")).toBe(true);
  });

  it("nenhuma rota do servidor compara segredo com === ou !==", () => {
    const infratores: string[] = [];
    for (const arquivo of arquivosDeServidor()) {
      const linhas = readFileSync(arquivo, "utf-8").split("\n");
      linhas.forEach((linha, i) => {
        const limpa = linha.trim();
        if (limpa.startsWith("//") || limpa.startsWith("*") || limpa.startsWith("/*")) return;
        // Conferir a PRESENÇA de um segredo é legítimo — é o que decide se o
        // recurso está configurado. O que não pode é comparar o VALOR.
        // Uma linha que já chama timingSafeEqual está certa — o `===` que
        // sobrar nela é de outra coisa (um modo, um método HTTP).
        if (linha.includes("timingSafeEqual")) return;
        if (SEGREDO_A_DIREITA.test(linha) || SEGREDO_A_ESQUERDA.test(linha)) {
          infratores.push(`${arquivo}:${i + 1}  ${limpa.slice(0, 90)}`);
        }
      });
    }
    expect(
      infratores,
      `comparação de segredo com ===/!== — use timingSafeEqual de cf-shared/session:\n${infratores.join("\n")}`,
    ).toEqual([]);
  });
});
