// Sobe um arquivo do aparelho para o bucket do app, em pedaços.
//
// Um vídeo de celular enviado de uma vez só morria com "Failed to fetch" na
// primeira oscilação da rede. Em pedaços, só o pedaço que caiu é reenviado.
import { apiFetch } from "@/lib/apiClient";

/** O R2 exige pelo menos 5 MB por parte (menos a última). */
export const TAMANHO_DA_PARTE = 8 * 1024 * 1024;
const TENTATIVAS_POR_PARTE = 4;

/** O servidor não tem o bucket: quem chama pode cair no caminho antigo. */
export class SemArmazenamentoDoApp extends Error {}

type Espera = (ms: number) => Promise<void>;
const esperarDeVerdade: Espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function lerJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

export async function enviarEmPartes(
  file: File,
  opcoes: { aoProgredir?: (fracao: number) => void; esperar?: Espera } = {},
): Promise<string> {
  const esperar = opcoes.esperar ?? esperarDeVerdade;

  const inicio = await apiFetch("/api/media-upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "start", contentType: file.type, fileName: file.name }),
  });
  const aberto = await lerJson(inicio);
  if (!inicio.ok) {
    if (inicio.status === 503 || inicio.status === 404) throw new SemArmazenamentoDoApp(String(aberto.error || inicio.status));
    throw new Error(String(aberto.error || `Erro ${inicio.status} ao iniciar o envio`));
  }
  const key = String(aberto.key);
  const uploadId = String(aberto.uploadId);

  const total = Math.max(1, Math.ceil(file.size / TAMANHO_DA_PARTE));
  const partes: { part: number; etag: string }[] = [];

  try {
    for (let part = 1; part <= total; part++) {
      const pedaco = file.slice((part - 1) * TAMANHO_DA_PARTE, part * TAMANHO_DA_PARTE);
      const qs = new URLSearchParams({ key, uploadId, part: String(part) });
      let ultimoErro = "";
      let etag = "";
      for (let tentativa = 1; tentativa <= TENTATIVAS_POR_PARTE && !etag; tentativa++) {
        try {
          const res = await apiFetch(`/api/media-upload?${qs}`, { method: "PUT", body: pedaco });
          const dados = await lerJson(res);
          if (res.ok && typeof dados.etag === "string") etag = dados.etag;
          else ultimoErro = String(dados.error || `Erro ${res.status}`);
        } catch (err) {
          // "Failed to fetch": a rede caiu no meio. Espera um pouco e tenta de novo.
          ultimoErro = err instanceof Error ? err.message : String(err);
        }
        if (!etag && tentativa < TENTATIVAS_POR_PARTE) await esperar(1000 * 2 ** (tentativa - 1));
      }
      if (!etag) {
        throw new Error(
          `A conexão caiu ao enviar o vídeo (parte ${part} de ${total}) e não voltou depois de ${TENTATIVAS_POR_PARTE} tentativas: ${ultimoErro}. Confira a internet e tente de novo.`,
        );
      }
      partes.push({ part, etag });
      opcoes.aoProgredir?.(part / total);
    }

    const fim = await apiFetch("/api/media-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "complete", key, uploadId, parts: partes }),
    });
    const pronto = await lerJson(fim);
    if (!fim.ok || typeof pronto.url !== "string") throw new Error(String(pronto.error || `Erro ${fim.status} ao terminar o envio`));
    return pronto.url;
  } catch (err) {
    // Não deixa pedaço órfão no bucket.
    apiFetch("/api/media-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "abort", key, uploadId }),
    }).catch(() => undefined);
    throw err;
  }
}
