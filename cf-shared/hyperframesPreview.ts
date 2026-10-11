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
  // Preview uses the same authored media times as the render engine. Videos
  // must not stay on their first frame while the GSAP graphics move around them.
  var videos = Array.from(document.querySelectorAll("video"));
  var syncVideos = function (force) {
    if (!timeline) return;
    var time = timeline.time();
    videos.forEach(function (video) {
      var timing = video.hasAttribute("data-start") ? video : video.closest("[data-start]");
      var start = Number(timing && timing.getAttribute("data-start")) || 0;
      var length = Number(timing && timing.getAttribute("data-duration")) || duration;
      var offset = Number(video.getAttribute("data-media-start")) || 0;
      var active = time >= start && time < start + length;
      var local = Math.max(0, time - start) + offset;
      if (Number.isFinite(video.duration)) local = video.loop && video.duration > 0 ? local % video.duration : Math.min(local, Math.max(0, video.duration - 0.001));
      video.muted = true;
      if (video.readyState >= 1 && (force || (!video.seeking && Math.abs(video.currentTime - local) > 0.25))) video.currentTime = local;
      if (!active || timeline.paused()) { if (!video.paused) video.pause(); }
      else if (video.paused && video.readyState >= 1) video.play().catch(function () {});
    });
  };
  videos.forEach(function (video) { video.addEventListener("loadedmetadata", function () { syncVideos(true); }); });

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
      syncVideos(true);
      send({ type: "hyperframes:time", seconds: timeline.time() });
    } else if (event.data.type === "hyperframes:play") {
      timeline.play();
      syncVideos(true);
    } else if (event.data.type === "hyperframes:pause") {
      timeline.pause();
      syncVideos(true);
    }
  });

  if (timeline) {
    timeline.repeat(-1).play(0.001);
    window.setInterval(function () {
      syncVideos(false);
      send({ type: "hyperframes:time", seconds: timeline.time() });
    }, 100);
  }
})();
</script>`;
  if (/<\/body\s*>/i.test(html)) return html.replace(/<\/body\s*>/i, `${runtime}</body>`);
  return `${html}${runtime}`;
}
