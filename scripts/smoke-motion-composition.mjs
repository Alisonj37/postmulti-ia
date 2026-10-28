import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { stripTypeScriptTypes, createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createServer } from "node:http";

const require = createRequire(path.join(process.env.MOTION_BROWSER_ROOT, "package.json"));
const { chromium } = require("playwright");
const directory = await fs.mkdtemp(path.join(os.tmpdir(), "motion-smoke-"));
const output = path.resolve("motion-smoke-output");
await fs.mkdir(output, { recursive: true });
for (const file of ["motionOptions", "motionComposition", "hyperframes", "hyperframesTemplates", "motionDesign", "movimentoDeCamera", "hyperframesPreview"]) {
  const code = stripTypeScriptTypes(await fs.readFile(`cf-shared/${file}.ts`, "utf8"), { mode: "transform" }).replace(/from "\.\/([^".]+)"/g, 'from "./$1.mjs"');
  await fs.writeFile(path.join(directory, file + ".mjs"), code);
}
const { buildMotionComposition, updateMotionAudio } = await import(pathToFileURL(path.join(directory, "motionComposition.mjs")));
const { buildHyperframesPreview } = await import(pathToFileURL(path.join(directory, "hyperframesPreview.mjs")));
const probeCode = stripTypeScriptTypes(await fs.readFile("src/lib/motionCompositionPreview.ts", "utf8"), { mode: "transform" }).replace('"../../cf-shared/hyperframesPreview"', '"./hyperframesPreview.mjs"');
await fs.writeFile(path.join(directory, "probe.mjs"), probeCode);
const fixture = JSON.parse(await fs.readFile("src/test/fixtures/motionComposition.json", "utf8"));
const html = buildMotionComposition(fixture.composition, fixture.input);
const gsap = await fs.readFile("public/vendor/gsap-3.13.0.min.js", "utf8");
const files = new Map([
  ["/composition.html", ["text/html", html]],
  ["/gsap.min.js", ["application/javascript", gsap]],
  ["/vendor/gsap-3.13.0.min.js", ["application/javascript", gsap]],
  ["/hyperframesPreview.mjs", ["application/javascript", await fs.readFile(path.join(directory, "hyperframesPreview.mjs"), "utf8")]],
  ["/probe.mjs", ["application/javascript", probeCode]],
  ["/parent.html", ["text/html", "<!doctype html><html><body>Studio sandbox test</body></html>"]],
]);
const server = createServer((req, res) => {
  const file = files.get(req.url);
  if (!file) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": file[0] }); res.end(file[1]);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
const bounded = (promise, label, ms = 20_000) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label + " timed out")), ms); })]).finally(() => clearTimeout(timer));
};
try {
  console.log("Launching Chrome");
  browser = await chromium.launch({ ...(process.env.MOTION_CHROME_PATH ? { executablePath: process.env.MOTION_CHROME_PATH } : {}), timeout: 20_000, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
  console.log("Chrome launched");
  const page = await bounded(browser.newPage({ viewport: { width: 1080, height: 1920 } }), "New browser page");
  page.setDefaultTimeout(15_000);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin + "/composition.html");
  console.log("Opened render composition");
  assert.equal(await page.evaluate(() => window.__timelines.main.duration()), 30);
  assert.equal(await page.evaluate(() => window.__motionCompositionError), undefined);
  for (const time of [0, 5, 10, 15, 23, 29]) {
    await page.evaluate((t) => { window.__timelines.main.pause().seek(t); }, time);
    await page.screenshot({ path: path.join(output, `frame-${time}.png`) });
  }
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("md-close")).opacity), "1");
  await page.evaluate(() => { window.__timelines.main.pause().seek(10); });
  const forward = await page.screenshot();
  await page.evaluate(() => { window.__timelines.main.seek(29).seek(0).seek(10); });
  assert.deepEqual(await page.screenshot(), forward, "Reverse seek changed the captured frame");
  console.log("Verified frames and reverse seek");
  const captioned = updateMotionAudio(html, {durationSeconds:30, timedCaptions:[
    {texto:"Primeira legenda",inicio:2,fim:4}, {texto:"Relógio da fala preservado",inicio:8,fim:32}
  ]});
  files.set("/captions.html", ["text/html", captioned]);
  await page.goto(origin + "/captions.html");
  for (const [time, index, visible] of [[1,0,false],[3,0,true],[5,0,false],[7.8,1,false],[9,1,true]]) {
    await page.evaluate((t) => { window.__timelines.main.pause().seek(t); }, time);
    const opacity = Number(await page.locator('.hf-cap-cue').nth(index).evaluate(el => getComputedStyle(el).opacity));
    assert.equal(opacity > 0.9, visible, `Caption ${index} at ${time}s`);
  }
  assert.equal(await page.locator('.hf-cap-cue').nth(1).getAttribute('data-start'), '8.000');
  await page.screenshot({path:path.join(output, "caption-frame-9.png")});
  console.log("Verified caption visibility and original speech timestamps");

  await page.goto(origin + "/parent.html");
  await page.evaluate(async (html) => { const { validateMotionPreview } = await import("/probe.mjs"); await validateMotionPreview(html, 30); }, html);
  console.log("Validated browser preview");
  assert.equal(await page.locator("iframe").count(), 0, "Probe left an iframe behind");
  await page.evaluate((doc) => { const iframe = document.createElement("iframe"); iframe.sandbox = "allow-scripts"; iframe.srcdoc = doc; document.body.appendChild(iframe); }, buildHyperframesPreview(html));
  const handle = await page.locator("iframe").elementHandle();
  const child = await handle.contentFrame();
  await child.waitForFunction(() => Boolean(window.__timelines?.main), null, { timeout: 15_000, polling: 100 });
  assert.equal(await child.evaluate(() => window.__timelines.main.duration()), 30);
  assert.equal(await child.evaluate(() => { try { return parent.document.cookie; } catch { return "isolated"; } }), "isolated");
  assert.equal(await child.evaluate(() => { try { return localStorage.getItem("auth"); } catch { return "isolated"; } }), "isolated");
  // A real decoded video must follow the authored offset, including backwards
  // seeks. Route the HTTPS fixture locally so this check never needs a CDN.
  const mediaUrl = "https://motion-fixture.example/video.webm";
  const mediaBytes = await fs.readFile("src/test/fixtures/motion-video.webm");
  await page.route(mediaUrl, (route) => {
    const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range || "");
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Number(range[2]) : mediaBytes.length - 1;
    return route.fulfill({ status: range ? 206 : 200, contentType: "video/webm", headers: { "access-control-allow-origin": "*", "accept-ranges": "bytes", ...(range ? { "content-range": `bytes ${start}-${end}/${mediaBytes.length}` } : {}) }, body: mediaBytes.subarray(start, end + 1) });
  });
  const videoInput = { prompt: "Vídeo pronto", aspectRatio: "9:16", durationSeconds: 10, assets: [{ name: "Filmagem", kind: "video", url: mediaUrl }] };
  const videoHtml = buildMotionComposition({ version: 1, name: "Filmagem", markup: `<video id="md-video" src="${mediaUrl}" muted="muted" preload="auto" data-start="2" data-duration="3" data-media-start="0.5"></video>`, css: "#md-video{width:100%;height:100%;object-fit:cover}", timeline: [{ method: "to", target: "#md-video", at: 0, duration: 1, ease: "none", to: { x: 0 } }] }, videoInput);
  await page.evaluate((doc) => { document.querySelector("iframe").srcdoc = doc; }, buildHyperframesPreview(videoHtml));
  const videoFrame = await (await page.locator("iframe").elementHandle()).contentFrame();
  await videoFrame.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
  async function seekVideo(time, expected) {
    await page.evaluate((seconds) => document.querySelector("iframe").contentWindow.postMessage({ type: "hyperframes:seek", seconds }, "*"), time);
    await videoFrame.waitForFunction((target) => {
      const video = document.querySelector("video");
      return video.paused && !video.seeking && Math.abs(video.currentTime - target) < 0.05;
    }, expected).catch(async (error) => { console.error("Video state:", await videoFrame.evaluate(() => { const v = document.querySelector("video"); return { time: v.currentTime, paused: v.paused, seeking: v.seeking, ready: v.readyState, duration: v.duration, timeline: window.__timelines?.main?.time(), error: v.error?.message }; })); throw error; });
  }
  await seekVideo(3, 1.5);
  const videoForward = await videoFrame.locator("video").screenshot();
  await seekVideo(4, 2.5);
  await seekVideo(3, 1.5);
  assert.deepEqual(await videoFrame.locator("video").screenshot(), videoForward, "Video reverse seek changed the decoded frame");
  console.log("Verified real video decoding, source offset, pause and deterministic reverse seek");
  assert.deepEqual(errors, []);
  console.log("Passed: 30s GSAP timeline, six frames, deterministic reverse seek, real preview validation, opaque sandbox isolation and real video seeking.");
} finally {
  if (browser) await bounded(browser.close(), "Browser close", 10_000);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(directory, { recursive: true, force: true });
}
