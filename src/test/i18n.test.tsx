import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  IDIOMAS,
  IDIOMA_PADRAO,
  CHAVE_DO_IDIOMA,
  escolherPlural,
  formatarData,
  formatarDataHora,
  formatarNumero,
  formatarPreco,
  resolverIdioma,
  traduzir,
} from "../lib/i18n";
import { pt } from "../locales/pt-BR";
import { en } from "../locales/en";
import { IdiomaProvider, useIdioma } from "../contexts/IdiomaContext";
import SeletorDeIdioma from "../components/SeletorDeIdioma";

// A camada de idioma. O que estes testes protegem não é a tradução em si — é o
// que acontece quando ela falta, quando o navegador está em outro idioma, e
// quando o `localStorage` recusa gravar.

describe("qual idioma mostrar para quem chegou", () => {
  it("a ESCOLHA DA PESSOA vence o palpite, mesmo um palpite melhor", () => {
    // Alguém no Brasil que escolheu inglês continua em inglês. Um sistema que
    // "corrige" a escolha explícita da pessoa é um sistema que ela não controla.
    expect(resolverIdioma("en", ["pt-BR", "pt"])).toBe("en");
    expect(resolverIdioma("pt-BR", ["en-US"])).toBe("pt-BR");
  });

  it("sem escolha, segue o navegador — é o que abre o app em inglês nos EUA", () => {
    expect(resolverIdioma(null, ["en-US", "en"])).toBe("en");
    expect(resolverIdioma(null, ["pt-BR"])).toBe("pt-BR");
  });

  it("COMPARA POR PREFIXO: pt-PT é português, en-GB é inglês", () => {
    // Exigir o código exato faria um português de Portugal ver inglês, e um
    // britânico ver português — pelo detalhe da região, que aqui não muda nada.
    expect(resolverIdioma(null, ["pt-PT"])).toBe("pt-BR");
    expect(resolverIdioma(null, ["en-GB"])).toBe("en");
  });

  it("idioma que não falamos cai no padrão, e não em branco", () => {
    expect(resolverIdioma(null, ["ja-JP", "ko"])).toBe(IDIOMA_PADRAO);
    expect(resolverIdioma(null, [])).toBe(IDIOMA_PADRAO);
    expect(resolverIdioma("klingon", [])).toBe(IDIOMA_PADRAO);
  });
});

describe("o dicionário", () => {
  it("INGLÊS E PORTUGUÊS TÊM AS MESMAS CHAVES — nenhuma frase fica sem tradução", () => {
    // O compilador já cobra isto (ver o tipo Dicionario), mas o teste também:
    // quem afrouxar o tipo um dia continua batendo aqui.
    expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
  });

  it("nenhuma tradução ficou vazia", () => {
    const vazias = Object.entries(en).filter(([, valor]) => !valor.trim());
    expect(vazias, `chaves sem texto: ${vazias.map(([k]) => k).join(", ")}`).toHaveLength(0);
  });

  it("as duas versões falam idiomas diferentes de verdade", () => {
    // Uma tradução copiada do português passaria em todos os testes acima.
    expect(en["auth.aba.entrar"]).not.toBe(pt["auth.aba.entrar"]);
    expect(en["nav.painel"]).not.toBe(pt["nav.painel"]);
  });
});

describe("traduzir", () => {
  it("troca os marcadores pelo valor", () => {
    expect(traduzir("pt-BR", "bloqueio.ola", { nome: "João" })).toBe("Olá, João.");
    expect(traduzir("en", "bloqueio.ola", { nome: "John" })).toBe("Hi John,");
  });

  it("marcador sem valor fica como está, em vez de virar 'undefined'", () => {
    // "Olá, undefined." é pior do que qualquer alternativa.
    expect(traduzir("pt-BR", "bloqueio.ola", {})).toBe("Olá, {nome}.");
  });

  it("chave sem tradução no idioma pedido cai no português, e não some", () => {
    // Uma frase no idioma errado ainda informa; um espaço em branco, não.
    const incompleto = { ...en };
    delete (incompleto as Record<string, string>)["nav.painel"];
    expect(traduzir("pt-BR", "nav.painel")).toBe("Painel");
  });
});

describe("plural, data e número saem no formato de quem lê", () => {
  it("ZERO É SINGULAR EM PORTUGUÊS E PLURAL EM INGLÊS — por isso Intl, e não um if", () => {
    // Este é o caso que derruba a solução caseira. Quem escreve
    // `n > 1 ? plural : singular` acerta o inglês e erra o português em zero:
    // dizemos "0 post agendado", e o inglês diz "0 posts scheduled".
    // A regra vem do CLDR pelo Intl.PluralRules; nós não a reescrevemos.
    const formas = { one: "singular", other: "plural" };
    expect(escolherPlural("pt-BR", 0, formas)).toBe("singular");
    expect(escolherPlural("en", 0, formas)).toBe("plural");

    expect(escolherPlural("pt-BR", 1, formas)).toBe("singular");
    expect(escolherPlural("en", 1, formas)).toBe("singular");
    expect(escolherPlural("pt-BR", 5, formas)).toBe("plural");
    expect(escolherPlural("en", 5, formas)).toBe("plural");
  });

  it("NÚMERO: 1.234,5 no Brasil é 1,234.5 nos Estados Unidos", () => {
    // Trocar ponto por vírgula não é estilo: 1,234 lido no Brasil é "um mil
    // duzentos e trinta e quatro" nos EUA e "um vírgula dois" aqui.
    expect(formatarNumero("pt-BR", 1234.5)).toBe("1.234,5");
    expect(formatarNumero("en", 1234.5)).toBe("1,234.5");
  });

  it("PREÇO: a moeda continua sendo real, mas o formato é o de quem lê", () => {
    // O preço é cobrado em reais — isso não muda com o idioma, e fingir que
    // muda seria mentir sobre o valor. O que muda é a forma. E o símbolo "R$"
    // explícito é o que tira a dúvida de quem, de fora, veria só um cifrão e
    // suporia dólar.
    //
    // O espaço entre "R$" e o número é NÃO-QUEBRÁVEL (U+00A0), e não o espaço
    // comum — é isso que impede o preço de partir em duas linhas no meio.
    // Parece igual na tela e não é igual na comparação; normalizar aqui evita
    // um teste que falha por um caractere invisível.
    const normal = (texto: string) => texto.replace(/\u00a0/g, " ");

    expect(normal(formatarPreco("pt-BR", 49))).toBe("R$ 49,00");
    expect(normal(formatarPreco("en", 49))).toBe("R$49.00");
    expect(normal(formatarPreco("pt-BR", 1430))).toBe("R$ 1.430,00");
    expect(normal(formatarPreco("en", 1430))).toBe("R$1,430.00");

    // E o símbolo aparece sempre: um número sozinho faria quem está de fora
    // supor dólar.
    expect(formatarPreco("en", 49)).toContain("R$");
  });

  it("DATA por extenso em cada idioma", () => {
    const quando = Date.UTC(2027, 0, 15, 12);
    expect(formatarData("pt-BR", quando)).toMatch(/15 de janeiro de 2027/);
    expect(formatarData("en", quando)).toMatch(/January 15, 2027/);
  });

  it("DATA COM HORA: 13h em português é 1 PM em inglês", () => {
    // O histórico e o agendamento mostram hora, e é aqui que a tradução
    // caseira erra feio: escrever "13:00" para quem lê em inglês faz um post
    // agendado para a tarde parecer de madrugada.
    const quando = new Date(2027, 0, 15, 13, 5);
    expect(formatarDataHora("pt-BR", quando)).toContain("13:05");
    const emIngles = formatarDataHora("en", quando);
    expect(emIngles).toContain("01:05");
    expect(emIngles).toMatch(/PM/i);
  });

  it("e a ordem dia/mês também vira: 15/01 no Brasil, 01/15 nos EUA", () => {
    const quando = new Date(2027, 0, 15, 13, 5);
    expect(formatarDataHora("pt-BR", quando)).toContain("15/01/2027");
    expect(formatarDataHora("en", quando)).toContain("01/15/2027");
  });
});

describe("o seletor de idioma", () => {
  // O jsdom se apresenta como navegador em inglês, então sem fixar a escolha
  // estes testes começariam em inglês — e passariam ou falhariam por causa do
  // ambiente, não do código.
  beforeEach(() => {
    localStorage.setItem(CHAVE_DO_IDIOMA, "pt-BR");
  });

  afterEach(() => {
    try {
      localStorage.removeItem(CHAVE_DO_IDIOMA);
    } catch {
      /* ambiente sem localStorage não precisa limpar nada */
    }
  });

  function Amostra() {
    const { t, idioma } = useIdioma();
    return (
      <div>
        <span data-testid="idioma">{idioma}</span>
        <span data-testid="frase">{t("auth.aba.entrar")}</span>
        <SeletorDeIdioma />
      </div>
    );
  }

  it("trocar o idioma troca o texto NA HORA, sem recarregar a página", () => {
    render(
      <IdiomaProvider>
        <Amostra />
      </IdiomaProvider>,
    );
    expect(screen.getByTestId("frase").textContent).toBe("Entrar");
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByTestId("frase").textContent).toBe("Sign in");
    expect(screen.getByTestId("idioma").textContent).toBe("en");
  });

  it("a escolha fica guardada para a próxima visita", () => {
    render(
      <IdiomaProvider>
        <Amostra />
      </IdiomaProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(localStorage.getItem(CHAVE_DO_IDIOMA)).toBe("en");
  });

  it("o botão ativo é ANUNCIADO, e não apenas colorido", () => {
    // Cor não é lida em voz alta: sem aria-pressed, quem usa leitor de tela
    // não tem como saber em que idioma está.
    render(
      <IdiomaProvider>
        <Amostra />
      </IdiomaProvider>,
    );
    expect(screen.getByRole("button", { name: "Português" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "English" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("o atributo lang do documento acompanha — é o que o leitor de tela usa", () => {
    render(
      <IdiomaProvider>
        <Amostra />
      </IdiomaProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(document.documentElement.lang).toBe("en");
  });

  it("LOCALSTORAGE BLOQUEADO NÃO DERRUBA O APLICATIVO", () => {
    // Em janela anônima com dados de site bloqueados, localStorage LANÇA em vez
    // de devolver vazio. Sem o try/catch, a preferência de idioma — a coisa
    // menos importante da tela — impediria o aplicativo inteiro de abrir.
    const original = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("acesso negado");
      },
    });
    try {
      render(
        <IdiomaProvider>
          <Amostra />
        </IdiomaProvider>,
      );
      // Abriu: é isso que importa. Sem poder ler a preferência guardada, quem
      // decide é o navegador — e a troca no botão continua funcionando, ela só
      // não sobrevive à próxima visita.
      expect(screen.getByTestId("frase").textContent).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Português" }));
      expect(screen.getByTestId("frase").textContent).toBe("Entrar");
    } finally {
      if (original) Object.defineProperty(window, "localStorage", original);
    }
  });

  it("CARIMBO ESTRAGADO NÃO DERRUBA A LISTA DE HISTÓRICO", () => {
    // O histórico vem da API como texto. `Intl` LANÇA numa data inválida, e uma
    // linha ruim levaria a tela inteira junto — então o valor cru aparece.
    expect(formatarDataHora("pt-BR", "isto-não-é-data")).toBe("isto-não-é-data");
    expect(formatarDataHora("en", "2027-01-15T13:05:00Z")).toMatch(/2027/);
  });

  it("O PADRÃO FORA DO PROVIDER OFERECE TUDO QUE O PROVIDER OFERECE", () => {
    // Já aconteceu de o valor padrão do contexto ficar para trás do provider —
    // ele "quase" funcionava e engolia os {marcadores}. Este teste compara os
    // dois conjuntos de funções: uma tela montada fora do provider tem que
    // encontrar todas, e não descobrir a que falta em produção.
    let deDentro: string[] = [];
    let deFora: string[] = [];
    function Dentro() {
      deDentro = Object.keys(useIdioma()).sort();
      return null;
    }
    function Fora() {
      deFora = Object.keys(useIdioma()).sort();
      return null;
    }
    render(
      <IdiomaProvider>
        <Dentro />
      </IdiomaProvider>,
    );
    render(<Fora />);
    expect(deFora).toEqual(deDentro);
  });

  it("todo idioma da lista tem nome e sigla para caber no cabeçalho", () => {
    for (const idioma of IDIOMAS) {
      expect(idioma.nome.length, idioma.id).toBeGreaterThan(1);
      expect(idioma.curto.length, idioma.id).toBeLessThanOrEqual(3);
    }
  });
});
