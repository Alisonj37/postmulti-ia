import { URL as NodeURL } from "node:url";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { describe, it, expect } from "vitest";
import { buildHyperframesPreview } from "../../cf-shared/hyperframesPreview";
import { buildMotionComposition, validateMotionComposition } from "../../cf-shared/motionComposition";
import { buildComposition } from "../../cf-shared/hyperframesTemplates";
import { DEFAULT_MOTION_DESIGN } from "../../cf-shared/motionDesign";

describe("prévia animada do Motion Designer", () => {
  it("sincroniza vídeo pronto ao avançar, pausar e voltar na timeline", () => {
    const input = { prompt: "Vídeo real", aspectRatio: "9:16" as const, durationSeconds: 20, assets: [{ name: "Produto", kind: "video" as const, url: "https://cdn.example.com/product.mp4" }] };
    const spec = validateMotionComposition({ name: "Vídeo", markup: '<video id="md-video" src="https://cdn.example.com/product.mp4" data-start="5" data-duration="10" data-media-start="2"></video>', css: "", timeline: [{ method: "to", target: "#md-video", at: 0, duration: 1, to: { x: 10 } }] }, input);
    const gsap = readFileSync(new NodeURL("../../public/vendor/gsap-3.13.0.min.js", import.meta.url), "utf8");
    const preview = buildHyperframesPreview(buildMotionComposition(spec, input)).replace('<script src="/vendor/gsap-3.13.0.min.js"></script>', () => `<script>${gsap}</script>`);
    const dom = new JSDOM(preview, { runScripts: "dangerously", pretendToBeVisual: true, beforeParse(window) {
      Object.defineProperties(window.HTMLMediaElement.prototype, { readyState: { get: () => 4 }, duration: { get: () => 10 } });
      window.HTMLMediaElement.prototype.play = function () { Object.defineProperty(this, "paused", { configurable: true, value: false }); return Promise.resolve(); };
      window.HTMLMediaElement.prototype.pause = function () { Object.defineProperty(this, "paused", { configurable: true, value: true }); };
    } });
    try {
      const video = dom.window.document.querySelector("video")!;
      const command = (type: string, seconds?: number) => dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data: { type, seconds }, source: dom.window as unknown as MessageEventSource }));
      command("hyperframes:seek", 8);
      expect(video.currentTime).toBe(5);
      expect(video.muted).toBe(true);
      command("hyperframes:play");
      expect(video.paused).toBe(false);
      command("hyperframes:pause");
      expect(video.paused).toBe(true);
      command("hyperframes:seek", 19);
      expect(video.currentTime).toBeCloseTo(9.999);
      command("hyperframes:seek", 8);
      expect(video.currentTime).toBe(5);
      command("hyperframes:seek", 0);
      expect(video.currentTime).toBe(2);
      expect(video.paused).toBe(true);
    } finally { dom.window.close(); }
  });
  it("executa a timeline real, revela as cenas e mantém a marca na prévia", () => {
    const html = buildComposition("short-video-v1", { title: "Minha marca", brand: "PostMulti IA", width: 1080, height: 1920, durationSeconds: 10, motionDesign: { ...DEFAULT_MOTION_DESIGN, primary: "#00ff00" } });
    const preview = buildHyperframesPreview(html);
    expect(preview).toContain('src="/vendor/gsap-3.13.0.min.js"');
    expect(preview).not.toContain('src="./gsap.min.js"');
    expect(preview).toContain("hyperframes:seek");
    expect(preview).toContain("hyperframes:connect");
    const gsap = readFileSync(new NodeURL("../../public/vendor/gsap-3.13.0.min.js", import.meta.url), "utf8");
    const dom = new JSDOM(preview.replace('<script src="/vendor/gsap-3.13.0.min.js"></script>', () => `<script>${gsap}</script>`), { runScripts: "dangerously", pretendToBeVisual: true });
    try {
      const timeline = (dom.window as unknown as { __timelines: { main: { pause(): void; seek(time: number): void; duration(): number; time(): number } } }).__timelines.main;
      timeline.pause();
      expect(timeline.duration()).toBe(10);
      timeline.seek(0.001);
      expect(dom.window.getComputedStyle(dom.window.document.querySelector("#hf-scene-1")!).opacity).toBe("1");
      timeline.seek(5);
      expect(dom.window.getComputedStyle(dom.window.document.querySelector("#hf-scene-2")!).opacity).toBe("1");
      expect(dom.window.getComputedStyle(dom.window.document.querySelector(".hf-brand")!).color).toBe("rgb(0, 255, 0)");
      timeline.seek(9.9);
      expect(dom.window.getComputedStyle(dom.window.document.querySelector("#hf-scene-3")!).opacity).toBe("1");
      const message = new dom.window.MessageEvent("message", {
        data: { type: "hyperframes:seek", seconds: 4 },
        source: dom.window as unknown as MessageEventSource,
      });
      dom.window.dispatchEvent(message);
      expect(timeline.time()).toBeCloseTo(4, 1);
    } finally { dom.window.close(); }
  });
});
