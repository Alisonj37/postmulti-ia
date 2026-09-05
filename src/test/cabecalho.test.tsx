import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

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
    expect(cabecalho).toContain('className="badge badge-info hidden lg:inline-flex');
    expect(cabecalho).not.toContain('badge badge-info hidden sm:inline-flex');
  });
});
