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

import { buildFfmpegArgsForOperation } from "../dist/ffmpegOps.js";
import { buildAssSubtitles } from "../dist/ass.js";
import { assetUrlFor, toResolvedOperation } from "../dist/resolveJobOperation.js";
import { fetchFileBuffer, looksLikeVideoContainer, looksLikeImage } from "../dist/download.js";
import { durationProbeArgs, parseDuration, silenceDetectArgs, parseSilenceIntervals, computeKeepSegments } from "../dist/silenceDetect.js";
import { dimensionProbeArgs, parseDimensions, imageToVideoClipArgs } from "../dist/imageClip.js";

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT || 8080);

const ASSET_EXTENSION = { watermark: "png", audio_track: "mp3" };

// Without a per-process ceiling, a genuinely stuck ffmpeg invocation (e.g.
// the xfade filter waiting forever for frames past end-of-stream on a
// malformed/edge-case input) silently burns the WHOLE 8-minute Worker-side
// container timeout (see VideoJob.ts's CONTAINER_TIMEOUT_MS) before the job
// ever reports an error — from the UI it just looks like "operação i/N"
// never advancing. Killing the specific hung ffmpeg call fast surfaces a
// clear, specific error instead.
const FFMPEG_TIMEOUT_MS = 6 * 60 * 1000;
const FFPROBE_TIMEOUT_MS = 30 * 1000;

async function runFfmpeg(args, label) {
  try {
    return await execFileAsync("ffmpeg", args, { maxBuffer: 1024 * 1024 * 64, timeout: FFMPEG_TIMEOUT_MS, killSignal: "SIGKILL" });
  } catch (e) {
    if (e && e.killed) {
      throw new Error(`ffmpeg travou (${label}) e foi encerrado após ${FFMPEG_TIMEOUT_MS / 1000}s sem terminar. Tente clipes menores ou uma transição mais simples (corte seco).`);
    }
    throw e;
  }
}

async function runFfprobe(args, label) {
  try {
    return await execFileAsync("ffprobe", args, { timeout: FFPROBE_TIMEOUT_MS, killSignal: "SIGKILL" });
  } catch (e) {
    if (e && e.killed) {
      throw new Error(`ffprobe travou (${label}) e foi encerrado após ${FFPROBE_TIMEOUT_MS / 1000}s sem terminar — o arquivo pode estar corrompido.`);
    }
    throw e;
  }
}

async function downloadTo(url, destPath) {
  const { buffer } = await fetchFileBuffer(url);
  await writeFile(destPath, buffer);
  return destPath;
}

// The source video gets an extra check the other assets don't: a bad
// download here (e.g. Google Drive's HTML interstitial slipping through, or
// a truncated file) would otherwise reach ffmpeg as a bare "moov atom not
// found"/"invalid data" crash instead of a message that says what happened.
async function downloadSourceVideo(url, destPath) {
  const { buffer } = await fetchFileBuffer(url);
  if (!looksLikeVideoContainer(buffer)) {
    throw new Error(
      `O arquivo baixado de ${url} não é um vídeo válido (formato não reconhecido). Confirme que o link aponta direto para o arquivo de vídeo e que ele está acessível publicamente.`
    );
  }
  await writeFile(destPath, buffer);
  return destPath;
}

// silence_trim needs to inspect the ACTUAL current pipeline file (whatever
// the previous operation produced), not just a remote URL — so resolution
// can't happen for every operation up front like the other asset downloads
// do; it needs to know what the pipeline's current input is at the point
// each operation runs. That's why runJob below interleaves resolve → build
// args → execute per operation instead of resolving the whole list first.
async function resolveOperation(rawOp, workDir, index, currentInputPath) {
  if (rawOp.type === "burn_captions") {
    const assetPath = join(workDir, `captions-${index}.ass`);
    await writeFile(assetPath, buildAssSubtitles(rawOp.words, rawOp.style));
    return toResolvedOperation(rawOp, assetPath);
  }

  if (rawOp.type === "silence_trim") {
    const { stdout } = await runFfprobe(durationProbeArgs(currentInputPath), "silence_trim: duração");
    const totalDuration = parseDuration(stdout);
    const { stderr } = await runFfmpeg(
      silenceDetectArgs(currentInputPath, rawOp.thresholdDb ?? -30, rawOp.minSilenceDurationSec ?? 0.5),
      "silence_trim: detecção de silêncio"
    );
    const segments = computeKeepSegments(totalDuration, parseSilenceIntervals(stderr), { paddingSec: rawOp.paddingSec ?? 0.15 });
    if (segments.length === 0) {
      throw new Error("O vídeo inteiro foi detectado como silêncio — ajuste os parâmetros de corte de silêncio (threshold/duração mínima).");
    }
    return toResolvedOperation(rawOp, undefined, segments);
  }

  // concat_transition's nextClipUrl can point at a still image instead of a
  // video — detect that from the actual downloaded bytes (not the URL/
  // extension, which lies) and convert it into a short silent video clip
  // matching the current pipeline's own resolution before the normal
  // concat/xfade filter ever runs. ffmpegOps.ts's concat_transition case
  // stays untouched: it only ever sees a valid video assetPath.
  if (rawOp.type === "concat_transition") {
    const url = assetUrlFor(rawOp);
    if (!url) return toResolvedOperation(rawOp);

    const { buffer } = await fetchFileBuffer(url);
    const rawAssetPath = join(workDir, `concat-raw-${index}`);
    await writeFile(rawAssetPath, buffer);

    let assetPath = rawAssetPath;
    if (looksLikeImage(buffer)) {
      const { stdout } = await runFfprobe(dimensionProbeArgs(currentInputPath), "concat_transition: dimensões");
      const { width, height } = parseDimensions(stdout);
      assetPath = join(workDir, `concat-${index}.mp4`);
      await runFfmpeg(
        imageToVideoClipArgs(rawAssetPath, assetPath, { width, height, durationSec: rawOp.nextClipImageDurationSec ?? 3 }),
        "concat_transition: converter imagem em clipe"
      );
    } else if (!looksLikeVideoContainer(buffer)) {
      throw new Error(`O arquivo baixado de ${url} não é um vídeo nem uma imagem reconhecida. Confirme que o link do próximo clipe está correto e acessível publicamente.`);
    }

    return toResolvedOperation(rawOp, assetPath);
  }

  const url = assetUrlFor(rawOp);
  if (!url) return toResolvedOperation(rawOp);

  const assetPath = join(workDir, `${rawOp.type}-${index}.${ASSET_EXTENSION[rawOp.type]}`);
  await downloadTo(url, assetPath);
  return toResolvedOperation(rawOp, assetPath);
}

async function runJob(body, onStep) {
  const workDir = await mkdtemp(join(tmpdir(), "vjob-"));
  try {
    const sourcePath = join(workDir, "source.mp4");
    await downloadSourceVideo(body.sourceUrl, sourcePath);

    let lastOutput = sourcePath;
    for (let i = 0; i < body.operations.length; i++) {
      const rawOp = body.operations[i];
      onStep?.(`operação ${i + 1}/${body.operations.length}: ${rawOp.type}`);
      const resolved = await resolveOperation(rawOp, workDir, i, lastOutput);
      const outputPath = join(workDir, `step-${i}.mp4`);
      await runFfmpeg(buildFfmpegArgsForOperation(lastOutput, outputPath, resolved), rawOp.type);
      lastOutput = outputPath;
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
            headers: {
              "content-type": "application/json",
              ...(body.progressCallbackSecret ? { authorization: `Bearer ${body.progressCallbackSecret}` } : {}),
            },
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
