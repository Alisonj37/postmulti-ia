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
for (const file of ["motionComposition", "hyperframes", "hyperframesTemplates", "motionDesign", "movimentoDeCamera", "hyperframesPreview"]) {
  const code = stripTypeScriptTypes(await fs.readFile(`cf-shared/${file}.ts`, "utf8"), { mode: "transform" }).replace(/from "\.\/([^".]+)"/g, 'from "./$1.mjs"');
  await fs.writeFile(path.join(directory, file + ".mjs"), code);
}
const { buildMotionComposition } = await import(pathToFileURL(path.join(directory, "motionComposition.mjs")));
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
  assert.deepEqual(errors, []);
  console.log("Passed: 30s GSAP timeline, six frames, deterministic reverse seek, real preview validation and opaque sandbox isolation.");
} finally {
  if (browser) await bounded(browser.close(), "Browser close", 10_000);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(directory, { recursive: true, force: true });
}
