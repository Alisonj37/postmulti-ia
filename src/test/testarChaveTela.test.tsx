import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { podeTestar } from "../../cf-shared/testarChave";

// O botão de testar, visto de fora. O que se protege aqui é a LIGAÇÃO: o
// módulo decidir certo não serve de nada se a tela não usar essa decisão — foi
// exatamente o erro do pagamento, em que a rota foi aberta e não havia caminho
// até ela.

const tela = readFileSync("src/pages/Settings.tsx", "utf-8");
const rota = readFileSync("functions/api/testar-chave.ts", "utf-8");

describe("a tela usa a decisão do módulo", () => {
  it("O BOTÃO SÓ APARECE ONDE dá para testar", () => {
    // Sem isto, a tela ofereceria testar tudo e a rota devolveria
    // "não testável" — um botão que nunca responde nada.
    expect(tela).toContain("podeTestar(cfg.apiKeyName)");
  });

  it("e só depois da chave estar salva", () => {
    // Testar antes de salvar leria um campo vazio no KV.
    expect(tela).toContain("hasSaved && podeTestar(cfg.apiKeyName)");
  });

  it("A TELA NÃO MANDA A CHAVE — manda o nome do campo", () => {
    // O navegador só enxerga a versão mascarada, e mandar a chave de volta ao
    // servidor num teste exporia em trânsito algo que hoje nunca sai do KV.
    expect(tela).toContain('nome: cfg.apiKeyName');
    expect(tela).not.toContain("valor: savedKeys");
  });
});

describe("a rota", () => {
  it("exige sessão", () => {
    expect(rota).toContain("identificar(request, env)");
    expect(rota).toContain("401");
  });

  it("USA O KV ESCOPADO — uma conta não testa a chave de outra", () => {
    expect(rota).toContain("kvDoPedido(env, identidade)");
  });

  it("confere a lista de testáveis TAMBÉM no servidor", () => {
    // A tela já esconde o botão, mas um nome qualquer no corpo faria a rota
    // buscar uma chave que não existe e devolver um resultado sem sentido.
    expect(rota).toContain("podeTestar(nome)");
  });
});

describe("a lista de testáveis é conservadora", () => {
  it("cobre os serviços de IA que mais quebram", () => {
    expect(podeTestar("openai")).toBe(true);
    expect(podeTestar("openrouter")).toBe(true);
  });

  it("e a Meta, que é a configuração mais trabalhosa do aplicativo", () => {
    expect(podeTestar("meta_app_id")).toBe(true);
    expect(podeTestar("meta_app_secret")).toBe(true);
  });

  it("TODO SERVIÇO TESTÁVEL TEM MENSAGEM PARA CADA DESFECHO", () => {
    // Um desfecho sem texto viraria um botão que pisca e não diz nada.
    const dicionario = readFileSync("src/locales/pt-BR.ts", "utf-8");
    for (const chave of [
      "apis.testeOk",
      "apis.testeRecusada",
      "apis.testeForaDoAr",
      "apis.testeDemorou",
      "apis.testeSemChave",
      "apis.testeSemChaveMeta",
      "apis.testeFalhou",
    ]) {
      expect(dicionario, `falta ${chave}`).toContain(`"${chave}"`);
    }
  });
});
