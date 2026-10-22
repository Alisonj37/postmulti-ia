import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { requireSession, loginRequired, signSession } from "../../cf-shared/session";

// Estes testes guardam decisões de segurança, não comportamento de tela. Cada
// um existe porque a falha oposta esteve no ar — e uma chave que vaza continua
// vazada depois de qualquer conserto.

const pedido = (token?: string) =>
  new Request("https://app.exemplo/api/keys", {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

describe("a sessão falha FECHADA", () => {
  it("SEM APP_PASSWORD, NADA PASSA", async () => {
    // Antes isto devolvia `true` e abria todo endpoint protegido para a
    // internet — inclusive /api/keys, que devolve as chaves em texto puro.
    expect(await requireSession(pedido(), {})).toBe(false);
    expect(await requireSession(pedido("qualquer-coisa"), {})).toBe(false);
  });

  it("com senha configurada, só passa quem tem token válido", async () => {
    const env = { APP_PASSWORD: "senha-do-dono" };
    expect(await requireSession(pedido(), env)).toBe(false);
    expect(await requireSession(pedido("token-inventado"), env)).toBe(false);

    const valido = await signSession(env.APP_PASSWORD, 3600);
    expect(await requireSession(pedido(valido), env)).toBe(true);
  });

  it("token assinado com OUTRA senha é recusado", async () => {
    const alheio = await signSession("senha-de-outra-instalacao", 3600);
    expect(await requireSession(pedido(alheio), { APP_PASSWORD: "senha-do-dono" })).toBe(false);
  });

  it("token expirado é recusado", async () => {
    const env = { APP_PASSWORD: "senha-do-dono" };
    const vencido = await signSession(env.APP_PASSWORD, -10);
    expect(await requireSession(pedido(vencido), env)).toBe(false);
  });

  it("loginRequired continua dizendo a verdade para a tela de login", () => {
    expect(loginRequired({})).toBe(false);
    expect(loginRequired({ APP_PASSWORD: "x" })).toBe(true);
  });
});

describe("nenhuma chave nasce dentro do pacote do navegador", () => {
  const fonte = (caminho: string) => readFileSync(caminho, "utf-8");

  /** Só o código: um comentário citando o padrão não é o padrão em uso. */
  const semComentarios = (caminho: string) =>
    fonte(caminho)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");

  it("getApiKey NÃO lê variável de build", () => {
    // Variável VITE_ é colada no JavaScript entregue ao navegador: a chave
    // virava parte pública do site, sem sessão que a protegesse.
    expect(semComentarios("src/services/apiKeyService.ts")).not.toContain("import.meta.env");
  });

  it("nenhum serviço do cliente pede chave por VITE_", () => {
    // Acesso por colchete é o perigoso: significa nome de variável vindo de
    // dado, que o verificador de pacote não consegue prever.
    const arquivos = execSync(
      // src/test fica de fora: este próprio arquivo cita o padrão que procura.
      "grep -rl 'import.meta.env\\[' src/ --include=*.ts --include=*.tsx --exclude-dir=test || true",
      { encoding: "utf-8" },
    )
      .trim()
      .split("\n")
      .filter(Boolean)
      .filter((caminho) => semComentarios(caminho).includes("import.meta.env["));
    expect(arquivos, `arquivos lendo env dinamicamente: ${arquivos.join(", ")}`).toEqual([]);
  });

  it("o verificador de pacote existe e está ligado ao build", () => {
    // Um guarda que depende de alguém lembrar de rodar não guarda nada.
    expect(existsSync("scripts/checar-bundle.mjs")).toBe(true);
    const pkg = JSON.parse(fonte("package.json"));
    expect(pkg.scripts.build).toContain("check:bundle");
  });

  it("o .env não é versionado", () => {
    let rastreados = "";
    try {
      rastreados = execSync("git ls-files .env", { encoding: "utf-8", stdio: ["pipe", "pipe", "ignore"] }).trim();
    } catch {
      // Em ambientes sem repositório .git (ex: container ou zip extraído), valida apenas o .gitignore
    }
    expect(rastreados, "o .env voltou a ser versionado").toBe("");
    expect(fonte(".gitignore")).toContain(".env");
  });
});

describe("o token do MCP não anda pela URL", () => {
  const middleware = readFileSync("functions/_middleware.ts", "utf-8");

  it("só é lido da query com MCP_ALLOW_URL_TOKEN ligado explicitamente", () => {
    // Uma URL vai para o log do servidor, para o histórico do navegador e para
    // o Referer. O segredo que abre 84 ferramentas não pode morar lá por padrão.
    expect(middleware).toContain('env.MCP_ALLOW_URL_TOKEN === "true"');
    expect(middleware).not.toMatch(/const token = bearer \|\| url\.searchParams\.get\("token"\)/);
  });
});

describe("a rota das chaves não convida a internet", () => {
  it("sem curinga de CORS", () => {
    // A tela roda no mesmo domínio da função; o curinga só serviria para
    // páginas de terceiros tentarem.
    const texto = readFileSync("functions/api/keys.ts", "utf-8");
    expect(texto).not.toContain('"Access-Control-Allow-Origin": "*"');
  });
});
