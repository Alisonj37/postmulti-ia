import { describe, expect, it } from "vitest";
import { buildMotionComposition, updateMotionAudio, motionCompositionPrompt, normalizeMotionRequest, parseMotionComposition, validateMotionComposition, type MotionCompositionRequest } from "../../cf-shared/motionComposition";
import { buildHyperframesPreview } from "../../cf-shared/hyperframesPreview";
import { mergeStudioProjectFiles, restoreStudioProjectState } from "../lib/hyperframesProject";
import { MOTION_COMPOSITION_FILE } from "../../cf-shared/motionComposition";

import { DEFAULT_MOTION_VISUAL, normalizeMotionVisual } from "../../cf-shared/motionOptions";

const request: MotionCompositionRequest = { prompt: "Crie um anúncio com linhas e um celular", aspectRatio: "9:16", durationSeconds: 30, assets: [] };
const spec = {
  name: "Meu app",
  markup: '<div id="md-phone"><svg viewBox="0 0 100 100"><path id="md-line" d="M0 50 Q50 0 100 50" stroke="#fff" fill="none"></path></svg><h1 id="md-title">Meu app</h1></div><div id="md-end">Conheça</div>',
  css: '#md-phone{position:absolute;inset:10%;border-radius:40px;background:#111;perspective:800px}#md-end{opacity:0}',
  timeline: [
    { method: "fromTo", target: "#md-phone", at: 0, duration: 2, from: { rotationY: 25, scale: 0.7 }, to: { rotationY: 0, scale: 1 } },
    { method: "to", target: "#md-line", at: 2, duration: 3, to: { attr: { d: "M0 50 Q50 100 100 50" } } },
    { method: "to", target: "#md-phone", at: 20, duration: 1, to: { opacity: 0 } },
    { method: "to", target: "#md-end", at: 20, duration: 1, to: { opacity: 1 } },
  ],
};
describe("composição completa de motion", () => {
  it("reabre o HTML gerado e o briefing sem cair no template visual", () => {
    const composition = validateMotionComposition(spec, request);
    const html = buildMotionComposition(composition, request);
    const files = mergeStudioProjectFiles({ [MOTION_COMPOSITION_FILE]: JSON.stringify(composition) }, { version: 1, sourceEditing: true, motionDraft: { prompt: request.prompt, assets: [] } });
    const restored = restoreStudioProjectState(html, files);
    expect(restored.sourceEditing).toBe(true);
    expect(restored.sourceHtml).toBe(html);
    expect(restored.snapshot?.motionDraft).toMatchObject({ prompt: request.prompt });
    expect(buildMotionComposition(validateMotionComposition(JSON.parse(files[MOTION_COMPOSITION_FILE]), request), request)).toBe(html);
  });
  it("preserva o layout original, SVG e movimentos por elemento", () => {
    const composition = parseMotionComposition(JSON.stringify(spec), request);
    const html = buildMotionComposition(composition, request);
    expect(html).toContain(spec.markup);
    expect(html).toContain("rotationY");
    expect(html).toContain('data-duration="30"');
    expect(html).toContain('data-width="1080"');
    expect(html).toContain('data-height="1920"');
    expect(html).toContain("window.__timelines.main=tl");
    expect(html).toContain('<script src="./gsap.min.js"></script>');
    expect(buildHyperframesPreview(html)).toContain('/vendor/gsap-3.13.0.min.js');
  });
  it("inclui narração e música no manifesto usado pelo render", () => {
    const html = buildMotionComposition(validateMotionComposition(spec, request), { ...request, narrationUrl: "https://cdn.example.com/voice.mp3", musicUrl: "https://cdn.example.com/music.mp3" });
    const tracks = JSON.parse(html.match(/id="hf-audio-tracks" type="application\/json">([\s\S]*?)<\/script>/)![1]);
    expect(tracks).toEqual([
      { src: "https://cdn.example.com/voice.mp3", kind: "narration", start: 0, duration: 30, volume: 1, loop: false },
      { src: "https://cdn.example.com/music.mp3", kind: "music", start: 0, duration: 30, volume: 0.2, loop: true },
    ]);
  });
  it("atualiza e remove áudio de um motion já criado sem alterar o desenho", () => {
    const html = buildMotionComposition(validateMotionComposition(spec, request), request);
    const updated = updateMotionAudio(html, { durationSeconds: 30, narrationUrl: "https://cdn.example.com/voice.mp3" });
    expect(updated).toContain('"kind":"narration"');
    expect(updated).toContain(spec.markup);
    const files = mergeStudioProjectFiles({ [MOTION_COMPOSITION_FILE]: JSON.stringify(spec) }, { version: 1, sourceEditing: true, narrationUrl: "https://cdn.example.com/voice.mp3" });
    expect(restoreStudioProjectState(updated, files).sourceHtml).toBe(updated);
    expect(updateMotionAudio(updated, { durationSeconds: 30 })).toBe(html);
    expect(updateMotionAudio(html, { durationSeconds: 30, narrationUrl: "javascript:alert(1)" })).toBe(html);
    const withPtCaptions = updateMotionAudio(html, {
      durationSeconds: 30,
      narrationUrl: "https://cdn.example.com/voice.mp3",
      timedCaptions: [{ texto: "Legenda sincronizada em português", inicio: 0.4, fim: 2.8 }],
      captionStyle: "capcut",
    });
    expect(withPtCaptions).toContain('id="hf-captions-layer"');
    expect(withPtCaptions).toContain("Legenda sincronizada em português");
    expect(updateMotionAudio(withPtCaptions, { durationSeconds: 30 })).toBe(html);
  });
  it("valida a paleta e usa fundo claro com direção de cenas e letras", () => {
    const visual = normalizeMotionVisual({ ...DEFAULT_MOTION_VISUAL, sceneCount: 4, textReveal: "letters", background: "#ffffff" });
    const input = normalizeMotionRequest({ ...request, visual });
    expect(input.visual).toEqual(visual);
    const html = buildMotionComposition(validateMotionComposition(spec, input), input);
    expect(html).toContain("--md-background:#ffffff");
    expect(html).toContain("#md-stage{background:var(--md-background)");
    const prompt = motionCompositionPrompt(input);
    expect(prompt).toContain("exatamente 4 cenas");
    expect(prompt).toContain("separe letras em spans");
    expect(prompt).toContain("fotos e vídeos REAIS");
    expect(normalizeMotionVisual({ background: 'red;}</style>', sceneCount: Infinity }).background).toBe(DEFAULT_MOTION_VISUAL.background);
    expect(normalizeMotionVisual({ sceneCount: 500 }).sceneCount).toBe(12);
  });
  it("aceita vídeo pronto com início na cena e recorte do arquivo, e rejeita tempos inválidos", () => {
    const input = { ...request, assets: [{ name: "Produto", kind: "video" as const, url: "https://cdn.example.com/product.mp4" }] };
    const video = '<video id="md-video" src="https://cdn.example.com/product.mp4" muted="muted" data-start="5" data-duration="10" data-media-start="2"></video>';
    const composition = validateMotionComposition({ ...spec, markup: spec.markup + video }, input);
    expect(buildMotionComposition(composition, input)).toContain(video);
    for (const invalid of [video.replace('data-start="5"', 'data-start="25"'), video.replace('data-media-start="2"', 'data-media-start="-1"'), video.replace('data-duration="10"', 'data-duration="NaN"')]) {
      expect(() => validateMotionComposition({ ...spec, markup: spec.markup + invalid }, input)).toThrow();
    }
  });
  it("permite ajustes por prompt com outra duração e entrega a composição inteira como referência", () => {
    const input = normalizeMotionRequest({ ...request, durationSeconds: 15, current: spec });
    expect(input.current?.timeline).toHaveLength(4);
    expect(motionCompositionPrompt(input)).toContain("15s");
    expect(motionCompositionPrompt(input)).toContain("Preserve o que não foi solicitado mudar");
    expect(motionCompositionPrompt(input)).toContain("md-phone");
  });
  it.each([
    ['<script src="https://evil.example/x.js"></script>'],
    ['<img src="https://evil.example/x.png">'],
    ['<div id="md-title" onclick="fetch(1)">X</div>'],
    ['<div id="md-title" style="background:url(https://evil.example/x)">X</div>'],
    ['<svg><foreignObject><iframe></iframe></foreignObject></svg>'],
    ['<div id="md-title"><span>Incompleto</div>'],
  ])("recusa markup ativo, mídia não fornecida e HTML quebrado: %s", (markup) => {
    expect(() => validateMotionComposition({ ...spec, markup }, request)).toThrow();
  });
  it.each([
    { method: "to", target: "#md-title", at: 0, duration: 1, to: { onComplete: "fetch(1)" } },
    { method: "to", target: "#md-title", at: 0, duration: 1, to: { attr: { href: "javascript:alert(1)" } } },
    { method: "to", target: "#missing", at: 0, duration: 1, to: { x: 10 } },
    { method: "to", target: "#md-title", at: 29, duration: 2, to: { x: 10 } },
    { method: "to", target: "#md-title", at: 0, duration: 2, to: { x: "random(-100,100)" } },
  ])("recusa movimentos perigosos ou incompatíveis", (tween) => {
    expect(() => validateMotionComposition({ ...spec, timeline: [tween] }, request)).toThrow();
  });
  it("recusa animações CSS que continuariam rodando entre saltos na timeline", () => {
    for (const css of ['#md-title{animation-name:pulse;animation-duration:1s}', '#md-title{transition-property:transform;transition-duration:1s}', '#md-title{/* movimento */-webkit-animation:spin 1s}']) {
      expect(() => validateMotionComposition({ ...spec, css }, request)).toThrow("CSS estático");
    }
  });
  it("permite classes de transição e pseudo-elementos que desenham formas estáticas", () => {
    expect(() => validateMotionComposition({ ...spec, css: '.md-transition::before{content:"";background:#fff}' }, request)).not.toThrow();
  });
  it("aceita as referências explícitas e mantém o resultado independente de scripts externos", () => {
    const input = { ...request, assets: [{ name: "Tela real", url: "https://cdn.example.com/app.png", kind: "image" as const }] };
    const composition = validateMotionComposition({ ...spec, markup: spec.markup + '<img src="https://cdn.example.com/app.png" alt="Tela do app">' }, input);
    expect(buildMotionComposition(composition, input)).toContain("app.png");
    expect(() => normalizeMotionRequest({ ...request, assets: [{ name: "Privado", url: "http://127.0.0.1/x", kind: "image" }] })).toThrow();
  });
});


it("preserva o relógio da fala e recorta apenas legendas que ultrapassam o vídeo", () => {
  const html = '<html><body><script id="hf-audio-tracks" type="application/json">[]</script></body></html>';
  const updated = updateMotionAudio(html, { durationSeconds: 10, narrationUrl: "https://cdn.example.com/voice.mp3",
    timedCaptions: [{ texto: "Antes", inicio: 1, fim: 2 }, { texto: "Final", inicio: 8, fim: 12 }, { texto: "Fora", inicio: 13, fim: 14 }] });
  expect(updated).toContain('data-start="1.000" data-end="2.000"');
  expect(updated).toContain('data-start="8.000" data-end="10.000"');
  expect(updated).not.toContain('>Fora<');
  expect(updated).not.toContain('data-start="6.667"');
});

describe("28 Comandos & Estilos de Motion Design (20 Styles + 8 Extras Pro)", async () => {
  const { MOTION_STYLE_COMMANDS, detectMotionStyleCommand, buildStyledMotionComposition } = await import("../../cf-shared/motionStyleCatalog");

  it("inclui os 20 estilos da imagem de referência + 8 estilos extras pro (total 28)", () => {
    expect(MOTION_STYLE_COMMANDS.length).toBe(28);
    const twentyStyles = MOTION_STYLE_COMMANDS.filter((s) => s.category === "20-styles");
    const extraPro = MOTION_STYLE_COMMANDS.filter((s) => s.category === "pro-extra");
    expect(twentyStyles.length).toBe(20);
    expect(extraPro.length).toBe(8);
  });

  it("detecta comandos /estilo e nomes de estilo no prompt e gera composições válidas para todos os 28 estilos", () => {
    for (const style of MOTION_STYLE_COMMANDS) {
      const detected = detectMotionStyleCommand(`Crie um vídeo com ${style.command} para lançamento`);
      expect(detected?.id).toBe(style.id);

      const comp = buildStyledMotionComposition(style, {
        prompt: `${style.command} Lançamento oficial da plataforma`,
        aspectRatio: "9:16",
        durationSeconds: 12,
        assets: [],
      });
      expect(comp.version).toBe(1);
      expect(comp.markup).toContain("md-scene-1");
      expect(comp.timeline.length).toBeGreaterThan(2);
    }
  });
});

