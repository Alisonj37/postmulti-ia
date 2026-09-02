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

describe("entrada na biblioteca de mídia", () => {
  // A Pages Function registra o vídeo pronto usando addItems, o mesmo que a
  // biblioteca já usa. Estes testes fixam as duas propriedades de que o
  // registro depende para ser seguro.
  it("URL repetida não entra duas vezes", async () => {
    const { addItems } = await import("../../cf-shared/mediaLibrary");
    const url = "https://app/media/hyperframes/projects/p1/renders/j1/output.mp4";
    const primeiro = addItems([], [{ url, kind: "video", source: "hyperframes" }]);
    const segundo = addItems(primeiro, [{ url, kind: "video", source: "hyperframes" }]);

    expect(primeiro).toHaveLength(1);
    // Nem duas leituras simultâneas do mesmo job duplicariam o vídeo: a marca
    // no registro evita o trabalho, e isto evita o estrago.
    expect(segundo).toHaveLength(1);
    expect(segundo).toBe(primeiro);
  });

  it("guarda a capa junto do vídeo para a biblioteca não usar quadro preto", async () => {
    const { addItems } = await import("../../cf-shared/mediaLibrary");
    const [item] = addItems([], [{
      url: "https://app/media/x/output.mp4",
      kind: "video",
      thumbnailUrl: "https://app/media/x/cover.svg",
    }]);
    expect(item.thumbnailUrl).toBe("https://app/media/x/cover.svg");
  });

  it("o vídeo entra como vídeo, com pasta própria", async () => {
    const { addItems } = await import("../../cf-shared/mediaLibrary");
    const [item] = addItems([], [
      { url: "https://app/media/x/output.mp4", kind: "video", source: "hyperframes", folder: "HyperFrames" },
    ]);
    expect(item.kind).toBe("video");
    expect(item.folder).toBe("HyperFrames");
    expect(item.source).toBe("hyperframes");
  });

  it("declarar storedKey evita uma segunda cópia do mesmo arquivo", async () => {
    // O MP4 já está no bucket quando o job termina. Sem isto, a biblioteca
    // tentaria copiar de si mesma e o acervo guardaria o vídeo duas vezes.
    const { addItems } = await import("../../cf-shared/mediaLibrary");
    const chave = "hyperframes/projects/p1/renders/j1/output.mp4";
    const [item] = addItems([], [
      { url: `https://app/media/${chave}`, kind: "video", storedKey: chave, storedUrl: `https://app/media/${chave}` },
    ]);
    expect(item.storedKey).toBe(chave);
  });
});
