// The Container's own HTTP server. Cloudflare routes requests from the
// Durable Object (see ../src/VideoJob.ts) to whatever port this listens on.
// Stays a stateless executor on purpose: it has no KV/R2 access of its own
// (those bindings live on the Worker/DO side) — it downloads whatever
// assets a job needs, runs the ffmpeg pipeline, and streams the result
// back in the HTTP response. The DO is the one that persists progress and
// the final file.

import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";

import { planFfmpegPipeline } from "../dist/ffmpegOps.js";
import { buildAssSubtitles } from "../dist/ass.js";

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT || 8080);

/** One job's operation as sent over the wire — remote references instead of the local paths planFfmpegPipeline expects. */
// { type: "burn_captions", words, style } — no asset to download, ass text is generated locally
// { type: "watermark", ..., assetUrl } / { type: "audio_track", ..., assetUrl } / { type: "concat_transition", ..., assetUrl, currentDurationSec }
// { type: "trim" } / { type: "raw_filter" } — no asset

async function downloadTo(url, destPath) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Falha ao baixar ${url}: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(destPath, buf);
  return destPath;
}

async function resolveOperation(rawOp, workDir, index) {
  switch (rawOp.type) {
    case "burn_captions": {
      const assPath = join(workDir, `captions-${index}.ass`);
      await writeFile(assPath, buildAssSubtitles(rawOp.words, rawOp.style));
      return { op: { type: "burn_captions", words: rawOp.words, style: rawOp.style }, assetPath: assPath };
    }
    case "watermark": {
      const assetPath = join(workDir, `watermark-${index}.png`);
      await downloadTo(rawOp.assetUrl, assetPath);
      return { op: { type: "watermark", imageUrl: rawOp.assetUrl, position: rawOp.position, opacity: rawOp.opacity }, assetPath };
    }
    case "audio_track": {
      const assetPath = join(workDir, `audio-${index}.mp3`);
      await downloadTo(rawOp.assetUrl, assetPath);
      return { op: { type: "audio_track", audioUrl: rawOp.assetUrl, mode: rawOp.mode, volume: rawOp.volume }, assetPath };
    }
    case "concat_transition": {
      const assetPath = join(workDir, `next-${index}.mp4`);
      await downloadTo(rawOp.assetUrl, assetPath);
      return {
        op: { type: "concat_transition", nextClipUrl: rawOp.assetUrl, transition: rawOp.transition, durationSec: rawOp.durationSec },
        assetPath,
        currentDurationSec: rawOp.currentDurationSec,
      };
    }
    case "trim":
      return { op: { type: "trim", start: rawOp.start, end: rawOp.end } };
    case "raw_filter":
      return { op: { type: "raw_filter", ffmpegArgs: rawOp.ffmpegArgs } };
    default:
      throw new Error(`Operação desconhecida: ${rawOp.type}`);
  }
}

async function runJob(body, onStep) {
  const workDir = await mkdtemp(join(tmpdir(), "vjob-"));
  try {
    const sourcePath = join(workDir, "source.mp4");
    await downloadTo(body.sourceUrl, sourcePath);

    const resolvedOps = [];
    for (let i = 0; i < body.operations.length; i++) {
      resolvedOps.push(await resolveOperation(body.operations[i], workDir, i));
    }

    const steps = planFfmpegPipeline(sourcePath, workDir, resolvedOps);
    let lastOutput = sourcePath;
    for (let i = 0; i < steps.length; i++) {
      onStep?.(`operação ${i + 1}/${steps.length}: ${body.operations[i].type}`);
      await execFileAsync("ffmpeg", steps[i].args, { maxBuffer: 1024 * 1024 * 64 });
      lastOutput = steps[i].outputPath;
    }

    return await readFile(lastOutput);
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
    return;
  }

  if (req.method === "POST" && req.url === "/run") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
    } catch {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "JSON inválido" }));
      return;
    }

    try {
      const resultBuffer = await runJob(body, (step) => {
        // Best-effort progress ping — a failed callback shouldn't abort the job.
        if (body.progressCallbackUrl) {
          fetch(body.progressCallbackUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jobId: body.jobId, step }),
          }).catch(() => {});
        }
      });
      res.writeHead(200, { "content-type": "video/mp4", "content-length": String(resultBuffer.length) });
      res.end(resultBuffer);
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido", jobId: body.jobId ?? randomUUID() }));
    }
    return;
  }

  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "not found" }));
});

server.listen(PORT, () => {
  console.log(`video-editor container listening on :${PORT}`);
});
