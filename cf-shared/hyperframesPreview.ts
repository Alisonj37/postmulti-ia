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
  var audioItems = [];
  var audioWarningSent = false;
  var audioWarning = function (error) {
    if (audioWarningSent) return;
    audioWarningSent = true;
    send({type:"hyperframes:audio-error",message:error && error.name === "NotAllowedError"
      ? "O navegador bloqueou o som automático. Use Ouvir narração no painel de áudio."
      : "Não foi possível reproduzir uma faixa de áudio na prévia. Confira o áudio no painel antes de exportar."});
  };
  try {
    var tracksEl = document.getElementById("hf-audio-tracks");
    var parsedTracks = tracksEl && tracksEl.textContent ? JSON.parse(tracksEl.textContent) : [];
    if (Array.isArray(parsedTracks)) {
      parsedTracks.forEach(function (t) {
        if (!t || typeof t.src !== "string" || !t.src) return;
        var a = document.createElement("audio");
        a.src = t.src;
        a.preload = "auto";
        a.loop = Boolean(t.loop);
        a.addEventListener("error", audioWarning);
        a.volume = Math.max(0, Math.min(1, Number.isFinite(Number(t.volume)) ? Number(t.volume) : 1));
        audioItems.push({
          el: a,
          start: Number(t.start) || 0,
          length: Number(t.duration) || duration,
          loop: Boolean(t.loop)
        });
      });
    }
  } catch (_err) {}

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
    audioItems.forEach(function (item) {
      var audio = item.el;
      var active = time >= item.start && time < item.start + item.length;
      var local = Math.max(0, time - item.start);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        if (item.loop) {
          local = local % audio.duration;
        } else if (local >= audio.duration) {
          active = false;
          local = Math.max(0, audio.duration - 0.01);
        }
      }
      if (audio.readyState >= 1 && (force || (!audio.seeking && Math.abs(audio.currentTime - local) > 0.35))) {
        try { audio.currentTime = local; } catch (_e) {}
      }
      if (!active || timeline.paused()) {
        if (!audio.paused) audio.pause();
      } else if (audio.paused) {
        audio.play().then(function () {
          if (audioWarningSent) { audioWarningSent = false; send({type:"hyperframes:audio-ready"}); }
        }).catch(audioWarning);
      }
    });
  };
  videos.forEach(function (video) { video.addEventListener("loadedmetadata", function () { syncVideos(true); }); });
  audioItems.forEach(function (item) { item.el.addEventListener("loadedmetadata", function () { syncVideos(true); }); });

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
