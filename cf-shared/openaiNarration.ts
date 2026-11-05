import { fetchWithTimeout } from "./timeout";
import { narrationResultError } from "./narration";

const VOICES: Record<string, string> = {
  francisca: "nova",
  antonio: "onyx",
  thalita: "shimmer",
  kore: "nova",
  charon: "onyx",
  zephyr: "shimmer",
  puck: "echo",
  fenrir: "fable",
};
const DEADLINE_MS = 60_000;

/** Speech and word timestamps are produced from the same MP3, entirely server-side. */
export async function openaiNarration(text: string, requestedVoice: string, key: string, rate?: string) {
  const voice = VOICES[String(requestedVoice || "").toLowerCase()] || "nova";
  const speed = rate && /^[+-]\d{1,2}%$/.test(rate) ? 1 + Number(rate.slice(0, -1)) / 100 : 1;
  const speech = await fetchWithTimeout("https://api.openai.com/v1/audio/speech", {
    method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "tts-1", input: text, voice, response_format: "mp3", speed }),
  }, DEADLINE_MS);
  // Do not echo provider bodies: they may contain account or credential details.
  if (speech.status === 401) throw new Error("A chave OpenAI foi recusada (HTTP 401). Atualize a chave em Configurações → Central de APIs.");
  if (!speech.ok) throw new Error(`A OpenAI recusou a geração de voz (HTTP ${speech.status}). Confira a chave, os créditos e a permissão de áudio.`);
  const bytes = new Uint8Array(await speech.arrayBuffer());
  if (!bytes.length || bytes.length > 24 * 1024 * 1024) throw new Error("A OpenAI devolveu áudio vazio ou grande demais.");
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "audio/mpeg" }), "narracao.mp3");
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("language", "pt");
  const alignment = await fetchWithTimeout("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST", headers: { authorization: `Bearer ${key}` }, body: form,
  }, DEADLINE_MS);
  if (!alignment.ok) throw new Error(`A OpenAI gerou a voz, mas não conseguiu sincronizar as legendas (HTTP ${alignment.status}).`);
  const data = await alignment.json() as { duration?: number; words?: { word?: string; start?: number; end?: number }[] };
  const words = (Array.isArray(data.words) ? data.words : []).map(w => ({ palavra: String(w.word || "").trim(), inicio: Number(w.start), fim: Number(w.end) }));
  if (!words.length || words.some(w => !w.palavra || !Number.isFinite(w.inicio) || !Number.isFinite(w.fim) || w.inicio < 0 || w.fim < w.inicio)) {
    throw new Error("A OpenAI não retornou as marcações das palavras. A narração não foi concluída.");
  }
  const captions: { texto: string; inicio: number; fim: number }[] = [];
  for (let i = 0; i < words.length; i += 4) {
    const group = words.slice(i, i + 4);
    captions.push({ texto: group.map(w => w.palavra).join(" "), inicio: group[0].inicio, fim: group[group.length - 1].fim });
  }
  const result = { seconds: Number(data.duration), captions, words, voice, provider: "openai" as const, paidCreditsRequired: true };
  const problem = narrationResultError(result);
  if (problem) throw new Error(problem);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return { ...result, audioBase64: btoa(binary) };
}
