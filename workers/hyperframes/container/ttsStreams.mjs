import { finished } from "node:stream/promises";

/** msedge-tts 2.0.7 destroys metadata after a normal audio end (no metadata EOF). */
export async function readTtsStreams(audioStream, metadataStream) {
  if (!audioStream || !metadataStream) throw new Error("O serviço de voz não abriu os canais de áudio e legendas.");
  const audio = [], metadata = [];
  const metadataDone = new Promise((resolve, reject) => {
    metadataStream.once("end", resolve);
    metadataStream.once("error", reject);
    metadataStream.once("close", () => audioStream.readableEnded
      ? resolve()
      : reject(new Error("As marcações da voz foram interrompidas antes do áudio terminar.")));
  });
  const done = Promise.all([finished(audioStream, { cleanup: true }), metadataDone]);
  audioStream.on("data", (chunk) => audio.push(Buffer.from(chunk)));
  metadataStream.on("data", (chunk) => metadata.push(Buffer.from(chunk)));
  await done;
  const mp3 = Buffer.concat(audio);
  if (!mp3.length) throw new Error("O Edge respondeu sem áudio.");
  return { mp3, metadata: Buffer.concat(metadata).toString("utf8") };
}

/** Includes connection setup, and always clears the timer on success/failure. */
export async function withTtsDeadline(work, timeoutMs, close) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(work),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`O serviço de voz não respondeu em ${Math.round(timeoutMs / 1000)}s. Tente novamente.`));
          close();
        }, timeoutMs);
      }),
    ]);
  } finally { clearTimeout(timer); }
}
