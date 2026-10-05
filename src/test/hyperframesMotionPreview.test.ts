import { URL as NodeURL } from "node:url";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { describe, it, expect } from "vitest";
import { buildHyperframesPreview } from "../../cf-shared/hyperframesPreview";
import { buildComposition } from "../../cf-shared/hyperframesTemplates";
import { DEFAULT_MOTION_DESIGN } from "../../cf-shared/motionDesign";

describe("prévia animada do Motion Designer", () => {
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
