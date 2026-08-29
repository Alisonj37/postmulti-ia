import { describe, it, expect } from "vitest";
import {
  FORMATOS,
  applyEdit,
  emAndamento,
  hyperframesEnabled,
  newProject,
  renderIdentity,
  summarizeProject,
} from "../../cf-shared/hyperframes";

describe("hyperframesEnabled", () => {
  it("DESLIGADO é o padrão — ausente, vazio ou lixo não ligam o módulo", () => {
    // Um módulo novo que sobe ligado transforma o primeiro erro dele em erro
    // do aplicativo inteiro.
    for (const v of [undefined, "", "  ", "0", "sim", "yes", "1", "enabled"]) {
      expect(hyperframesEnabled(v), String(v)).toBe(false);
    }
  });

  it("só a palavra true liga", () => {
    expect(hyperframesEnabled("true")).toBe(true);
    expect(hyperframesEnabled("TRUE")).toBe(true);
    expect(hyperframesEnabled(" true ")).toBe(true);
  });
});

describe("newProject", () => {
  it("o formato define as dimensões — elas não são digitadas à mão", () => {
    // Composição e registro do job precisam das MESMAS medidas; se divergirem,
    // o vídeo sai de um tamanho e o registro diz outro.
    const p = newProject("p1", { aspectRatio: "16:9" });
    expect(p.width).toBe(FORMATOS["16:9"].width);
    expect(p.height).toBe(FORMATOS["16:9"].height);
  });

  it("formato inválido cai no vertical, que é o mais usado", () => {
    const p = newProject("p1", { aspectRatio: "3:2" as never });
    expect(p.aspectRatio).toBe("9:16");
    expect(p.width).toBe(1080);
    expect(p.height).toBe(1920);
  });

  it("fps fora da faixa aceita pelo renderer vira o padrão", () => {
    expect(newProject("p", { fps: 0 }).fps).toBe(30);
    expect(newProject("p", { fps: 999 }).fps).toBe(30);
    expect(newProject("p", { fps: 24 }).fps).toBe(24);
  });

  it("nasce na versão 1", () => {
    expect(newProject("p", {}).compositionVersion).toBe(1);
  });
});

describe("applyEdit", () => {
  const base = newProject("p1", { html: "<html>a</html>", title: "Antigo" }, 1000);

  it("renomear NÃO invalida um render pronto", () => {
    // O vídeo continua o mesmo; subir versão por causa de um título mandaria
    // renderizar tudo de novo à toa.
    const r = applyEdit(base, { title: "Novo" }, 2000);
    expect(r.title).toBe("Novo");
    expect(r.compositionVersion).toBe(base.compositionVersion);
  });

  it("mexer no HTML sobe a versão — aí é outro vídeo", () => {
    const r = applyEdit(base, { html: "<html>b</html>" }, 2000);
    expect(r.compositionVersion).toBe(base.compositionVersion + 1);
  });

  it("trocar o formato sobe a versão E recalcula as dimensões", () => {
    const r = applyEdit(base, { aspectRatio: "1:1" }, 2000);
    expect(r.width).toBe(1080);
    expect(r.height).toBe(1080);
    expect(r.compositionVersion).toBe(2);
  });

  it("salvar o mesmo conteúdo não sobe versão", () => {
    // Salvar sem mudar nada é comum numa tela de edição, e não pode custar
    // uma renderização nova.
    const r = applyEdit(base, { html: base.html, title: base.title }, 2000);
    expect(r.compositionVersion).toBe(base.compositionVersion);
  });

  it("fps fora da faixa é ignorado em vez de corromper o projeto", () => {
    const r = applyEdit(base, { fps: 500 }, 2000);
    expect(r.fps).toBe(base.fps);
    expect(r.compositionVersion).toBe(base.compositionVersion);
  });
});

describe("renderIdentity", () => {
  const ajustes = { quality: "standard" as const, fps: 30, width: 1080, height: 1920 };

  it("mesmo projeto, mesma versão e mesmos ajustes = MESMO trabalho", async () => {
    // É isto que impede que clicar duas vezes em Renderizar gaste o container
    // duas vezes.
    const a = await renderIdentity("p1", 3, ajustes);
    const b = await renderIdentity("p1", 3, ajustes);
    expect(a).toBe(b);
  });

  it("editar o projeto produz outra identidade", async () => {
    const a = await renderIdentity("p1", 3, ajustes);
    const b = await renderIdentity("p1", 4, ajustes);
    expect(a).not.toBe(b);
  });

  it("rascunho e final são trabalhos diferentes", async () => {
    const a = await renderIdentity("p1", 3, ajustes);
    const b = await renderIdentity("p1", 3, { ...ajustes, quality: "draft" });
    expect(a).not.toBe(b);
  });

  it("projetos diferentes nunca colidem", async () => {
    const a = await renderIdentity("p1", 1, ajustes);
    const b = await renderIdentity("p2", 1, ajustes);
    expect(a).not.toBe(b);
  });

  it("mudar resolução muda a identidade", async () => {
    const a = await renderIdentity("p1", 1, ajustes);
    const b = await renderIdentity("p1", 1, { ...ajustes, width: 1920, height: 1080 });
    expect(a).not.toBe(b);
  });
});

describe("emAndamento", () => {
  it("reconhece os estados vivos, para não duplicar um render em curso", () => {
    for (const s of ["queued", "preparing", "rendering", "uploading"] as const) {
      expect(emAndamento(s), s).toBe(true);
    }
  });

  it("terminado não segura um pedido novo", () => {
    // Renderizar de novo depois de pronto, falhado ou cancelado é legítimo —
    // é o botão "gerar outra vez".
    for (const s of ["completed", "failed", "cancelled", "draft"] as const) {
      expect(emAndamento(s), s).toBe(false);
    }
  });
});

describe("summarizeProject", () => {
  it("o resumo não carrega o HTML, que é o volume da listagem", () => {
    const p = newProject("p1", { html: "x".repeat(50_000) });
    expect(JSON.stringify(summarizeProject(p)).length).toBeLessThan(300);
  });
});
