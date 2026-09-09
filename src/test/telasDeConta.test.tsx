import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render as renderCru, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";
import AcessoBloqueado from "../components/AcessoBloqueado";
import { podeUsar, precisaCriarConta, type EstadoDaConta } from "../hooks/useConta";
import { lerMinhaConta, emData } from "../lib/contasClient";

// A parte visível do regime de contas. O que estes testes guardam é que a
// pessoa bloqueada NUNCA fique olhando para uma tela sem explicação — foi por
// isso que o servidor passou a devolver o motivo em vez de um erro seco.

// A tela de bloqueio agora tem um link para os planos — ela precisa do Router.
const render = (ui: ReactElement) => renderCru(<MemoryRouter>{ui}</MemoryRouter>);

const base: EstadoDaConta = {
  contas: true,
  conta: null,
  dono: false,
  veredito: null,
  carregando: false,
  recarregar: async () => {},
};

describe("podeUsar", () => {
  it("fora do regime de contas, sempre pode — é a instalação de dono único", () => {
    expect(podeUsar({ ...base, contas: false })).toBe(true);
  });

  it("ENQUANTO CARREGA, pode: a tela não pisca aviso de bloqueio", () => {
    // Sem isto, toda abertura mostraria "plano venceu" por um instante antes de
    // a resposta chegar — e o cliente ativo levaria um susto por dia.
    expect(podeUsar({ ...base, carregando: true })).toBe(true);
  });

  it("veredito bloqueado tranca; veredito liberado passa", () => {
    const bloqueado = { liberado: false, motivo: "vencida" as const, texto: "Seu plano venceu." };
    expect(podeUsar({ ...base, veredito: bloqueado })).toBe(false);
    expect(podeUsar({ ...base, veredito: { liberado: true, motivo: "ativa", texto: "ok" } })).toBe(true);
  });
});

describe("a tela de acesso bloqueado", () => {
  const props = {
    nome: "João",
    aoRecarregar: vi.fn(),
    aoSair: vi.fn(),
  };

  beforeEach(() => {
    props.aoRecarregar.mockClear();
    props.aoSair.mockClear();
  });

  it("PLANO VENCIDO OFERECE COMO PAGAR — uma tela sem saída é um beco", () => {
    // Este teste existe por um defeito real: a rota de pagamento foi aberta no
    // servidor, mas esta tela substitui TODAS as rotas quando a conta está
    // bloqueada. Sem um caminho aqui, o cliente com plano vencido lia "renove"
    // e não tinha por onde. Sair do produto para procurar o suporte é onde boa
    // parte não volta.
    render(
      <AcessoBloqueado {...props} veredito={{ liberado: false, motivo: "vencida", texto: "Seu plano venceu." }} />,
    );
    const link = screen.getByRole("link", { name: /Renovar meu plano/i });
    expect(link.getAttribute("href")).toBe("/planos");
  });

  it("quem ainda nem foi liberado também consegue chegar nos planos", () => {
    render(
      <AcessoBloqueado {...props} veredito={{ liberado: false, motivo: "aguardando-liberacao", texto: "Aguardando." }} />,
    );
    expect(screen.getByRole("link", { name: /Ver planos e pagar/i }).getAttribute("href")).toBe("/planos");
  });

  it("CONTA SUSPENSA NÃO GANHA BOTÃO DE PAGAR — pagar não destrava suspensão", () => {
    // Suspensa é o dono travando por algum motivo (atraso, abuso). Oferecer
    // pagamento ali faria a pessoa gastar dinheiro sem destravar nada.
    render(
      <AcessoBloqueado {...props} veredito={{ liberado: false, motivo: "suspensa", texto: "Conta suspensa." }} />,
    );
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("aguardando liberação: diz que está quase pronto, e não que deu erro", () => {
    render(
      <AcessoBloqueado
        {...props}
        veredito={{ liberado: false, motivo: "aguardando-liberacao", texto: "Sua conta foi criada e está aguardando a liberação do acesso." }}
      />,
    );
    expect(screen.getByText(/quase pronta/i)).toBeTruthy();
    expect(screen.getByText(/aguardando a liberação/i)).toBeTruthy();
    expect(screen.getByText(/Olá, João/)).toBeTruthy();
  });

  it("plano vencido: mostra a data e avisa que os dados continuam guardados", () => {
    // "Vou perder tudo?" é a primeira pergunta de quem vê a tela. Responder
    // antes de ser perguntado é o que impede o cliente de sumir.
    render(
      <AcessoBloqueado
        {...props}
        expiraEm={1_800_000_000}
        veredito={{ liberado: false, motivo: "vencida", texto: "Seu plano venceu. Renove para voltar a usar." }}
      />,
    );
    // O título e o texto do veredito dizem a mesma coisa de propósito: um é
    // manchete, o outro é a frase que o servidor mandou.
    expect(screen.getByRole("heading", { name: /Seu plano venceu/i })).toBeTruthy();
    expect(screen.getByText(/continuam guardados/i)).toBeTruthy();
    expect(screen.getByText(new RegExp(emData(1_800_000_000)))).toBeTruthy();
  });

  it("suspensa: mostra o texto que o dono escreveu, e não um genérico", () => {
    // A nota do dono vem em `observacao`, e NÃO no `texto`: o texto é a frase
    // padrão do servidor, sempre em português, e a tela escreve a sua própria
    // versão dela no idioma de quem lê. A nota é a única frase desta tela que
    // uma pessoa escreveu — ela aparece exatamente como foi escrita.
    render(
      <AcessoBloqueado
        {...props}
        veredito={{
          liberado: false,
          motivo: "suspensa",
          texto: "Pagamento não identificado.",
          observacao: "Pagamento não identificado.",
        }}
      />,
    );
    expect(screen.getByText("Pagamento não identificado.")).toBeTruthy();
  });

  it("SEM nota do dono, a tela ainda explica o que houve", () => {
    // Suspender sem escrever nada é o caminho mais comum. Antes de existir a
    // frase própria da tela, este caso mostrava o que o servidor mandasse.
    render(<AcessoBloqueado {...props} veredito={{ liberado: false, motivo: "suspensa", texto: "" }} />);
    expect(screen.getByRole("heading", { name: /suspensa/i })).toBeTruthy();
    expect(screen.getByText(/Sua conta está suspensa/i)).toBeTruthy();
  });

  it('"JÁ PAGUEI, CONFERIR" recarrega — sem ele a pessoa não sabe que precisa', async () => {
    // Quando o dono libera, nada avisa a tela do cliente.
    render(<AcessoBloqueado {...props} veredito={{ liberado: false, motivo: "aguardando-liberacao", texto: "Aguardando." }} />);
    fireEvent.click(screen.getByRole("button", { name: /conferir/i }));
    expect(props.aoRecarregar).toHaveBeenCalledOnce();
  });

  it("dá saída: tem como sair da conta", async () => {
    render(<AcessoBloqueado {...props} veredito={{ liberado: false, motivo: "suspensa", texto: "Suspensa." }} />);
    fireEvent.click(screen.getByRole("button", { name: /sair/i }));
    expect(props.aoSair).toHaveBeenCalledOnce();
  });
});

describe("lerMinhaConta", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("401 é 'ainda não entrou', e não erro", async () => {
    globalThis.fetch = vi.fn(async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    expect(await lerMinhaConta()).toMatchObject({ contas: false, conta: null });
  });

  it("BACKEND FORA DO AR NÃO VIRA CADEADO", async () => {
    // Em desenvolvimento local não há Cloudflare nenhum; se a falha virasse
    // bloqueio, o aplicativo não abriria na máquina de quem o escreve.
    globalThis.fetch = vi.fn(async () => {
      throw new Error("sem rede");
    }) as unknown as typeof fetch;
    const estado = await lerMinhaConta();
    expect(estado.contas).toBe(false);
    expect(podeUsar({ ...base, ...estado })).toBe(true);
  });

  it("com contas ligadas, devolve o veredito para a tela decidir", async () => {
    globalThis.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            contas: true,
            dono: false,
            conta: { id: "c1", nome: "João", email: "j@x.com", estado: "aguardando", criadaEm: 1 },
            veredito: { liberado: false, motivo: "aguardando-liberacao", texto: "Aguardando." },
          }),
          { status: 200 },
        ),
    ) as unknown as typeof fetch;
    const estado = await lerMinhaConta();
    expect(estado.veredito?.liberado).toBe(false);
    expect(podeUsar({ ...base, ...estado })).toBe(false);
  });
});

describe("emData", () => {
  it("mostra data que uma pessoa lê", () => {
    expect(emData(1_800_000_000)).toMatch(/de \w+ de \d{4}/);
  });

  it("sem data, não inventa", () => {
    expect(emData(undefined)).toBe("—");
  });
});

describe("o dono no dia em que o regime de contas é ligado", () => {
  it("PRECISA CRIAR CONTA: entrou pela senha antiga, e essa sessão não é de conta nenhuma", () => {
    // Sem isto, a tela de login o manda para o painel por já estar autenticado
    // — e ele nunca chega no "Criar conta", que é o passo que faz as chaves e
    // os perfis antigos passarem a ser da conta dele.
    expect(precisaCriarConta({ ...base, contas: true, conta: null })).toBe(true);
  });

  it("quem já tem conta não é mandado criar outra", () => {
    const conta = { id: "c1", email: "j@x.com", nome: "João", criadaEm: 1, estado: "ativa" as const };
    expect(precisaCriarConta({ ...base, contas: true, conta })).toBe(false);
  });

  it("fora do regime de contas, ninguém precisa criar nada", () => {
    // A instalação de dono único não tem conta, e nem deve pedir uma.
    expect(precisaCriarConta({ ...base, contas: false, conta: null })).toBe(false);
  });

  it("enquanto carrega, não decide — senão a tela pisca o convite errado", () => {
    expect(precisaCriarConta({ ...base, contas: true, conta: null, carregando: true })).toBe(false);
  });
});
