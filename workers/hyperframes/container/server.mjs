import { controlled, executionSignal } from "./executionControl.mjs";
// Servidor do container do HyperFrames.
//
// Mesmo contrato do workers/video-editor/container/server.mjs, que já roda em
// produção: o Durable Object manda o trabalho por HTTP, o container devolve o
// arquivo, e quem grava no R2 é o Worker. O container não conhece o R2 nem
// token de rede social nenhum — é a regra do plano (Fase 12) e é o que faz
// deste processo a peça mais burra e mais substituível do sistema.
//
// O QUE É DIFERENTE DAQUI PARA O EDITOR DE VÍDEO: o editor recebe URLs de
// mídia e monta comandos de ffmpeg. Aqui recebemos uma COMPOSIÇÃO — HTML que o
// HyperFrames abre no Chrome headless e captura quadro a quadro. Por isso este
// container tem navegador e o outro não.

import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdir, rm, writeFile, readFile, stat, copyFile, readdir } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { narrar, VOZES, VOZ_PADRAO, MAX_CARACTERES } from "./edgeTts.mjs";
import {
  finalizeArgs,
  hyperframesArgs,
  workersParaRender,
  instanteDaCapa,
  duracaoDaComposicao,
  parseFfprobe,
  probeWarnings,
  resolveRenderProfile,
} from "./renderProfile.mjs";
import { audioMixStage, fetchPublicAudio, finiteAudioInputArgs } from "./audioMix.mjs";
import { criarBatimento } from "./heartbeat.mjs";

const PORT = Number(process.env.PORT || 8080);

/** Raiz dos diretórios de trabalho. Um por job — ver limpeza no finally de renderJob. */
const TMP_ROOT = "/tmp/postmulti";

/**
 * Prazo de uma renderização.
 *
 * Sem isto, um Chrome que trava segura o container para sempre e a instância
 * nunca volta para a fila. O valor é generoso porque render é lento por
 * natureza; o que não pode é ser infinito.
 */
// O render agora é disparado por Queue/Worker, não por uma requisição Pages.
// Em standard-4, um final vertical de 60s mediu pouco mais de 10 minutos; o
// teto antigo matava um trabalho saudável perto do fim. Quatorze minutos
// cobrem 60s mantendo um limite finito para Chrome realmente travado.
const RENDER_TIMEOUT_MS = 14 * 60 * 1000;
const MAX_BUNDLED_FILE_BYTES = 16 * 1024 * 1024;

/**
 * Quanta memória este container REALMENTE tem, segundo o cgroup.
 *
 * O primeiro render na Cloudflare morreu por estouro de memória, e descobrir
 * isso custou uma investigação inteira. Expor o número no /ready transforma a
 * próxima suspeita numa leitura: dá para comparar o que o container acha que
 * tem com o que a plataforma prometeu.
 */
async function memoriaDoCgroup() {
  for (const caminho of ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]) {
    try {
      const bruto = (await readFile(caminho, "utf-8")).trim();
      if (bruto === "max") return "sem limite";
      const n = Number(bruto);
      if (Number.isFinite(n) && n > 0) return `${Math.round(n / 1024 / 1024)} MiB`;
    } catch {
      /* tenta o próximo caminho */
    }
  }
  return "desconhecida";
}

/** PRODUCER_HEADLESS_SHELL_PATH foi gravado pela build (ver Dockerfile). */
async function shellPathFromImage() {
  try {
    const env = await readFile("/etc/hyperframes.env", "utf-8");
    const m = env.match(/PRODUCER_HEADLESS_SHELL_PATH=(.+)/);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

/** Roda um comando e devolve saída + código, sem nunca deixar processo órfão. */
function run(cmd, args, { cwd, env, timeoutMs, onOutput } = {}) {
  return new Promise((resolve) => {
    const signal=executionSignal();
    if(signal?.aborted) return resolve({code:-1,stdout:"",stderr:"Cancelado",matouPorTempo:false});
    const filho = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, detached: true });
    const kill=()=>{try {process.kill(-filho.pid,"SIGKILL");} catch {filho.kill("SIGKILL");}};
    signal?.addEventListener("abort",kill,{once:true});
    filho.once("close",()=>signal?.removeEventListener("abort",kill));
    let stdout = "";
    let stderr = "";
    let matouPorTempo = false;

    const alarme = timeoutMs
      ? setTimeout(() => {
          matouPorTempo = true;
          // SIGKILL e não SIGTERM: Chrome e ffmpeg travados ignoram o pedido
          // educado, e é justamente o travado que precisamos matar.
          kill();
        }, timeoutMs)
      : null;

    filho.stdout?.on("data", (d) => {
      const text = d.toString();
      stdout += text;
      onOutput?.(text);
    });
    filho.stderr?.on("data", (d) => {
      const text = d.toString();
      stderr += text;
      onOutput?.(text);
    });
    filho.on("error", (e) => {
      if (alarme) clearTimeout(alarme);
      resolve({ code: -1, stdout, stderr: `${stderr}\n${e.message}`, matouPorTempo });
    });
    filho.on("close", (code) => {
      if (alarme) clearTimeout(alarme);
      resolve({ code, stdout, stderr, matouPorTempo });
    });
  });
}

async function probeOutput(outputPath) {
  const result = await run(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration,size,bit_rate:stream=codec_type,codec_name,width,height,pix_fmt,avg_frame_rate,r_frame_rate,bit_rate,sample_rate",
      "-of",
      "json",
      outputPath,
    ],
    { timeoutMs: 30_000 },
  );
  if (result.code !== 0) throw new Error(`ffprobe falhou (${result.code}): ${result.stderr.slice(-800)}`);
  return parseFfprobe(JSON.parse(result.stdout));
}

async function measuredAudioDuration(bytes) {
  const file = path.join(TMP_ROOT, `tts-${randomUUID()}.mp3`);
  await mkdir(TMP_ROOT, { recursive: true });
  try {
    await writeFile(file, bytes);
    const result = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file], { timeoutMs: 15_000 });
    const seconds = Number(result.stdout.trim());
    return result.code === 0 && Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  } finally {
    await rm(file, { force: true }).catch(() => {});
  }
}

function progressFromOutput(text) {
  let latest = null;
  const framePattern = /(?:Capturing|Streaming|composite) frame\s+(\d+)\/(\d+)/gi;
  for (const match of text.matchAll(framePattern)) {
    const current = Number(match[1]);
    const total = Number(match[2]);
    if (total > 0) latest = 20 + Math.round((current / total) * 70);
  }
  return latest === null ? null : Math.max(20, Math.min(90, latest));
}

/**
 * Versões anteriores do HyperFrames têm um defeito no mux interno quando a composição
 * contém <audio>: os quadros são capturados, mas a etapa final pode truncar ou
 * nunca terminar. A composição manda um manifesto JSON; capturamos vídeo puro
 * e criamos a única faixa AAC aqui, com FFmpeg.
 */
const MAX_AUDIO_TRACKS = 12;
const MAX_AUDIO_BYTES = 32 * 1024 * 1024;

function audioManifest(html, totalSeconds) {
  const found = String(html).match(/<script id="hf-audio-tracks" type="application\/json">([\s\S]*?)<\/script>/);
  if (!found) return [];
  let raw;
  try {
    raw = JSON.parse(found[1]);
  } catch {
    throw new Error("Manifesto de áudio inválido na composição.");
  }
  if (!Array.isArray(raw)) throw new Error("Manifesto de áudio inválido: esperada uma lista.");
  if (raw.length > MAX_AUDIO_TRACKS) throw new Error(`A composição tem ${raw.length} faixas; o limite é ${MAX_AUDIO_TRACKS}.`);

  return raw.map((item, index) => {
    const src = typeof item?.src === "string" ? item.src.trim() : "";
    const start = Number(item?.start);
    const duration = Number(item?.duration);
    const volume = Number(item?.volume);
    const bundled = src.startsWith("./");
    if (!bundled) {
      let parsed;
      try { parsed = new URL(src); } catch { throw new Error(`URL inválida na faixa ${index + 1}.`); }
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error(`URL não permitida na faixa ${index + 1}.`);
    }
    if (bundled && (src.includes("..") || src.includes("\\\\"))) throw new Error(`Arquivo local inválido na faixa ${index + 1}.`);
    if (!Number.isFinite(start) || start < 0 || !Number.isFinite(duration) || duration <= 0) {
      throw new Error(`Tempo inválido na faixa ${index + 1}.`);
    }
    return {
      src,
      start: Math.min(start, totalSeconds),
      duration: Math.min(duration, totalSeconds),
      volume: Number.isFinite(volume) ? Math.max(0, Math.min(volume, 2)) : 1,
      kind: item?.kind === "narration" || item?.kind === "music" ? item.kind : "media",
      loop: item?.loop === true,
    };
  }).filter((track) => track.duration > 0 && track.start < totalSeconds);
}

async function downloadAudio(track, destination, projectDir) {
  if (track.src.startsWith("./")) {
    const source = path.resolve(projectDir, track.src);
    if (!source.startsWith(projectDir + path.sep)) throw new Error("Arquivo local de áudio inválido.");
    try {
      const info = await stat(source);
      if (info.size === 0 || info.size > MAX_AUDIO_BYTES) throw new Error("tem tamanho inválido");
      await copyFile(source, destination);
      return;
    } catch (error) {
      throw new Error(`Não consegui abrir uma faixa de áudio local: ${error instanceof Error ? error.message : "erro"}`);
    }
  }
  const control = new AbortController();
  const alarm = setTimeout(() => control.abort(), 60_000);
  try {
    const response = await fetchPublicAudio(track.src, { signal: control.signal });
    if (!response.ok) throw new Error(`não respondeu (${response.status})`);
    const advertised = Number(response.headers.get("content-length") || 0);
    if (advertised > MAX_AUDIO_BYTES) throw new Error("passa de 32 MiB");
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_AUDIO_BYTES) throw new Error("tem tamanho inválido");
    await writeFile(destination, bytes);
  } catch (error) {
    throw new Error(`Não consegui baixar uma faixa de áudio: ${error instanceof Error ? error.message : "erro"}`);
  } finally {
    clearTimeout(alarm);
  }
}

async function muxAudio(videoPath, tracks, totalSeconds, profile, workDir, outputPath) {
  const localTracks = [];
  for (const [index, track] of tracks.entries()) {
    const file = path.join(workDir, `audio-${index}.bin`);
    await downloadAudio(track, file, path.join(workDir, "project"));
    localTracks.push({ ...track, file });
  }

  const args = ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", videoPath];
  for (const track of localTracks) {
    // Cada entrada recebe o próprio -t. Só atrim na saída não encerra o
    // demuxer de uma música em loop e foi isso que deixava o job infinito.
    args.push(...finiteAudioInputArgs(track, track.file));
  }
  // Uma faixa de silêncio com duração exata mantém a stream AAC até o último
  // quadro sem depender de apad — a combinação apad+adelay quebra no FFmpeg 7.
  args.push("-f", "lavfi", "-t", totalSeconds.toFixed(3), "-i", "anullsrc=r=48000:cl=mono");

  const filters = localTracks.map((track, index) => {
    const input = index + 1;
    const delay = Math.round(track.start * 1000);
    return `[${input}:a]atrim=0:${track.duration.toFixed(3)},asetpts=PTS-STARTPTS,volume=${track.volume.toFixed(3)},adelay=${delay}:all=1[a${index}]`;
  });
  const silentInput = localTracks.length + 1;
  filters.push(`[${silentInput}:a]atrim=0:${totalSeconds.toFixed(3)}[silence]`);
  const labels = [...localTracks.map((_, index) => `[a${index}]`), "[silence]"].join("");
  filters.push(`${labels}amix=inputs=${localTracks.length + 1}:duration=longest:dropout_transition=0,atrim=0:${totalSeconds.toFixed(3)}[mixed]`);

  args.push(
    "-filter_complex", filters.join(";"),
    "-map", "0:v:0",
    "-map", "[mixed]",
    "-c:v", "copy",
    "-c:a", "aac",
    "-ar", String(profile.audioSampleRate),
    "-b:a", profile.audioBitrate,
    // Segunda trava: mesmo que um codec ignore o limite da entrada, o mux
    // encerra junto do vídeo e nunca fica esperando uma faixa em loop.
    "-shortest",
    "-t", totalSeconds.toFixed(3),
    "-movflags", "+faststart",
    outputPath,
  );
  const result = await run("ffmpeg", args, { timeoutMs: 3 * 60 * 1000 });
  if (result.matouPorTempo) {
    throw new Error("A mixagem de narração/música passou de 180s e foi interrompida. Verifique as URLs de áudio e tente novamente.");
  }
  if (result.code !== 0) throw new Error(`FFmpeg não conseguiu mixar o áudio (${result.code}): ${result.stderr.slice(-1500)}`);
}

/** Existe e responde? Usado pelo /ready. */
async function checa(cmd, args) {
  const r = await run(cmd, args, { timeoutMs: 15_000 });
  return r.code === 0;
}

/**
 * Renderiza uma composição.
 *
 * O diretório de trabalho é exclusivo do job e some no finally MESMO EM ERRO —
 * um container que acumula projetos de renders falhados enche o disco e passa
 * a falhar por um motivo que não tem nada a ver com o vídeo pedido.
 */
/** Onde o Dockerfile deixa o GSAP, pronto para acompanhar cada composição. */
const GSAP_PATH = "/app-gsap.min.js";

// ── CAPA DO VÍDEO ─────────────────────────────────────────────────────
//
// Cada vídeo precisa de uma capa própria, com a cara do assunto. Antes o
// RenderJob desenhava sempre o mesmo SVG azul com o título — todas as capas da
// biblioteca iguais. Agora a capa é um QUADRO DO PRÓPRIO VÍDEO: a imagem, o
// título e as cores que a pessoa escolheu para aquele tema.
//
// Ela fica FORA do diretório do job (que é apagado assim que o MP4 termina de
// ser enviado) e o RenderJob busca em seguida por GET /cover/<jobId>. Capas
// esquecidas somem sozinhas depois de uma hora.
const CAPAS_DIR = path.join(TMP_ROOT, "_capas");
const CAPA_VALIDADE_MS = 60 * 60 * 1000;

function caminhoDaCapa(jobId) {
  const seguro = String(jobId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  return seguro ? path.join(CAPAS_DIR, `${seguro}.jpg`) : null;
}

async function limparCapasAntigas() {
  try {
    const agora = Date.now();
    for (const nome of await readdir(CAPAS_DIR)) {
      const arquivo = path.join(CAPAS_DIR, nome);
      const info = await stat(arquivo).catch(() => null);
      if (info && agora - info.mtimeMs > CAPA_VALIDADE_MS) await rm(arquivo, { force: true }).catch(() => {});
    }
  } catch {
    // Pasta ainda não existe: nada a limpar.
  }
}

/** Melhor-esforço: sem capa, o RenderJob cai no SVG de reserva e o vídeo sai igual. */
async function extrairCapa(videoPath, jobId, duracao) {
  const destino = caminhoDaCapa(jobId);
  if (!destino) return;
  try {
    await mkdir(CAPAS_DIR, { recursive: true });
    await limparCapasAntigas();
    const r = await run(
      "ffmpeg",
      ["-nostdin", "-hide_banner", "-loglevel", "error", "-ss", String(instanteDaCapa(duracao)), "-i", videoPath, "-frames:v", "1", "-q:v", "3", "-y", destino],
      { timeoutMs: 30_000 },
    );
    if (r.code !== 0) console.warn(JSON.stringify({ event: "cover_failed", jobId, stderr: String(r.stderr || "").slice(-300) }));
  } catch (e) {
    console.warn(JSON.stringify({ event: "cover_failed", jobId, message: e instanceof Error ? e.message : String(e) }));
  }
}

async function renderJob(body, aoProgredir) {
  const jobId = body.jobId || randomUUID();
  const workDir = path.join(TMP_ROOT, jobId);
  const projectDir = path.join(workDir, "project");
  const rawPath = path.join(workDir, "hyperframes.mp4");
  const outPath = path.join(workDir, "output.mp4");

  const batimento = criarBatimento(aoProgredir);

  try {
    await mkdir(projectDir, { recursive: true });

    if (typeof body.html !== "string" || body.html.trim() === "") {
      throw new Error("A composição veio vazia: 'html' é obrigatório.");
    }
    await writeFile(path.join(projectDir, "index.html"), body.html, "utf-8");

    // O GSAP acompanha toda composição. Ele vem da imagem, não de um CDN: o
    // renderizador percorre o vídeo movendo a timeline do GSAP, e sem ela só a
    // primeira cena é pintada. Falta dele devolveria vídeo preto sem erro
    // nenhum, então a ausência vira falha explícita aqui.
    try {
      await copyFile(GSAP_PATH, path.join(projectDir, "gsap.min.js"));
    } catch (erro) {
      throw new Error(
        `A imagem não tem o GSAP em ${GSAP_PATH} — sem ele o vídeo sairia sem timeline, com uma cena só. (${erro.message})`,
      );
    }

    // Arquivos auxiliares da composição (css, dados). Mídia grande NÃO vem por
    // aqui: vem por URL, que o próprio HyperFrames busca.
    for (const [nome, conteudo] of Object.entries(body.files || {})) {
      const destino = path.join(projectDir, nome);
      // Impede que "../../etc/x" escape do diretório do job.
      if (!destino.startsWith(projectDir + path.sep)) {
        throw new Error(`Caminho de arquivo inválido na composição: ${nome}`);
      }
      await mkdir(path.dirname(destino), { recursive: true });
      await writeFile(destino, conteudo, "utf-8");
    }

    // Áudio e outros assets pequenos podem viajar junto da composição sem
    // depender de URL pública. O conteúdo é base64 e continua preso ao
    // diretório do job; mídia grande permanece por URL/R2.
    for (const [nome, base64] of Object.entries(body.binaryFiles || {})) {
      const destino = path.join(projectDir, nome);
      if (!destino.startsWith(projectDir + path.sep)) {
        throw new Error(`Caminho de asset binário inválido: ${nome}`);
      }
      if (typeof base64 !== "string") throw new Error(`Asset binário inválido: ${nome}`);
      const conteudo = Buffer.from(base64, "base64");
      if (conteudo.byteLength === 0 || conteudo.byteLength > MAX_BUNDLED_FILE_BYTES) {
        throw new Error(`Asset binário ${nome} precisa ter entre 1 byte e 16 MiB.`);
      }
      await mkdir(path.dirname(destino), { recursive: true });
      await writeFile(destino, conteudo);
    }

    batimento.avisar("preparando", "preparing");

    const shell = await shellPathFromImage();
    const profile = resolveRenderProfile(body.quality, body.width, body.height, body.fps);
    const workers = workersParaRender(body.attempt, Number(body.durationSeconds) || duracaoDaComposicao(body.html));
    const args = hyperframesArgs(profile, rawPath, workers);
    console.log(JSON.stringify({ event: "render_start", jobId, attempt: Number(body.attempt) || 0, workers: workers || "auto" }));

    batimento.avisar("renderizando", "rendering");
    let ultimoProgresso = 20;
    const r = await run("hyperframes", args, {
      cwd: projectDir,
      env: shell ? { PRODUCER_HEADLESS_SHELL_PATH: shell } : {},
      timeoutMs: body.timeoutMs || RENDER_TIMEOUT_MS,
      onOutput: (text) => {
        const progress = progressFromOutput(text);
        if (progress !== null && progress >= ultimoProgresso + 2) {
          ultimoProgresso = progress;
          batimento.avisar(`renderizando quadros (${progress}%)`, "rendering", progress);
        }
      },
    });

    if (r.matouPorTempo) {
      throw new Error(`A renderização passou de ${Math.round((body.timeoutMs || RENDER_TIMEOUT_MS) / 1000)}s e foi interrompida.`);
    }
    if (r.code !== 0) {
      // A saída do HyperFrames explica o que estava errado na composição; é ela
      // que o usuário precisa ver, não "exit code 1".
      throw new Error(`HyperFrames falhou (${r.code}): ${(r.stderr || r.stdout).slice(-1500)}`);
    }

    await stat(rawPath);
    const rawProbe = await probeOutput(rawPath);
    const totalSeconds = rawProbe.duration && rawProbe.duration > 0 ? rawProbe.duration : Number(body.durationSeconds) || 10;
    const tracks = audioManifest(body.html, totalSeconds);

    batimento.avisar(tracks.length ? audioMixStage(tracks) : "finalizando codec", "rendering", 92);
    if (tracks.length) {
      await muxAudio(rawPath, tracks, totalSeconds, profile, workDir, outPath);
    } else {
      const finalizacao = await run("ffmpeg", finalizeArgs(profile, rawPath, outPath), {
        timeoutMs: Math.min(body.timeoutMs || RENDER_TIMEOUT_MS, 3 * 60 * 1000),
      });
      if (finalizacao.matouPorTempo) {
        throw new Error("A finalização do codec passou de 180s e foi interrompida. O job foi encerrado em vez de ficar travado.");
      }
      if (finalizacao.code !== 0) {
        throw new Error(`FFmpeg final falhou (${finalizacao.code}): ${finalizacao.stderr.slice(-1500)}`);
      }
    }

    const probe = await probeOutput(outPath);
    if (tracks.length && !probe.hasAudio) throw new Error("O vídeo final perdeu as faixas de áudio. A exportação foi interrompida.");
    const warnings = probeWarnings(profile, probe);
    await extrairCapa(outPath, jobId, probe.duration);
    console.log(JSON.stringify({ event: "render_probe", jobId, profile, probe, warnings }));

    await stat(outPath); // confirma que o arquivo existe antes de prometer
    return { outPath, workDir, jobId, profile, probe, warnings };
  } catch (e) {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
    throw e;
  } finally {
    // No finally, e não no fim do try: um render que falha também precisa
    // parar de dar sinal de vida, senão o job morto continua "respirando".
    batimento.parar();
  }
}

const server = createServer(controlled(async (req, res) => {
  const json = (status, corpo) => {
    // Depois que o streaming do vídeo começou, o cabeçalho já foi. Escrever de
    // novo lança ERR_HTTP_HEADERS_SENT de dentro do catch — e um erro lançado
    // ali sai do handler assíncrono como rejeição sem dono, que no Node 22
    // DERRUBA O PROCESSO. Ou seja: uma falha no meio do envio matava o
    // servidor inteiro, e o sintoma seria "o container morre sozinho".
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(corpo));
  };

  // health = o processo está vivo. Barato de propósito: é chamado com
  // frequência e não pode custar um Chrome subindo.
  if (req.method === "GET" && req.url === "/health") {
    json(200, { ok: true });
    return;
  }

  // ready = dá para trabalhar. Confere as três peças de que a renderização
  // depende, porque um container que aceita trabalho sem elas só descobre o
  // problema depois de o usuário esperar.
  if (req.method === "GET" && req.url === "/ready") {
    const [hyperframes, ffmpeg, shell, memoria] = await Promise.all([
      checa("hyperframes", ["--version"]),
      checa("ffmpeg", ["-version"]),
      shellPathFromImage().then((p) => Boolean(p)),
      memoriaDoCgroup(),
    ]);
    const ok = hyperframes && ffmpeg && shell;
    json(ok ? 200 : 503, {
      ok,
      hyperframes,
      ffmpeg,
      chromium: shell,
      memoria,
      // Acima de 8 GiB o HyperFrames desligaria o modo econômico sozinho, e na
      // Cloudflare isso mata o container. Aqui a decisão é explícita — ver o
      // Dockerfile.
      modoPoucaMemoria: process.env.PRODUCER_LOW_MEMORY_MODE ?? "(automático)",
    });
    return;
  }

  // NARRAÇÃO. Devolve o MP3 em base64 junto das legendas já cortadas, numa
  // resposta só: quem chama precisa das duas coisas para montar a composição, e
  // duas viagens dobrariam a chance de uma delas se perder pelo caminho.
  if (req.method === "POST" && req.url === "/tts") {
    const partes = [];
    for await (const parte of req) partes.push(parte);
    let body;
    try {
      body = JSON.parse(Buffer.concat(partes).toString("utf-8"));
    } catch {
      json(400, { error: "JSON inválido" });
      return;
    }

    const texto = String(body.text || "").trim();
    if (!texto) {
      json(400, { error: "Informe o texto a narrar em 'text'." });
      return;
    }
    if (texto.length > MAX_CARACTERES) {
      json(400, { error: `O texto passa de ${MAX_CARACTERES} caracteres.` });
      return;
    }

    try {
      // `rate` desacelera uma fala curta demais para o tempo escolhido — ver
      // cf-shared/encaixeDaNarracao.ts no aplicativo.
      const r = await narrar(texto, String(body.voice || VOZ_PADRAO), undefined, body.rate);
      const measuredSeconds = await measuredAudioDuration(r.mp3);
      if (!(measuredSeconds > 0)) throw new Error("O áudio gerado não pôde ser validado. Gere a voz novamente.");
      json(200, {
        audioBase64: r.mp3.toString("base64"),
        contentType: "audio/mpeg",
        bytes: r.mp3.byteLength,
        voice: r.voz,
        // A última WordBoundary pode terminar antes do padding real do MP3.
        // A duração medida impede que a sílaba/fade final seja cortada.
        seconds: Math.max(r.segundos, measuredSeconds),
        words: r.palavras,
        captions: r.legendas,
      });
    } catch (erro) {
      // O Edge é gratuito e sem contrato: pode recusar sem aviso. Falhar com o
      // motivo é melhor que devolver um MP3 vazio que vira vídeo mudo.
      json(502, { error: `Não consegui gerar a narração: ${erro.message}` });
    }
    return;
  }

  if (req.method === "GET" && req.url === "/voices") {
    json(200, { voices: Object.entries(VOZES).map(([id, nome]) => ({ id, nome })) });
    return;
  }

  if (req.method === "GET" && req.url?.startsWith("/cover/")) {
    const arquivo = caminhoDaCapa(decodeURIComponent(req.url.slice("/cover/".length)));
    const info = arquivo ? await stat(arquivo).catch(() => null) : null;
    if (!arquivo || !info) {
      json(404, { error: "capa não encontrada" });
      return;
    }
    res.writeHead(200, { "content-type": "image/jpeg", "content-length": String(info.size) });
    try {
      await pipeline(createReadStream(arquivo), res);
    } finally {
      // Entregue uma vez, não serve mais: o RenderJob já guardou no R2.
      await rm(arquivo, { force: true }).catch(() => {});
    }
    return;
  }

  if (req.method === "POST" && req.url === "/render") {
    const partes = [];
    for await (const parte of req) partes.push(parte);
    let body;
    try {
      body = JSON.parse(Buffer.concat(partes).toString("utf-8"));
    } catch {
      json(400, { error: "JSON inválido" });
      return;
    }

    let workDir;
    try {
      const resultado = await renderJob(body, (step, stage, progress) => {
        if (!body.progressCallbackUrl) return;
        // Aviso de progresso é melhor-esforço: se falhar, o render continua.
        fetch(body.progressCallbackUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(body.progressCallbackSecret ? { authorization: `Bearer ${body.progressCallbackSecret}` } : {}),
          },
          body: JSON.stringify({ jobId: body.jobId, step, stage, progress }),
        }).catch(() => {});
      });
      workDir = resultado.workDir;

      // Streaming: o pico de memória vira o buffer do stream, não o tamanho do
      // vídeo. Foi o que evitou o OOM no container do editor.
      const { size } = await stat(resultado.outPath);
      const probeHeaders = Object.fromEntries(
        Object.entries(resultado.probe).map(([key, value]) => [`x-render-${key.toLowerCase()}`, value === null ? "" : String(value)]),
      );
      res.writeHead(200, {
        "content-type": "video/mp4",
        "content-length": String(size),
        "x-render-profile": resultado.profile.name,
        "x-render-crf": String(resultado.profile.crf),
        "x-render-preset": resultado.profile.preset,
        "x-render-warnings": String(resultado.warnings.length),
        ...probeHeaders,
      });
      await pipeline(createReadStream(resultado.outPath), res);
    } catch (e) {
      console.error(
        JSON.stringify({
          level: "error",
          event: "render_failed",
          jobId: body.jobId,
          message: e instanceof Error ? e.message : "Erro desconhecido",
        }),
      );
      json(500, { error: e instanceof Error ? e.message : "Erro desconhecido", jobId: body.jobId });
    } finally {
      if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
    return;
  }

  json(404, { error: "not found" });
}));

// Nada morre em silêncio.
//
// O primeiro smoke test terminou com o container sumido depois de servir um
// render — o `docker stop` respondeu "No such container". Um processo que cai
// sem deixar recado é o pior tipo de falha: em produção viraria "o container
// reinicia a cada vídeo" sem nenhuma pista do motivo.
//
// Estes dois ganchos registram o que aconteceu ANTES de qualquer coisa. O
// processo segue de pé: cada requisição já tem o próprio try/catch, então uma
// falha isolada não justifica derrubar o servidor e perder a instância — mas
// ela também não pode passar despercebida.
process.on("uncaughtException", (e) => {
  console.error(JSON.stringify({ level: "error", event: "uncaught_exception", message: e?.message, stack: e?.stack }));
});
process.on("unhandledRejection", (e) => {
  console.error(JSON.stringify({ level: "error", event: "unhandled_rejection", message: e?.message ?? String(e), stack: e?.stack }));
});
process.on("exit", (code) => {
  console.log(JSON.stringify({ level: "info", event: "renderer_exit", code }));
});

server.listen(PORT, () => {
  console.log(JSON.stringify({ level: "info", event: "renderer_listening", port: PORT }));
});

