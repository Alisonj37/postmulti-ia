import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { pt } from "../locales/pt-BR";
import { en } from "../locales/en";

// O cabeçalho tem 60px de altura FIXA. Qualquer coisa que quebre linha ali
// dentro empurra o resto para fora da tela — foi o que aconteceu no celular.

describe("o cabeçalho não quebra em telas estreitas", () => {
  const fonte = readFileSync("src/components/AppLayout.tsx", "utf-8");
  const cabecalho = fonte.slice(fonte.indexOf("<header"), fonte.indexOf("</header>"));

  it("o nome do aplicativo não embrulha em duas linhas", () => {
    // O <span> do título precisa das duas: nowrap para não partir, truncate
    // para cortar com reticências quando a tela é estreita demais.
    expect(cabecalho).toContain("tracking-tight whitespace-nowrap truncate");
  });

  it("o bloco do nome pode encolher, e o ícone não", () => {
    // Sem min-w-0 o texto não encolhe e empurra o resto para fora.
    expect(cabecalho).toContain("min-w-0");
    expect(cabecalho).toContain("w-8 h-8 shrink-0");
  });

  it("O SELO SÓ APARECE QUANDO SOBRA ESPAÇO", () => {
    // Entre 640px e 767px cabiam menu, seletor de perfis, selo e avatar ao
    // mesmo tempo — e não cabiam.
    //
    // A classe virou dinâmica quando o selo passou a avisar sobre o limite
    // estourado, então o que se cobra é o COMPORTAMENTO, e não a string: some
    // abaixo de `lg`, e não reaparece em `sm` nem em `md`.
    expect(cabecalho).toMatch(/badge[^"`]*hidden lg:inline-flex/);
    expect(cabecalho).not.toMatch(/badge[^"`]*hidden (sm|md):inline-flex/);
  });

  it("O SELO NÃO INVENTA PLANO NENHUM", () => {
    // Ele já foi o texto fixo "Pro · 450 posts", que todo cliente via — inclusive
    // quem estava no gratuito. Um selo que mente é pior que selo nenhum: faz a
    // pessoa confiar num número inventado até esbarrar na trava.
    // `cabecalho` é só o trecho do <header>; o selo é montado acima dele, no
    // corpo do componente — por isso este confere o arquivo inteiro.
    expect(fonte, "o selo voltou a ser texto fixo").not.toContain("450 posts");
    expect(fonte).toContain("montarSelo(estadoDaConta.limites, estadoDaConta.uso");
  });
});

// ============================================================================
// A porta de serviço do dono.
//
// Com o regime de contas ligado, a tela de login passou a pedir e-mail e senha
// — e a entrada antiga, pela senha do aplicativo, sumiu. Isso criou uma
// armadilha real: se PMIA_DONO_EMAIL não bate com o e-mail cadastrado, o dono
// vira um cliente aguardando liberação e não sobra porta nenhuma para ele
// entrar no próprio painel e se liberar.
// ============================================================================

describe("o dono nunca fica trancado do lado de fora", () => {
  const fonte = readFileSync("src/pages/Auth.tsx", "utf-8");

  it("existe o modo 'dono', que entra pela senha do aplicativo", () => {
    expect(fonte).toContain('"entrar" | "criar" | "dono"');
  });

  it("a porta só aparece no regime de contas, e leva ao login antigo", () => {
    // Fora do regime de contas a tela JÁ é a da senha: o atalho seria ruído.
    //
    // A frase saiu do componente e foi para o dicionário quando o aplicativo
    // passou a falar dois idiomas — então o teste confere as duas pontas: que
    // a tela usa a chave, e que a chave tem texto nos DOIS idiomas. A porta de
    // serviço em branco seria pior do que porta nenhuma.
    expect(fonte).toContain('auth.porta.entrar');
    expect(pt["auth.porta.entrar"]).toContain("Sou o dono");
    expect(en["auth.porta.entrar"].trim().length).toBeGreaterThan(0);
    expect(fonte).toContain('contas && modo !== "dono" ? enviarConta : handleSubmit');
  });

  it("no modo dono a tela não pede e-mail de conta", () => {
    expect(fonte).toContain('{contas && modo !== "dono" && (');
  });
});
