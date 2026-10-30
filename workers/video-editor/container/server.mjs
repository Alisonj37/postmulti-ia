import { controlled, executionSignal } from "./executionControl.mjs";
// The Container's own HTTP server. Cloudflare routes requests from the
// Durable Object (see ../src/VideoJob.ts) to whatever port this listens on.
// Stays a stateless executor on purpose: it has no KV/R2 access of its own
// (those bindings live on the Worker/DO side) — it downloads whatever
// assets a job needs, runs the ffmpeg pipeline, and streams the result
// back in the HTTP response. The DO is the one that persists progress and
// the final file.

import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";

import { buildFfmpegArgsForOperation, buildConcatClipsArgs } from "../dist/ffmpegOps.js";
import { buildAssSubtitles } from "../dist/ass.js";
import { assetUrlFor, toResolvedOperation } from "../dist/resolveJobOperation.js";
import { fetchFileBuffer, looksLikeVideoContainer, looksLikeImage } from "../dist/download.js";
import { durationProbeArgs, parseDuration, silenceDetectArgs, parseSilenceIntervals, computeKeepSegments } from "../dist/silenceDetect.js";
import { dimensionProbeArgs, parseDimensions, imageToVideoClipArgs } from "../dist/imageClip.js";
import { probeStreamsArgs, parseStreamInfo, needsNormalization, normalizeClipArgs } from "../dist/normalize.js";
import { audioExtractArgs, WHISPER_MAX_BYTES, NO_AUDIO_MESSAGE, parseWhisperWords, parseWhisperTranscription } from "../dist/audioExtract.js";

/**
 * Transcreve a fala do vídeo aqui dentro, no job assíncrono. Extrai o áudio
 * com o ffmpeg local (sem subir nada para o Cloudinary) e manda só ele para o
 * Whisper — é o que tira essa etapa pesada de dentro da Pages Function, onde
 * ela estourava o limite da Cloudflare e travava o job antes mesmo de existir.
 *
 * Devolve as palavras (para queimar a legenda) E o texto completo/idioma —
 * antes só as palavras saíam daqui, e quem chamava add_subtitles_to_video
 * nunca via o que foi dito de verdade no vídeo.
 */
async function transcribeWords(videoPath, workDir, openaiKey) {
  const info = parseStreamInfo((await runFfprobe(probeStreamsArgs(videoPath), "legenda: checar áudio")).stdout);
  if (!info.hasAudio) throw new Error(NO_AUDIO_MESSAGE);

  const audioPath = join(workDir, "transcribe.mp3");
  await runFfmpeg(audioExtractArgs(videoPath, audioPath), "legenda: extrair áudio");

  const audio = await readFile(audioPath);
  if (audio.byteLength > WHISPER_MAX_BYTES) {
    throw new Error(`O áudio extraído tem ${(audio.byteLength / 1024 / 1024).toFixed(1)} MB e o limite do Whisper é 25 MB. Use um vídeo mais curto.`);
  }

  const form = new FormData();
  form.append("file", new Blob([audio], { type: "audio/mpeg" }), "audio.mp3");
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");

  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${openaiKey}` },
    body: form,
  });
  if (!res.ok) throw new Error(`Whisper falhou ao transcrever: ${res.status} – ${await res.text().catch(() => "")}`);

  const data = await res.json();
  const words = parseWhisperWords(data);
  if (words.length === 0) throw new Error("Nenhuma fala foi detectada no vídeo — não há o que legendar.");
  return { words, transcription: parseWhisperTranscription(data) };
}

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
    const threadLimit=process.env.VPS_FFMPEG_THREADS;
    const boundedArgs=threadLimit ? ["-filter_threads", threadLimit, "-filter_complex_threads", threadLimit, ...args.slice(0,-1), "-threads", threadLimit, args.at(-1)] : args;
    return await execFileAsync("ffmpeg", boundedArgs, { signal: executionSignal(), maxBuffer: 1024 * 1024 * 64, timeout: FFMPEG_TIMEOUT_MS, killSignal: "SIGKILL" });
  } catch (e) {
    if (e && e.killed) {
      throw new Error(`ffmpeg travou (${label}) e foi encerrado após ${FFMPEG_TIMEOUT_MS / 1000}s sem terminar. Tente clipes menores ou uma transição mais simples (corte seco).`);
    }
    throw e;
  }
}

async function runFfprobe(args, label) {
  try {
    return await execFileAsync("ffprobe", args, { signal: executionSignal(), timeout: FFPROBE_TIMEOUT_MS, killSignal: "SIGKILL" });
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
async function resolveOperation(rawOp, workDir, index, currentInputPath, openaiKey, onStage, onTranscription) {
  if (rawOp.type === "burn_captions") {
    // Sem `words`, a transcrição acontece AQUI (etapa "transcribing"), em
    // cima do arquivo real do pipeline — não mais dentro do request HTTP que
    // só deveria criar o job.
    let words = rawOp.words;
    if (!Array.isArray(words) || words.length === 0) {
      if (!openaiKey) {
        throw new Error("Legenda automática precisa da chave da OpenAI (Whisper) configurada em Configurações.");
      }
      onStage?.("transcribing", "transcrevendo a fala do vídeo");
      const transcribed = await transcribeWords(currentInputPath, workDir, openaiKey);
      words = transcribed.words;
      await onTranscription?.(transcribed.transcription);
    }
    const assetPath = join(workDir, `captions-${index}.ass`);
    await writeFile(assetPath, buildAssSubtitles(words, rawOp.style));
    return { resolved: toResolvedOperation({ ...rawOp, words }, assetPath) };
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
    return { resolved: toResolvedOperation(rawOp, undefined, segments) };
  }

  // concat_transition é o único caso que combina DUAS entradas no mesmo
  // filtergraph, e os filtros concat/xfade exigem que elas casem em
  // resolução, SAR, frame rate, pixel format, timebase e presença de áudio.
  // Juntar um vídeo de celular com um baixado da web falha exatamente por
  // isso (e um clipe sem faixa de áudio faz o [1:a] apontar pra um stream
  // inexistente, abortando o ffmpeg). Então aqui: baixa, converte imagem em
  // clipe se for o caso, e normaliza os dois lados para os mesmos parâmetros
  // antes de deixar o filtro rodar. ffmpegOps.ts não muda — ele só vê dois
  // arquivos já compatíveis.
  if (rawOp.type === "concat_transition") {
    const url = assetUrlFor(rawOp);
    if (!url) return { resolved: toResolvedOperation(rawOp) };

    const { buffer } = await fetchFileBuffer(url);
    const rawAssetPath = join(workDir, `concat-raw-${index}`);
    await writeFile(rawAssetPath, buffer);

    // Parâmetros de referência: o que já está no pipeline manda.
    let target = parseStreamInfo((await runFfprobe(probeStreamsArgs(currentInputPath), "concat_transition: parâmetros do clipe atual")).stdout);
    let inputPath = currentInputPath;

    // Se o próprio clipe atual não tem áudio, o [0:a] do filtro também
    // quebra — então ele precisa ganhar uma trilha silenciosa antes.
    if (!target.hasAudio) {
      const fixedInput = join(workDir, `concat-base-${index}.mp4`);
      await runFfmpeg(normalizeClipArgs(currentInputPath, fixedInput, { ...target, hasAudio: true }, target), "concat_transition: normalizar clipe atual");
      inputPath = fixedInput;
      target = { ...target, hasAudio: true };
    }

    let assetPath = rawAssetPath;
    if (looksLikeImage(buffer)) {
      assetPath = join(workDir, `concat-${index}.mp4`);
      await runFfmpeg(
        imageToVideoClipArgs(rawAssetPath, assetPath, {
          width: target.width,
          height: target.height,
          durationSec: rawOp.nextClipImageDurationSec ?? 3,
          fps: target.fps,
        }),
        "concat_transition: converter imagem em clipe"
      );
    } else if (!looksLikeVideoContainer(buffer)) {
      throw new Error(`O arquivo baixado de ${url} não é um vídeo nem uma imagem reconhecida. Confirme que o link do próximo clipe está correto e acessível publicamente.`);
    }

    const clip = parseStreamInfo((await runFfprobe(probeStreamsArgs(assetPath), "concat_transition: parâmetros do próximo clipe")).stdout);
    if (needsNormalization(target, clip)) {
      const normalized = join(workDir, `concat-norm-${index}.mp4`);
      await runFfmpeg(normalizeClipArgs(assetPath, normalized, target, clip), "concat_transition: normalizar próximo clipe");
      assetPath = normalized;
    }

    return { resolved: toResolvedOperation(rawOp, assetPath), inputPath };
  }

  const url = assetUrlFor(rawOp);
  if (!url) return { resolved: toResolvedOperation(rawOp) };

  const assetPath = join(workDir, `${rawOp.type}-${index}.${ASSET_EXTENSION[rawOp.type]}`);
  await downloadTo(url, assetPath);
  return { resolved: toResolvedOperation(rawOp, assetPath) };
}

/**
 * Baixa um clipe (ou imagem) e o deixa igual ao `target` em resolução, fps,
 * pixel format e faixa de áudio — que é o que o concat/xfade exige das duas
 * entradas para não abortar.
 */
async function prepareClip(clip, workDir, index, target) {
  const { buffer } = await fetchFileBuffer(clip.url);
  const rawPath = join(workDir, `clip-raw-${index}`);
  await writeFile(rawPath, buffer);

  let path = rawPath;
  if (looksLikeImage(buffer)) {
    path = join(workDir, `clip-img-${index}.mp4`);
    await runFfmpeg(
      imageToVideoClipArgs(rawPath, path, {
        width: target.width,
        height: target.height,
        durationSec: clip.imageDurationSec ?? 3,
        fps: target.fps,
      }),
      `clipe ${index + 1}: converter imagem`
    );
  } else if (!looksLikeVideoContainer(buffer)) {
    throw new Error(`O arquivo baixado de ${clip.url} não é um vídeo nem uma imagem reconhecida.`);
  }

  const info = parseStreamInfo((await runFfprobe(probeStreamsArgs(path), `clipe ${index + 1}: parâmetros`)).stdout);
  if (needsNormalization(target, info)) {
    const normalized = join(workDir, `clip-norm-${index}.mp4`);
    await runFfmpeg(normalizeClipArgs(path, normalized, target, info), `clipe ${index + 1}: normalizar`);
    path = normalized;
  }

  const { stdout } = await runFfprobe(durationProbeArgs(path), `clipe ${index + 1}: duração`);
  return { path, duration: parseDuration(stdout) };
}

/**
 * Junta todos os clipes numa passada só.
 *
 * O caro aqui NÃO é o ffmpeg final e sim recodificar o acumulado a cada
 * junção, que era o que a cadeia de concat_transition fazia. Preparando cada
 * clipe uma vez e juntando tudo de uma vez, o custo passa a crescer em linha
 * reta com o número de clipes em vez de ao quadrado.
 */
async function runConcatClips(rawOp, workDir, index, currentInputPath, onStep, opLabel) {
  let target = parseStreamInfo((await runFfprobe(probeStreamsArgs(currentInputPath), "juntar: parâmetros do primeiro clipe")).stdout);
  let basePath = currentInputPath;

  // Sem faixa de áudio no primeiro clipe, o [0:a] do filtro aponta para um
  // stream inexistente e o ffmpeg aborta.
  if (!target.hasAudio) {
    const fixed = join(workDir, `concat-base-${index}.mp4`);
    await runFfmpeg(normalizeClipArgs(currentInputPath, fixed, { ...target, hasAudio: true }, target), "juntar: dar áudio ao primeiro clipe");
    basePath = fixed;
    target = { ...target, hasAudio: true };
  }

  const baseDuration = parseDuration((await runFfprobe(durationProbeArgs(basePath), "juntar: duração do primeiro clipe")).stdout);
  const paths = [basePath];
  const durations = [baseDuration];

  for (let i = 0; i < rawOp.clips.length; i++) {
    onStep?.(`${opLabel} — preparando clipe ${i + 2} de ${rawOp.clips.length + 1}`, "rendering");
    const prepared = await prepareClip(rawOp.clips[i], workDir, i, target);
    paths.push(prepared.path);
    durations.push(prepared.duration);
  }

  onStep?.(`${opLabel} — juntando ${paths.length} clipes`, "rendering");
  const outputPath = join(workDir, `step-${index}.mp4`);
  await runFfmpeg(
    buildConcatClipsArgs(outputPath, {
      paths,
      durations,
      // Uma transição por junção: cada clipe pode trazer a sua, e quem não
      // trouxer usa a do topo da operação.
      transitions: rawOp.clips.map((c) => c.transition ?? rawOp.transition ?? "cut"),
      transitionDurationSec: rawOp.transitionDurationSec,
    }),
    "juntar clipes"
  );
  return outputPath;
}

async function runJob(body, onStep, onTranscription) {
  const workDir = await mkdtemp(join(tmpdir(), "vjob-"));
  const onStage = (stage, step) => onStep?.(step, stage);
  try {
    onStage("downloading", "baixando o vídeo");
    const sourcePath = join(workDir, "source.mp4");
    await downloadSourceVideo(body.sourceUrl, sourcePath);

    let lastOutput = sourcePath;
    for (let i = 0; i < body.operations.length; i++) {
      const rawOp = body.operations[i];
      const opLabel = `operação ${i + 1}/${body.operations.length}: ${rawOp.type}`;
      onStep?.(opLabel, "rendering");

      // concat_clips combina N entradas de uma vez — não passa pelo caminho de
      // "uma entrada, uma saída" das outras operações.
      if (rawOp.type === "concat_clips") {
        lastOutput = await runConcatClips(rawOp, workDir, i, lastOutput, onStep, opLabel);
        continue;
      }

      // `inputPath` pode diferir de `lastOutput` quando a resolução da
      // operação precisou reescrever o próprio arquivo de entrada (ex.:
      // concat_transition adicionando trilha de áudio silenciosa a um clipe
      // mudo, sem a qual o filtergraph aborta).
      const { resolved, inputPath } = await resolveOperation(rawOp, workDir, i, lastOutput, body.openaiKey, onStage, onTranscription);
      const outputPath = join(workDir, `step-${i}.mp4`);
      await runFfmpeg(buildFfmpegArgsForOperation(inputPath ?? lastOutput, outputPath, resolved), rawOp.type);
      lastOutput = outputPath;
    }

    // Devolve o CAMINHO, não os bytes. Ler o vídeo inteiro para a memória
    // aqui (readFile) somava mais uma cópia do arquivo à RAM do Container e
    // era um dos caminhos para o "Container suddenly disconnected" (OOM) —
    // quem chama transmite o arquivo em streaming e só então apaga o workDir.
    return { resultPath: lastOutput, workDir };
  } catch (e) {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
}

const server = createServer(controlled(async (req, res) => {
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
      const pingProgress = (payload) => {
        // Best-effort progress ping — a failed callback shouldn't abort the job.
        // Devolve a Promise (em vez de disparar e esquecer) para quem precisa
        // que o dado chegue no KV antes de seguir — hoje só o ping de
        // transcrição usa isso; os de step/stage continuam sem aguardar.
        if (!body.progressCallbackUrl) return Promise.resolve();
        return fetch(body.progressCallbackUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(body.progressCallbackSecret ? { authorization: `Bearer ${body.progressCallbackSecret}` } : {}),
          },
          body: JSON.stringify({ jobId: body.jobId, ...payload }),
        }).catch(() => {});
      };
      const { resultPath, workDir } = await runJob(
        body,
        (step, stage) => pingProgress({ step, stage }),
        // O /run só devolve o vídeo em bytes — este ping de progresso é o
        // único jeito do transcript sair do Container antes disso. AGUARDA
        // (diferente do ping de step, cosmético) porque senão o job pode
        // terminar e escrever o registro final "done" no KV antes do
        // transcript chegar — e o handler de progresso se recusa a mexer
        // num job que já terminou, então a transcrição chegaria tarde
        // demais e seria descartada em silêncio.
        (transcription) => pingProgress({ transcription }),
      );
      // Streaming em vez de carregar o mp4 inteiro na RAM: o pico de memória
      // passa a ser o tamanho do buffer do stream (64 KB), não o do vídeo.
      const { size } = await stat(resultPath);
      res.writeHead(200, { "content-type": "video/mp4", "content-length": String(size) });
      await pipeline(createReadStream(resultPath), res);
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    } catch (e) {
      if(res.headersSent || res.destroyed) {res.destroy();return;}
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido", jobId: body.jobId ?? randomUUID() }));
    }
    return;
  }

  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "not found" }));
}));

server.listen(PORT, () => {
  console.log(`video-editor container listening on :${PORT}`);
});

