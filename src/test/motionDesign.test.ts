import { describe, it, expect } from "vitest";
import { normalizeMotionDesign, parseMotionDesign, motionDesignCss, DEFAULT_MOTION_DESIGN } from "../../cf-shared/motionDesign";
import { buildComposition } from "../../cf-shared/hyperframesTemplates";

const base = { title: "PostMulti IA", width: 1080, height: 1920, durationSeconds: 15, scenes: [
  { headline: "Primeira cena", mediaUrl: "https://example.com/product.jpg", motion: "zoomIn" as const },
  { headline: "Segunda cena", mediaUrl: "https://example.com/product.jpg", motion: "zoomIn" as const },
] };
describe("Motion Designer", () => {
  it("não deixa configurações ou respostas de IA injetarem CSS/script", () => {
    const design = normalizeMotionDesign({ ...DEFAULT_MOTION_DESIGN, primary: '</style><script>alert(1)</script>', camera: 'zoomIn\");alert(1)', font: 'sans;url(x)', intensity: Infinity, titleScale: NaN });
    expect(design.primary).toBe(DEFAULT_MOTION_DESIGN.primary);
    expect(design.camera).toBe(DEFAULT_MOTION_DESIGN.camera);
    expect(motionDesignCss(design)).not.toMatch(/<script>|alert\(|url\(/);
    expect(parseMotionDesign('```json\n{"name":"Teste","primary":"#FF0000"}\n```').primary).toBe("#ff0000");
    expect(() => parseMotionDesign("[]")).toThrow();
  });
  it("aplica a marca, a fonte, o tamanho e o ritmo à composição renderizável", () => {
    const design = normalizeMotionDesign({ ...DEFAULT_MOTION_DESIGN, primary: "#ff0000", font: "serif", titleScale: 1.25, pace: "dynamic", textAnimation: "scaleIn" });
    const html = buildComposition("short-video-v1", { ...base, motionDesign: design });
    expect(html).toContain('font-family:"Liberation Serif"');
    expect(html).toContain(".hf-brand { color:#ff0000; }");
    expect(html).toContain('font-size:120px');
    expect(html).toContain('scale:0.94');
    expect(html).toContain('duration:0.350,ease:"power2.out"');
    expect(html).toContain('data-duration="15"');
    expect(html).toContain('tl.set("#hf-copy-1",{opacity:1},0)');
  });
  it("desligar o estilo preserva as configurações das cenas", () => {
    const html = buildComposition("short-video-v1", base);
    expect(html).toBe(buildComposition("short-video-v1", { ...base, motionDesign: undefined }));
    expect(html).toContain('duration:0.600,ease:"power2.out"');
    expect(html).toContain('font-size:96px');
  });
  it("intensidade zero deixa a mídia parada e mantém a duração escolhida", () => {
    const html = buildComposition("short-video-v1", { ...base, durationSeconds: 5, narrationSeconds: 18, narrationUrl: "https://example.com/audio.mp3", motionDesign: { ...DEFAULT_MOTION_DESIGN, intensity: 0 } });
    expect(html).toMatch(/#hf-media-1.*scale:1\.000,x:0\.000,y:0\.000.*scale:1\.000,x:0\.000,y:0\.000/);
    expect(html).toContain('data-duration="5"');
  });
});
