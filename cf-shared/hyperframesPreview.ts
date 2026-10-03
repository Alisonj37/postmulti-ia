/** The preview runs in an opaque sandbox, without access to the app session. */
export function buildHyperframesPreview(composition: string): string {
  const html = composition.replace(
    '<script src="./gsap.min.js"></script>',
    '<script src="/vendor/gsap-3.13.0.min.js"></script>',
  );
  const runtime = `<script>
(function () {
  var timeline = window.__timelines && window.__timelines.main;
  var duration = timeline && typeof timeline.duration === "function" ? timeline.duration() : 0;
  var send = function (data) { window.parent.postMessage(data, "*"); };
  var announce = function () { send({ type: "hyperframes:ready", duration: duration }); };

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent || !event.data || typeof event.data.type !== "string") return;
    if (event.data.type === "hyperframes:connect") {
      announce();
      return;
    }
    if (!timeline) return;
    if (event.data.type === "hyperframes:seek" && typeof event.data.seconds === "number") {
      var time = Math.max(0, Math.min(duration, event.data.seconds));
      timeline.pause().seek(time);
      send({ type: "hyperframes:time", seconds: timeline.time() });
    } else if (event.data.type === "hyperframes:play") {
      timeline.play();
    } else if (event.data.type === "hyperframes:pause") {
      timeline.pause();
    }
  });

  if (timeline) {
    timeline.repeat(-1).play(0.001);
    window.setInterval(function () {
      send({ type: "hyperframes:time", seconds: timeline.time() });
    }, 100);
  }
})();
</script>`;
  if (/<\/body\s*>/i.test(html)) return html.replace(/<\/body\s*>/i, `${runtime}</body>`);
  return `${html}${runtime}`;
}
