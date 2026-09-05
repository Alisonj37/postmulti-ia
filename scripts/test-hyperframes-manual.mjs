// Node 22.15+ / 24, sem dependências e sem chamadas a provedores pagos.
// Executar: node --test scripts/test-hyperframes-manual.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { planScriptScenes } from "../cf-shared/hyperframesScenes.ts";
import { buildAdaptiveTimeline, buildComposition } from "../cf-shared/hyperframesTemplates.ts";
import { run } from "../workers/hyperframes/container/processRunner.mjs";

// Mock somente do binding da Cloudflare: executa a classe real e suas rotas.
registerHooks({ resolve(specifier, context, next) {
  if (specifier === "@cloudflare/containers") return { url: "data:text/javascript," + encodeURIComponent(`export class Container {
    constructor(ctx, env) { this.ctx = ctx; this.env = env; }
    fetch(request) { return this.env.containerFetch(request); }
  }`), shortCircuit: true };
  if (specifier.startsWith(".")) {
    const candidate = new URL(specifier.replace(/\.js$/, ".ts"), context.parentURL);
    if (existsSync(candidate)) return next(candidate.href, context);
    if (existsSync(new URL(candidate.href + ".ts"))) return next(candidate.href + ".ts", context);
  }
  return next(specifier, context);
} });
const { RenderJob } = await import("../workers/hyperframes/src/RenderJob.ts");
const { onRequest } = await import("../functions/api/hyperframes/[[path]].ts");

function harness(status = "rendering", containerFetch = async () => new Response("{}")) {
  const state = new Map(), kv = new Map();
  kv.set("hf_job:test-job", JSON.stringify({ jobId: "test-job", status, progress: 92, createdAt: Date.now() }));
  const env = {
    PMIA_KV: { get: async key => kv.get(key) || null, put: async (key, value) => kv.set(key, value) },
    containerFetch,
  };
  const ctx = { storage: { get: async key => state.get(key), put: async (key, value) => state.set(key, structuredClone(value)) } };
  return { job: new RenderJob(ctx, env), env, state, kv };
}
const request = (route, body) => new Request(`https://render-job/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jobId: "test-job", ...body }) });

for (const count of [1, 2, 3, 6, 10]) test(`monta e renderiza ${count} cenas explícitas`, () => {
  const scenes = planScriptScenes("Uma história com começo, desenvolvimento e final.", 60, { sceneCount: count });
  assert.equal(scenes.length, count);
  const timeline = buildAdaptiveTimeline(60, count, true);
  assert.equal(timeline.length, count);
  assert.equal(timeline.at(-1).logicalEnd, 60);
  for (const slot of timeline) assert.ok(Math.abs(slot.logicalEnd - slot.logicalStart - 60 / count) < 0.001);
  const html = buildComposition("short-video-v1", { title: "Teste", width: 1080, height: 1920, durationSeconds: 60, scenes, equalSceneTiming: true });
  assert.ok(html.includes(`data-scene-count="${count}"`));
});

test("mantém os padrões editoriais e o manifesto de áudio", () => {
  assert.equal(planScriptScenes("Texto de teste.", 10).length, 3);
  assert.equal(buildAdaptiveTimeline(10)[0].logicalEnd, 2.5);
  const html = buildComposition("short-video-v1", { title: "Teste", width: 1080, height: 1920, durationSeconds: 10, narrationUrl: "https://example.com/voice.mp3" });
  assert.ok(html.includes('id="hf-audio-tracks"'));
  assert.ok(html.includes("https://example.com/voice.mp3"));
  assert.ok(!html.includes("<audio"));
});

test("cancelamento chama o container e callbacks atrasados não ressuscitam o job", async () => {
  const calls = [];
  const h = harness("rendering", async req => { calls.push(new URL(req.url).pathname); return new Response("{}"); });
  const response = await h.job.fetch(request("cancel"));
  assert.equal((await response.json()).job.status, "cancelled");
  assert.deepEqual(calls, ["/cancel"]);
  await h.job.fetch(request("progress", { step: "finalizando codec", progress: 94 }));
  await h.job.setStatus("test-job", { status: "completed" });
  assert.equal(h.state.get("job").status, "cancelled");
});

test("não diz cancelado quando o container recusa; permite tentar novamente", async () => {
  let fail = true;
  const h = harness("rendering", async () => new Response("{}", { status: fail ? 500 : 200 }));
  assert.equal((await h.job.fetch(request("cancel"))).status, 502);
  assert.equal(h.state.get("job").status, "cancelling");
  fail = false;
  assert.equal((await (await h.job.fetch(request("cancel"))).json()).job.status, "cancelled");
});

test("progresso concorrente nunca sobrescreve conclusão", async () => {
  const h = harness();
  await Promise.all([h.job.setStatus("test-job", { status: "completed", progress: 100 }), h.job.fetch(request("progress", { progress: 94 }))]);
  assert.equal(h.state.get("job").status, "completed");
  assert.equal(h.state.get("job").progress, 100);
});

test("consulta lê estado durável mesmo quando KV está atrasado", async () => {
  const h = harness();
  await h.job.setStatus("test-job", { status: "completed", progress: 100 });
  h.kv.set("hf_job:test-job", JSON.stringify({ jobId: "test-job", status: "rendering", progress: 92 }));
  const result = await h.job.fetch(new Request("https://render-job/status?jobId=test-job"));
  assert.equal((await result.json()).job.status, "completed");
});

test("não cancela vídeo já concluído", async () => {
  const h = harness("completed", async () => { throw new Error("Não deve chamar container"); });
  assert.equal((await (await h.job.fetch(request("cancel"))).json()).job.status, "completed");
});

test("endpoint cancel continua protegido por autenticação", async () => {
  const h = harness();
  const response = await onRequest({ request: request("render/test-job/cancel"), env: { ...h.env, HYPERFRAMES_ENABLED: "true" }, params: { path: ["render", "test-job", "cancel"] } });
  assert.equal(response.status, 401);
});

test("prazo encerra subprocesso de verdade", async () => {
  const start = Date.now();
  const result = await run(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { timeoutMs: 100 });
  assert.equal(result.matouPorTempo, true);
  assert.ok(Date.now() - start < 3000);
});

test("cancelamento encerra subprocesso sem simular timeout", async () => {
  const controller = new AbortController();
  const pending = run(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { signal: controller.signal });
  controller.abort();
  const result = await pending;
  assert.notEqual(result.code, 0);
  assert.equal(result.matouPorTempo, false);
});

test("prazo mata também descendentes que mantêm stdout aberto", async () => {
  const result = await run(process.execPath, ["-e", `
    require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', 1, 2] });
    setInterval(() => {}, 1000);
  `], { timeoutMs: 150 });
  assert.equal(result.matouPorTempo, true);
});

test("API autenticada encaminha cancelamento ao Worker", async context => {
  const calls = [];
  context.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, method: init.method });
    return Response.json({ job: { jobId: "test-job", status: "cancelled" } });
  });
  const h = harness();
  const req = new Request("https://app/api/hyperframes/render/test-job/cancel", { method: "POST", headers: { authorization: "Bearer test-only" } });
  const env = { ...h.env, MCP_ACCESS_TOKEN: "test-only", HYPERFRAMES_ENABLED: "true", HYPERFRAMES_WORKER_URL: "https://renderer.example", HYPERFRAMES_SECRET: "mock-only" };
  const result = await onRequest({ request: req, env, params: { path: ["render", "test-job", "cancel"] } });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).job.status, "cancelled");
  assert.deepEqual(calls, [{ url: "https://renderer.example/jobs/test-job/cancel", method: "POST" }]);
});

test("API prioriza status atual e não esconde falha de consulta", async context => {
  let fail = false;
  context.mock.method(globalThis, "fetch", async () => fail ? new Response("", { status: 503 }) : Response.json({ job: { jobId: "test-job", status: "completed" } }));
  const h = harness();
  const req = new Request("https://app/api/hyperframes/render/test-job", { headers: { authorization: "Bearer test-only" } });
  const env = { ...h.env, MCP_ACCESS_TOKEN: "test-only", HYPERFRAMES_ENABLED: "true", HYPERFRAMES_WORKER_URL: "https://renderer.example", HYPERFRAMES_SECRET: "mock-only" };
  const result = await onRequest({ request: req, env, params: { path: ["render", "test-job"] } });
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal((await result.json()).job.status, "completed");
  fail = true;
  assert.equal((await onRequest({ request: req, env, params: { path: ["render", "test-job"] } })).status, 502);
});
