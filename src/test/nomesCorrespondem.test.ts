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

// ============================================================================
// NENHUMA CHAVE DE TEXTO SOBRANDO.
//
// Uma chave traduzida que ninguém chama quase nunca é "texto morto". Nas nove
// que este teste encontrou na primeira vez, quatro eram mesmo restos — tinham
// sido substituídas por irmãs mais específicas (comum.salvarConta no lugar de
// comum.salvar). As outras CINCO eram um defeito de verdade: a chave existia,
// estava traduzida nos dois idiomas, e a tela continuava com o português
// escrito na mão logo ao lado. Quem trocasse para inglês via "Impressions"
// num cartão e "Engajamento" no cartão vizinho.
//
// Meia tradução é pior que nenhuma, porque parece descuido em vez de idioma
// faltando. Este teste transforma esse descuido em erro de teste.
// ============================================================================

const ARQUIVOS_DE_CODIGO = (() => {
  const achados: string[] = [];
  const varrer = (pasta: string) => {
    for (const item of readdirSync(pasta, { withFileTypes: true })) {
      const caminho = `${pasta}/${item.name}`;
      if (item.isDirectory()) {
        if (item.name === "node_modules" || item.name === "locales") continue;
        varrer(caminho);
      } else if (/\.tsx?$/.test(item.name)) {
        achados.push(caminho);
      }
    }
  };
  for (const raiz of ["src", "cf-shared", "functions", "workers"]) varrer(raiz);
  return achados;
})();

describe("o dicionário não acumula texto sem dono", () => {
  it("toda chave traduzida é usada por alguém", () => {
    const dicionario = readFileSync("src/locales/pt-BR.ts", "utf-8");
    const chaves = [...dicionario.matchAll(/^\s*"([^"]+)":/gm)].map((m) => m[1]);
    expect(chaves.length).toBeGreaterThan(500);

    const codigo = ARQUIVOS_DE_CODIGO.map((f) => readFileSync(f, "utf-8")).join("\n");
    const orfas = chaves.filter((c) => !codigo.includes(`"${c}"`) && !codigo.includes(`'${c}'`));

    expect(
      orfas,
      `chave(s) traduzida(s) que ninguém usa — ou a tela ainda tem o texto ` +
        `escrito na mão, ou a chave é resto e deve sair do dicionário: ${orfas.join(", ")}`,
    ).toEqual([]);
  });
});

// ============================================================================
// E NENHUMA CHAVE INVENTADA.
//
// O teste acima cobre o dicionário sobrando. Este cobre o contrário, que é
// pior: código chamando chave que não existe.
//
// Normalmente o TypeScript impede isso sozinho — `t()` só aceita ChaveDeTexto.
// Mas `t("alguma.coisa" as ChaveDeTexto)` desliga a conferência, e o cast é
// usado de propósito em vários pontos legítimos (constantes que guardam a
// chave como texto solto, para não chamar hook fora do render).
//
// O buraco é que o cast não distingue "chave guardada numa constante" de
// "chave que eu digitei errado". Foi assim que criativos.tsx acabou chamando
// `comum.erroSalvar`, que nunca existiu: quem tentasse salvar e falhasse via
// um aviso escrito, literalmente, "comum.erroSalvar" — porque traduzir()
// devolve a própria chave quando não acha o texto.
// ============================================================================

describe("o código não chama texto que não existe", () => {
  it("toda chave escrita à mão com cast está no dicionário", () => {
    const dicionario = readFileSync("src/locales/pt-BR.ts", "utf-8");
    const existentes = new Set([...dicionario.matchAll(/^\s*"([^"]+)":/gm)].map((m) => m[1]));

    const inventadas: string[] = [];
    for (const arquivo of ARQUIVOS_DE_CODIGO) {
      if (arquivo.includes("/test/")) continue;
      const codigo = readFileSync(arquivo, "utf-8");
      for (const achado of codigo.matchAll(/"([^"]+)"\s+as\s+ChaveDeTexto/g)) {
        if (!existentes.has(achado[1])) inventadas.push(`${arquivo}: ${achado[1]}`);
      }
    }

    expect(
      inventadas,
      `chave(s) chamada(s) pelo código e ausente(s) do dicionário — o cliente ` +
        `veria o nome da chave na tela: ${inventadas.join(", ")}`,
    ).toEqual([]);
  });

  // O cast não é o único jeito de escrever uma chave errada. Várias chaves
  // viajam como texto solto — `oQueFalta()` devolve "criativos.faltaFoto"
  // tipado só como string, porque cf-shared roda no Worker e não importa o
  // dicionário do aplicativo. Uma letra a mais ali passa por tsc, por lint, e
  // aparece na tela do cliente.
  //
  // A conferência olha só literais com FORMA de chave cujo grupo já existe no
  // dicionário ("criativos.", "comum.", "hf."...). Assim um "image/png" ou um
  // "model.name" qualquer não vira alarme falso, e um erro de digitação dentro
  // de um grupo de verdade — que é o engano que acontece — vira.
  it("todo texto com forma de chave, em grupo conhecido, existe mesmo", () => {
    const dicionario = readFileSync("src/locales/pt-BR.ts", "utf-8");
    const existentes = new Set([...dicionario.matchAll(/^\s*"([^"]+)":/gm)].map((m) => m[1]));
    const grupos = new Set([...existentes].map((k) => k.split(".")[0]));

    const erradas: string[] = [];
    for (const arquivo of ARQUIVOS_DE_CODIGO) {
      if (arquivo.includes("/test/")) continue;
      for (const achado of readFileSync(arquivo, "utf-8").matchAll(/"([^"\s]+)"/g)) {
        const valor = achado[1];
        if (!/^[a-z][a-zA-Z0-9]*\.[a-zA-Z][\w.]*$/.test(valor)) continue;
        if (!grupos.has(valor.split(".")[0])) continue;
        // Um domínio tem a mesma forma de uma chave: "tiktok.com" e
        // "tiktok.legenda" são indistinguíveis pela estrutura. O que separa os
        // dois é o fim — chave termina em palavra, domínio termina em TLD.
        if (/\.(com|br|net|org|io|ai|dev|co|app|me)$/.test(valor)) continue;
        if (!existentes.has(valor)) erradas.push(`${arquivo}: ${valor}`);
      }
    }

    expect(
      erradas,
      `texto com forma de chave, num grupo que existe, mas sem tradução ` +
        `cadastrada — provável erro de digitação: ${erradas.join(", ")}`,
    ).toEqual([]);
  });
});

// ============================================================================
// NENHUMA TELA ABANDONADA.
//
// TalkingObjects.tsx ficou vinte linhas no repositório sem ninguém importar,
// porque a função virou uma aba dentro do Estúdio de Vídeo e o arquivo velho
// não foi junto. Não quebrava nada — só fazia a base parecer maior do que é e
// dava a impressão, para quem lesse depois, de que existia uma tela solta que
// alguém tinha esquecido de ligar.
//
// Uma tela vale por estar em App.tsx OU por ser carregada dentro de um hub
// (o Estúdio de Vídeo e o Painel montam as suas por lazy import). Fora dessas
// duas, é arquivo morto.
// ============================================================================

describe("nenhuma tela fica solta no repositório", () => {
  it("toda página está numa rota ou dentro de um hub", () => {
    const paginas = ARQUIVOS_DE_CODIGO.filter((f) => f.startsWith("src/pages/") && f.endsWith(".tsx"));
    expect(paginas.length).toBeGreaterThan(20);

    const restante = ARQUIVOS_DE_CODIGO.filter((f) => !f.startsWith("src/pages/"))
      .concat(paginas)
      .map((f) => ({ f, txt: readFileSync(f, "utf-8") }));

    const soltas: string[] = [];
    for (const pagina of paginas) {
      const nome = pagina.replace("src/pages/", "").replace(/\.tsx$/, "");
      const citada = restante.some(
        ({ f, txt }) => f !== pagina && (txt.includes(`pages/${nome}"`) || txt.includes(`<${nome.split("/").pop()} `)),
      );
      if (!citada && !app.includes(`pages/${nome}"`)) soltas.push(pagina);
    }

    expect(
      soltas,
      `página(s) que ninguém abre — nem rota em App.tsx, nem import de um hub: ${soltas.join(", ")}`,
    ).toEqual([]);
  });
});
