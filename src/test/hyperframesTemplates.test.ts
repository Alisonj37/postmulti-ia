import { describe, it, expect } from "vitest";
import { TEMPLATES, buildComposition, escapeHtml, imagemSegura } from "../../cf-shared/hyperframesTemplates";

const base = { title: "Título", width: 1080, height: 1920, durationSeconds: 5 };

describe("escapeHtml", () => {
  it("texto do usuário não vira marcação", () => {
    // A composição é HTML aberto num Chrome de verdade dentro da nossa
    // infraestrutura. Texto cru ali é execução de código, não formatação.
    expect(escapeHtml('<script>alert(1)</script>')).not.toContain("<script>");
    expect(escapeHtml('" onerror="x')).not.toContain('" onerror="');
  });

  it("preserva o texto legível", () => {
    expect(escapeHtml("Preço & qualidade")).toBe("Preço &amp; qualidade");
  });
});

describe("imagemSegura", () => {
  it("aceita http e https", () => {
    expect(imagemSegura("https://exemplo.com/a.jpg")).toBe("https://exemplo.com/a.jpg");
    expect(imagemSegura("http://exemplo.com/a.jpg")).toBe("http://exemplo.com/a.jpg");
  });

  it("BLOQUEIA endereço interno — o renderer é um navegador dentro da nossa rede", () => {
    // Uma URL apontando para dentro alcançaria serviço que composição nenhuma
    // deveria enxergar. É a proteção contra SSRF que o plano exige.
    for (const u of [
      "http://localhost/x",
      "http://127.0.0.1/x",
      "http://169.254.169.254/latest/meta-data",
      "http://10.0.0.5/x",
      "http://192.168.1.1/x",
      "http://172.16.0.1/x",
      "http://coisa.internal/x",
      "http://maquina.local/x",
    ]) {
      expect(imagemSegura(u), u).toBeNull();
    }
  });

  it("bloqueia file:// e outros esquemas — leriam o disco do container", () => {
    expect(imagemSegura("file:///etc/passwd")).toBeNull();
    expect(imagemSegura("data:text/html,<script>x</script>")).toBeNull();
  });

  it("URL inválida ou ausente não quebra a composição", () => {
    expect(imagemSegura("nao é url")).toBeNull();
    expect(imagemSegura(undefined)).toBeNull();
  });
});

describe("buildComposition", () => {
  it("as três declarações de tamanho concordam", () => {
    // viewport, CSS do body e data-width/height precisam bater: divergir faz o
    // motor capturar num tamanho e o navegador desenhar noutro, e o vídeo sai
    // cortado sem pista da causa.
    const html = buildComposition("news-vertical-v1", { ...base, width: 1080, height: 1350 });
    expect(html).toContain('content="width=1080, height=1350"');
    expect(html).toContain("width: 1080px; height: 1350px");
    expect(html).toContain('data-width="1080"');
    expect(html).toContain('data-height="1350"');
  });

  it("sempre traz data-no-timeline — sem ele todo render espera 45s à toa", () => {
    expect(buildComposition("short-video-v1", base)).toContain("data-no-timeline");
  });

  it("não carrega NADA de fora além da imagem escolhida", () => {
    // Biblioteca por CDN foi o que quebrou o primeiro smoke test: sem rede, a
    // animação some e o check acusa timeline parada.
    const html = buildComposition("news-vertical-v1", base);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("cdn.");
  });

  it("injeção no título não escapa para a marcação", () => {
    const html = buildComposition("news-vertical-v1", {
      ...base,
      title: '</div><script>fetch("http://mau.com")</script>',
    });
    expect(html).not.toContain("<script>");
  });

  it("imagem interna é descartada, e a composição continua válida", () => {
    const html = buildComposition("news-vertical-v1", { ...base, imageUrl: "http://169.254.169.254/x" });
    expect(html).not.toContain("169.254");
    expect(html).toContain("radial-gradient"); // caiu no fundo padrão
  });

  it("campos opcionais ausentes não deixam bloco vazio na tela", () => {
    const html = buildComposition("short-video-v1", base);
    expect(html).not.toContain('id="hf-sub"');
    expect(html).not.toContain('id="hf-cta"');
    expect(html).not.toContain('id="hf-marca"');
  });

  it("a duração pedida chega no raiz e nos clipes", () => {
    const html = buildComposition("news-vertical-v1", { ...base, durationSeconds: 8 });
    expect(html).toContain('data-duration="8"');
  });
});

describe("TEMPLATES", () => {
  it("todo id carrega a versão no nome", () => {
    // Um projeto renderizado hoje precisa render o mesmo vídeo amanhã: mudança
    // incompatível vira v2, e o v1 fica como está.
    for (const t of TEMPLATES) expect(t.id, t.id).toMatch(/-v\d+$/);
  });

  it("começa com os quatro do plano, não com vinte", () => {
    expect(TEMPLATES).toHaveLength(4);
  });
});
