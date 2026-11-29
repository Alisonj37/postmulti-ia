// Sobe um arquivo do aparelho para o bucket do app, em pedaços.
//
// Um vídeo de celular enviado de uma vez só morria com "Failed to fetch" na
// primeira oscilação da rede. Em pedaços, só o pedaço que caiu é reenviado.
import { apiFetch } from "@/lib/apiClient";
import { resolveFileMime } from "@/lib/tipoDeMidia";

/** O R2 exige pelo menos 5 MB por parte (menos a última). */
export const TAMANHO_DA_PARTE = 5 * 1024 * 1024;
const TENTATIVAS_POR_PARTE = 4;
const PRAZO_CONTROLE_MS = 30_000;
const PRAZO_PARTE_MS = 120_000;

class FalhaDeEnvio extends Error {
  constructor(message: string, readonly repetivel = true) { super(message); }
}

/** O servidor não tem o bucket: quem chama pode cair no caminho antigo. */
export class SemArmazenamentoDoApp extends Error {}

type Espera = (ms: number) => Promise<void>;
const esperarDeVerdade: Espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function lerJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

/** O prazo inclui o corpo da resposta, não só os cabeçalhos do fetch. */
async function pedir(input: string, init: RequestInit, prazoMs: number): Promise<{ res: Response; dados: Record<string, unknown> }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expirou = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new FalhaDeEnvio("O envio não recebeu resposta dentro do prazo. A conexão ou o servidor podem estar indisponíveis.", false));
      controller.abort();
    }, prazoMs);
  });
  try {
    return await Promise.race([
      apiFetch(input, { ...init, signal: controller.signal }).then(async (res) => ({ res, dados: await lerJson(res) })),
      expirou,
    ]);
  } finally { clearTimeout(timer); }
}

export async function enviarEmPartes(
  file: File,
  opcoes: { aoProgredir?: (fracao: number) => void; esperar?: Espera } = {},
): Promise<string> {
  const esperar = opcoes.esperar ?? esperarDeVerdade;
  const resolvedType = await resolveFileMime(file);
  const safeName = (file.name || "").trim() || (resolvedType.startsWith("video/") ? "video.mp4" : resolvedType.startsWith("audio/") ? "audio.mp3" : "imagem.jpg");

  const { res: inicio, dados: aberto } = await pedir("/api/media-upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "start", contentType: resolvedType || file.type, fileName: safeName }),
  }, PRAZO_CONTROLE_MS);
  if (!inicio.ok) {
    if ((inicio.status === 503 && aberto.semBucket === true) || inicio.status === 404) throw new SemArmazenamentoDoApp(String(aberto.error || inicio.status));
    throw new Error(String(aberto.error || `Erro ${inicio.status} ao iniciar o envio`));
  }
  if (typeof aberto.key !== "string" || typeof aberto.uploadId !== "string") throw new Error("O servidor não retornou um envio válido. Atualize o aplicativo e tente novamente.");
  const key = aberto.key;
  const uploadId = aberto.uploadId;

  const total = Math.max(1, Math.ceil(file.size / TAMANHO_DA_PARTE));
  const partes: { part: number; etag: string }[] = [];

  try {
    for (let part = 1; part <= total; part++) {
      const pedaco = file.slice((part - 1) * TAMANHO_DA_PARTE, part * TAMANHO_DA_PARTE);
      const qs = new URLSearchParams({ action: "part", key, uploadId, part: String(part) });
      let ultimoErro = "";
      let etag = "";
      for (let tentativa = 1; tentativa <= TENTATIVAS_POR_PARTE && !etag; tentativa++) {
        try {
          const { res, dados } = await pedir(`/api/media-upload?${qs}`, {
            method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: pedaco,
          }, PRAZO_PARTE_MS);
          if (res.ok && typeof dados.etag === "string") etag = dados.etag;
          else {
            const motivo = res.status === 401 ? "Sua sessão expirou. Entre novamente no aplicativo."
              : String(dados.error || `O servidor respondeu HTTP ${res.status}`);
            throw new FalhaDeEnvio(motivo, res.status === 408 || res.status === 429 || res.status >= 500);
          }
        } catch (err) {
          if (err instanceof FalhaDeEnvio && !err.repetivel) throw err;
          // Falhas transitórias podem vir da conexão OU do servidor.
          ultimoErro = err instanceof Error ? err.message : String(err);
        }
        if (!etag && tentativa < TENTATIVAS_POR_PARTE) await esperar(1000 * 2 ** (tentativa - 1));
      }
      if (!etag) {
        throw new Error(
          `Não foi possível enviar a mídia (parte ${part} de ${total}) após ${TENTATIVAS_POR_PARTE} tentativas: ${ultimoErro}. O envio não chegou à etapa de publicação.`,
        );
      }
      partes.push({ part, etag });
      opcoes.aoProgredir?.(part / total);
    }

    const { res: fim, dados: pronto } = await pedir("/api/media-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "complete", key, uploadId, parts: partes }),
    }, PRAZO_CONTROLE_MS);
    if (!fim.ok || typeof pronto.url !== "string") throw new Error(String(pronto.error || `Erro ${fim.status} ao terminar o envio`));
    return pronto.url;
  } catch (err) {
    // Não deixa pedaço órfão no bucket.
    void pedir("/api/media-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "abort", key, uploadId }),
    }, PRAZO_CONTROLE_MS).catch(() => undefined);
    throw err;
  }
}
