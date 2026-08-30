import { describe, it, expect } from "vitest";
import {
  MOTION_EFFECTS,
  SCENE_LAYOUTS,
  TEMPLATES,
  TRANSITIONS,
  assetResolutionWarning,
  buildAdaptiveTimeline,
  buildComposition,
  escapeHtml,
  imagemSegura,
} from "../../cf-shared/hyperframesTemplates";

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

  it("bloqueia loopback e redes locais IPv6", () => {
    for (const u of ["http://[::1]/x", "http://[fc00::1]/x", "http://[fe80::1]/x"]) {
      expect(imagemSegura(u), u).toBeNull();
    }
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

  it("gera três cenas reais para 10 segundos", () => {
    const html = buildComposition("news-vertical-v1", { ...base, durationSeconds: 10, subtitle: "Contexto", cta: "Saiba mais" });
    expect(html).toContain('data-scene-count="3"');
    expect(html).toContain('data-scene-role="hook"');
    expect(html).toContain('data-scene-logical-start="2.5"');
    expect(html).toContain('data-scene-logical-start="7"');
    expect(html).toContain("hfZoomSlow");
  });

  it.each([10, 15, 30, 60])("adapta a timeline a %ss sem alterar a duração total", (duration) => {
    const timeline = buildAdaptiveTimeline(duration);
    expect(timeline).toHaveLength(3);
    expect(timeline[0].logicalStart).toBe(0);
    expect(timeline[2].logicalEnd).toBe(duration);
    expect(timeline[1].logicalStart).toBeCloseTo(duration * 0.25, 3);
    expect(timeline[2].logicalStart).toBeCloseTo(duration * 0.7, 3);
    expect(timeline[1].start).toBeLessThan(timeline[1].logicalStart); // sobreposição curta para crossfade
  });

  it.each([
    [15, 4],
    [30, 6],
    [60, 10],
  ])("acompanha %ss com %s fotos/cenas distintas", (duration, count) => {
    const scenes = Array.from({ length: count }, (_, index) => ({
      headline: `Cena ${index + 1}`,
      mediaUrl: `https://cdn.example.com/foto-${index + 1}.jpg`,
      mediaType: "image" as const,
    }));
    const html = buildComposition("short-video-v1", { ...base, durationSeconds: duration, scenes });
    expect(html).toContain(`data-scene-count="${count}"`);
    expect(html).toContain(`data-duration="${duration}"`);
    for (let index = 0; index < count; index++) {
      expect(html).toContain(`foto-${index + 1}.jpg`);
    }
  });

  it("inclui narração, música, vídeo, logo e captions sem misturar áudio no elemento visual", () => {
    const html = buildComposition("short-video-v1", {
      ...base,
      durationSeconds: 10,
      mediaUrl: "https://cdn.example.com/background.mp4",
      mediaType: "video",
      logoUrl: "https://cdn.example.com/logo.png",
      narrationUrl: "https://cdn.example.com/voice.mp3",
      musicUrl: "https://cdn.example.com/music.wav",
      captions: "Legenda acessível",
    });
    expect(html).toContain('<video src="https://cdn.example.com/background.mp4" muted');
    expect(html).toContain('id="hf-narration"');
    expect(html).toContain('id="hf-music"');
    expect(html).toContain('class="hf-logo"');
    expect(html).toContain('id="hf-captions"');
  });

  it("expõe os seis layouts, nove motions e quatro transições reutilizáveis", () => {
    expect(SCENE_LAYOUTS).toHaveLength(6);
    expect(MOTION_EFFECTS).toHaveLength(9);
    expect(TRANSITIONS).toHaveLength(4);
  });

  it("avisa sobre upscale excessivo e nunca recomenda stretching", () => {
    expect(assetResolutionWarning(320, 480, 1080, 1920, "cover")).toContain("ampliado");
    expect(assetResolutionWarning(1920, 1080, 1080, 1920, "cover")).toContain("recorte");
    expect(assetResolutionWarning(1080, 1920, 1080, 1920, "cover")).toBeNull();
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
