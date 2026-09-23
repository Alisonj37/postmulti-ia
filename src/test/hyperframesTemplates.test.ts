import { describe, it, expect } from "vitest";
import {
  MOTION_EFFECTS,
  SCENE_LAYOUTS,
  TEMPLATES,
  TRANSITIONS,
  assetResolutionWarning,
  buildAdaptiveTimeline,
  buildComposition,
  fitNarrationDuration,
  legendasDentroDoTempo,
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

  it("faz o primeiro quadro virar capa legível, não tela preta", () => {
    const html = buildComposition("short-video-v1", { ...base, title: "Tema da campanha" });
    expect(html).toContain('tl.set("#hf-scene-1",{opacity:1},0);');
    expect(html).toContain('tl.set("#hf-copy-1",{opacity:1},0);');
  });

  it("registra a timeline — sem ela todo render espera 45s à toa E só pinta a primeira cena", () => {
    // data-no-timeline nasceu aqui para evitar os 45s de espera pela
    // registração. Evitava — e cobrava o preço de o renderizador não ter nada
    // para percorrer, o que deixava o vídeo com uma cena só. Registrar a
    // timeline de verdade resolve os dois.
    const html = buildComposition("short-video-v1", base);
    expect(html).toContain('window.__timelines["main"]');
    expect(html).not.toContain("data-no-timeline");
  });

  it("não busca NADA de fora na hora do render além da imagem escolhida", () => {
    // Biblioteca por CDN foi o que quebrou o primeiro smoke test: sem rede, a
    // animação some. O GSAP existe agora, mas viaja dentro da imagem do
    // container — o que não pode voltar é script com endereço remoto.
    const html = buildComposition("news-vertical-v1", base);
    const externos = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
    expect(externos).toEqual(["./gsap.min.js"]);
    expect(html).not.toContain("cdn.");
  });

  it("INJEÇÃO NO TÍTULO NÃO ESCAPA — nem para a marcação, nem para dentro da timeline", () => {
    // Antes bastava conferir que não havia nenhum <script>. Agora a composição
    // tem um de propósito, então a checagem precisa ser mais estrita: o texto
    // do usuário sai escapado, e o bloco da timeline não carrega dado nenhum
    // dele — só ids gerados e números.
    const veneno = '</div><script>fetch("http://mau.com")</script>';
    const html = buildComposition("news-vertical-v1", { ...base, title: veneno });

    expect(html).not.toContain(veneno);
    expect(html).not.toContain('fetch("http://mau.com")');
    expect(html).toContain("&lt;script&gt;");

    const timeline = html.slice(html.indexOf("gsap.timeline"));
    expect(timeline).not.toContain("mau.com");
    expect(timeline).not.toContain("</div>");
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

  it("a duração escolhida é a lei: fala e legenda longas não esticam o vídeo", () => {
    const captions = [
      { texto: "primeira frase", inicio: 0.2, fim: 3 },
      { texto: "atravessa o fim", inicio: 4, fim: 6.5 },
      { texto: "depois do fim", inicio: 7, fim: 9 },
    ];
    expect(fitNarrationDuration(5, 9, captions)).toBe(5);
    expect(fitNarrationDuration(20, 9, captions)).toBe(20);
    const html = buildComposition("news-vertical-v1", {
      ...base,
      durationSeconds: 5,
      narrationSeconds: 9,
      timedCaptions: captions,
    });
    expect(html).toContain('data-duration="5"');
    expect(html).not.toContain('data-duration="9"');
    expect(html).toContain("primeira frase");
    expect(html).toContain("atravessa o fim");
    // O bloco que atravessa o fim é aparado para o fade terminar dentro dos 5 s.
    expect(html).toContain('},4.880);');
    expect(html).not.toContain("depois do fim");
  });

  it("legendasDentroDoTempo descarta o que começa no fim e apara o que atravessa", () => {
    const r = legendasDentroDoTempo(
      [
        { texto: "a", inicio: 0, fim: 1 },
        { texto: "b", inicio: 3.5, fim: 4.5 },
        { texto: "c", inicio: 3.8, fim: 4 },
      ],
      4,
    );
    expect(r.map((c) => c.texto)).toEqual(["a", "b"]);
    expect(r[1].fim).toBeCloseTo(3.88, 3);
  });

  it("gera três cenas reais para 10 segundos", () => {
    const html = buildComposition("news-vertical-v1", { ...base, durationSeconds: 10, subtitle: "Contexto", cta: "Saiba mais" });
    expect(html).toContain('data-scene-count="3"');
    expect(html).toContain('data-scene-role="hook"');
    expect(html).toContain('data-scene-logical-start="2.5"');
    expect(html).toContain('data-scene-logical-start="7"');
    expect(html).toContain("hfZoomSlow");
  });

  it("respeita slots iguais na montagem manual", () => {
    const timeline = buildAdaptiveTimeline(60, 6, true);
    expect(timeline).toHaveLength(6);
    for (const [index, scene] of timeline.entries()) {
      expect(scene.logicalStart).toBeCloseTo(index * 10, 3);
      expect(scene.logicalEnd).toBeCloseTo((index + 1) * 10, 3);
    }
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
    expect(html).toMatch(/<video id="hf-media-\d" src="https:\/\/cdn\.example\.com\/background\.mp4" muted/);
    // O áudio não entra mais como <audio> no DOM porque a versão usada do
    // HyperFrames pode travar ao fazer esse mux. O Container recebe o manifesto
    // e cria a faixa AAC após capturar os quadros.
    expect(html).not.toContain("<audio");
    expect(html).toContain('id="hf-audio-tracks"');
    expect(html).toContain('"src":"https://cdn.example.com/voice.mp3"');
    expect(html).toContain('"src":"https://cdn.example.com/music.wav"');
    expect(html).toContain('"kind":"narration"');
    expect(html).toContain('"kind":"music"');
    expect(html).toContain('"loop":true');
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

describe("a timeline que o renderizador percorre", () => {
  const composicao = (cenas: number, dur = 10) =>
    buildComposition("news-vertical-v1", {
      title: "T",
      width: 1080,
      height: 1920,
      durationSeconds: dur,
      scenes: Array.from({ length: cenas }, (_, i) => ({
        headline: `Cena ${i + 1}`,
        mediaUrl: `https://exemplo.com/${i + 1}.jpg`,
        mediaType: "image" as const,
      })),
    });

  it("REGISTRA A TIMELINE — sem isso só a primeira cena é pintada", () => {
    // O HyperFrames percorre o vídeo movendo window.__timelines. A composição
    // antiga animava só em CSS e declarava data-no-timeline: as cenas 2 e 3
    // existiam no HTML, no tempo certo, e nunca apareciam no vídeo.
    const html = composicao(3);
    expect(html).toContain('window.__timelines["main"] = tl');
    expect(html).toContain("gsap.timeline({ paused: true })");
    expect(html).not.toContain("data-no-timeline");
  });

  it("cada cena tem o seu próprio tween de entrada", () => {
    const html = composicao(4);
    for (let i = 1; i <= 4; i++) expect(html, `cena ${i}`).toContain(`"#hf-scene-${i}"`);
  });

  it("as cenas nascem invisíveis, e quem revela é a timeline", () => {
    // Elemento de tela cheia visível em t=0 cobre os primeiros quadros — é
    // regra do próprio linter do HyperFrames.
    expect(composicao(3)).toMatch(/\.hf-scene \{[^}]*opacity:0/);
  });

  it("A ÚLTIMA CENA NÃO APAGA NO FIM", () => {
    // Apagá-la entrega os quadros finais em preto, que é como um vídeo bom
    // termina parecendo defeito.
    const html = composicao(3);
    const saidas = [...html.matchAll(/tl\.to\("#hf-scene-(\d)",\{opacity:0/g)].map((m) => m[1]);
    expect(saidas).not.toContain("3");
    expect(saidas).toContain("1");
  });

  it("o GSAP vem do arquivo local, não de um CDN", () => {
    // Buscar de terceiro na hora do render faz cada vídeo depender de rede no
    // pior momento — e a falha ali devolve vídeo preto, não erro.
    const html = composicao(3);
    expect(html).toContain('<script src="./gsap.min.js">');
    expect(html).not.toMatch(/src="https?:\/\/[^"]*gsap/);
  });

  it("sem o GSAP, mostra a primeira cena em vez de entregar vídeo preto", () => {
    const html = composicao(3);
    expect(html).toContain('typeof window.gsap === "undefined"');
    expect(html).toMatch(/querySelector\(".hf-scene"\)/);
  });
});

describe("legendas que acompanham a fala", () => {
  const comLegendas = (timedCaptions: Array<{ texto: string; inicio: number; fim: number }>) =>
    buildComposition("news-vertical-v1", {
      title: "T",
      width: 1080,
      height: 1920,
      durationSeconds: 10,
      captions: "legenda antiga",
      timedCaptions,
    });

  const TRES = [
    { texto: "Acordar mais cedo", inicio: 0.1, fim: 1.4 },
    { texto: "mudou o meu dia", inicio: 1.5, fim: 3.0 },
    { texto: "inteiro.", inicio: 3.1, fim: 3.8 },
  ];

  it("legenda grande o bastante para um celular, e proporcional à largura", () => {
    // O vídeo toca sem som no feed: a legenda é como a pessoa acompanha a
    // fala. Ela já foi 36px — 3,3% da largura, contra 8,9% do título —, o que
    // num celular de ~390px vira cerca de treze pixels.
    const tamanho = (largura: number) => {
      const html = buildComposition("news-vertical-v1", {
        title: "T",
        width: largura,
        height: Math.round((largura * 16) / 9),
        durationSeconds: 10,
        timedCaptions: TRES,
      });
      return Number(html.match(/id="hf-legenda-1"[^>]*font-size:(\d+)px/)![1]);
    };

    expect(tamanho(1080) / 1080).toBeGreaterThanOrEqual(0.045);
    // Escala junto com a tela, em vez de ficar preso ao 1080.
    expect(tamanho(2160)).toBe(tamanho(1080) * 2);
  });

  it("UM ELEMENTO POR BLOCO, cada um com o seu tween", () => {
    // Um único elemento trocando de texto não funcionaria: o renderizador
    // percorre o vídeo saltando no tempo, não executando a página do começo ao
    // fim — texto trocado por script ficaria no estado do último salto.
    const html = comLegendas(TRES);
    for (let i = 1; i <= 3; i++) expect(html, `bloco ${i}`).toContain(`id="hf-legenda-${i}"`);
    expect(html).toContain('tl.to("#hf-legenda-2",{opacity:1');
  });

  it("cada bloco entra e sai no segundo em que a voz chega nele", () => {
    const html = comLegendas(TRES);
    expect(html).toContain('tl.to("#hf-legenda-2",{opacity:1,duration:0.12},1.500);');
    expect(html).toContain('tl.to("#hf-legenda-2",{opacity:0,duration:0.12},3.000);');
  });

  it("legendas nascem invisíveis, como as cenas", () => {
    expect(comLegendas(TRES)).toMatch(/\.hf-copy-anim, \.hf-legenda-anim \{ opacity:0/);
  });

  it("a legenda cronometrada SUBSTITUI o bloco parado, não soma", () => {
    // Os dois na tela ao mesmo tempo seriam duas legendas sobrepostas.
    const html = comLegendas(TRES);
    expect(html).not.toContain('id="hf-captions"');
    expect(html).not.toContain("legenda antiga");
  });

  it("sem narração, o bloco de legenda de sempre continua funcionando", () => {
    const html = comLegendas([]);
    expect(html).toContain('id="hf-captions"');
    expect(html).toContain("legenda antiga");
  });

  it("bloco com tempo impossível é descartado em vez de virar legenda eterna", () => {
    const html = comLegendas([{ texto: "quebrado", inicio: 5, fim: 2 }, ...TRES]);
    expect(html).not.toContain("quebrado");
    expect(html).toContain("Acordar mais cedo");
  });

  it("texto de legenda é escapado", () => {
    const html = comLegendas([{ texto: '<img onerror="x">', inicio: 0, fim: 1 }]);
    expect(html).not.toContain('<img onerror');
    expect(html).toContain("&lt;img");
  });
});
