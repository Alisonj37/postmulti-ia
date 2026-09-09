import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

// ============================================================================
// OS NOMES TÊM QUE CORRESPONDER.
//
// Este arquivo existe por um pedido direto, e por dois defeitos reais desta
// base que tinham a mesma forma:
//
//   - os controles de cinema foram entregues testados e LIGADOS A NADA;
//   - a rota de pagamento foi aberta no servidor e não havia caminho até ela
//     na interface.
//
// Nos dois casos o código estava certo e o produto, quebrado. A diferença
// entre um aplicativo profissional e uma coleção de telas é essa: cada coisa
// nomeada existe de verdade, e cada caminho leva a algum lugar.
//
// Estes testes conferem a correspondência mecanicamente, para ela não depender
// de alguém lembrar.
// ============================================================================

const app = readFileSync("src/App.tsx", "utf-8");
const landing = readFileSync("src/pages/Landing.tsx", "utf-8");
const menu = readFileSync("src/components/AppLayout.tsx", "utf-8");

/** Toda rota declarada em App.tsx. */
const rotas = new Set([...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]));

describe("todo caminho leva a uma tela que existe", () => {
  it("as rotas do MENU existem de verdade", () => {
    // Um item de menu apontando para rota inexistente cai no NotFound — e o
    // aplicativo inteiro parece quebrado por causa de uma letra.
    const destinos = [...menu.matchAll(/navigate\("(\/[a-z0-9-]*)"\)|to:\s*"(\/[a-z0-9-]*)"/g)]
      .map((m) => m[1] || m[2])
      .filter(Boolean);
    expect(destinos.length).toBeGreaterThan(10);
    for (const destino of new Set(destinos)) {
      expect(rotas.has(destino), `o menu leva a ${destino}, que não é rota`).toBe(true);
    }
  });

  it("os links da LANDING e do rodapé legal existem", () => {
    const destinos = [...landing.matchAll(/to="(\/[a-z0-9-]*)"/g)].map((m) => m[1]);
    expect(destinos.length).toBeGreaterThan(5);
    for (const destino of new Set(destinos)) {
      expect(rotas.has(destino), `a landing leva a ${destino}, que não é rota`).toBe(true);
    }
  });

  it("o rodapé das páginas legais também", () => {
    const casca = readFileSync("src/components/LegalPage.tsx", "utf-8");
    for (const [, destino] of casca.matchAll(/to:\s*"(\/[a-z0-9-]*)"/g)) {
      expect(rotas.has(destino), `o rodapé legal leva a ${destino}, que não é rota`).toBe(true);
    }
  });
});

describe("nada promete o que não entrega", () => {
  const telas = readdirSync("src/pages", { recursive: true, encoding: "utf-8" })
    .filter((f) => typeof f === "string" && f.endsWith(".tsx"))
    .map((f) => `src/pages/${f}`);
  const componentes = readdirSync("src/components", { recursive: true, encoding: "utf-8" })
    .filter((f) => typeof f === "string" && f.endsWith(".tsx"))
    .map((f) => `src/components/${f}`);
  const arquivos = [...telas, ...componentes];

  it("NENHUM BOTÃO DESABILITADO PARA SEMPRE", () => {
    // `disabled` numa linha sozinha é o botão que NUNCA liga — diferente de
    // `disabled={salvando}`, que é estado normal. Um botão eternamente cinza
    // é uma promessa que a tela faz e não cumpre; o certo é implementar ou
    // tirar da tela.
    const presos: string[] = [];
    for (const arquivo of arquivos) {
      const fonte = readFileSync(arquivo, "utf-8");
      // `disabled` sem `=`, isolado na linha, dentro de JSX.
      if (/\n\s+disabled\s*\n/.test(fonte)) presos.push(arquivo);
    }
    expect(presos, `botão preso em desabilitado: ${presos.join(", ")}`).toEqual([]);
  });

  it("NENHUM 'EM BREVE' NA INTERFACE", () => {
    // Rótulo "em breve" num produto anunciado é sinal de amador. Ou existe, ou
    // não aparece. (O dicionário é conferido junto: é de lá que sai o texto.)
    const dicionario = readFileSync("src/locales/pt-BR.ts", "utf-8");
    const ingles = readFileSync("src/locales/en.ts", "utf-8");
    for (const [nome, fonte] of [["pt-BR", dicionario], ["en", ingles]] as const) {
      expect(fonte.toLowerCase(), `${nome} promete algo "em breve"`).not.toContain("(em breve)");
      expect(fonte.toLowerCase(), `${nome} promete algo "coming soon"`).not.toContain("(coming soon)");
    }
  });
});

describe("o motor está ligado na tela", () => {
  // A forma exata dos dois defeitos: função pronta, testada, e nada chamando.
  const chamado = (funcao: string, ondeProcurar: string[]) =>
    ondeProcurar.some((arquivo) => readFileSync(arquivo, "utf-8").includes(funcao));

  it("o vídeo gerado no Content Studio ENTRA no artigo", () => {
    // Gerar o vídeo e não encaixá-lo no HTML seria o motor ligado a nada: a
    // pessoa veria a prévia, publicaria, e o artigo sairia sem vídeo.
    const cs = readFileSync("src/pages/ContentStudio.tsx", "utf-8");
    expect(cs).toContain("generateAIVideo");
    expect(cs).toMatch(/videoMode === "link" \|\| videoMode === "auto"/);
  });

  it("o teste de chave de API é chamado pela tela", () => {
    expect(chamado("podeTestar", ["src/pages/Settings.tsx"])).toBe(true);
  });

  it("o pagamento tem caminho desde a tela de bloqueio", () => {
    expect(chamado("CAMINHO_DOS_PLANOS", ["src/components/AcessoBloqueado.tsx", "src/components/ProtectedRoute.tsx"])).toBe(true);
  });
});
