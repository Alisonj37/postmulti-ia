/** The preview runs the render timeline in an opaque sandbox, without app-session access. */
export function buildHyperframesPreview(composition: string): string {
  return composition
    .replace('<script src="./gsap.min.js"></script>', '<script src="/vendor/gsap-3.13.0.min.js"></script>')
    .replace('</body>', '<script>var previewTimeline = window.__timelines && window.__timelines.main; if (previewTimeline) previewTimeline.repeat(-1).play(0.001);</script></body>');
}
