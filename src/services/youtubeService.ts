// Client for the direct YouTube publishing feature. Fully independent from
// lateService.ts (Zernio) — talks to /api/youtube-accounts, /api/youtube-publish
// and /api/youtube-history, using a client's own OAuth Client ID/Secret +
// refresh token instead of the Zernio API.
import { apiFetch } from "@/lib/apiClient";
import { resolveFileMime } from "@/lib/tipoDeMidia";

export interface YouTubeAccount {
  id: string;
  label: string;
  clientId: string;
  clientSecret: string; // masked ("••••1234") when returned from GET
  refreshToken: string; // masked when returned from GET
}

/** Omitting profileId uses the active profile; pass "all" to bypass the filter (the Perfis page needs every account). */
export async function fetchYouTubeAccounts(profileId?: string): Promise<{ kvConfigured: boolean; accounts: YouTubeAccount[] }> {
  const res = await apiFetch("/api/youtube-accounts" + (profileId ? `?profile_id=${encodeURIComponent(profileId)}` : ""));
  if (!res.ok) throw new Error(`Erro ao buscar contas do YouTube: ${res.status}`);
  return res.json();
}

export async function saveYouTubeAccount(account: Partial<YouTubeAccount>): Promise<YouTubeAccount> {
  const res = await apiFetch("/api/youtube-accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(account),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `Erro ${res.status}` }));
    throw new Error(err.error || `Erro ${res.status}`);
  }
  const data = await res.json();
  return data.account;
}

export async function deleteYouTubeAccount(id: string): Promise<void> {
  const res = await apiFetch("/api/youtube-accounts", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) throw new Error(`Erro ao remover conta: ${res.status}`);
}

export interface YouTubePublishParams {
  accountId: string;
  videoUrl: string;
  title: string;
  description?: string;
  tags?: string[];
  privacyStatus?: "public" | "unlisted" | "private";
  scheduledAt?: string;
  /** Capa 1280x720 aplicada depois que o vídeo sobe. Falhar aqui não invalida a publicação. */
  thumbnailUrl?: string;
}

export async function publishToYouTube(
  params: YouTubePublishParams,
): Promise<{ ok: boolean; videoId?: string; url?: string; error?: string; thumbnailError?: string }> {
  const res = await apiFetch("/api/youtube-publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

// ─────────────── ENVIO DIRETO DO APARELHO PARA O YOUTUBE ───────────────
//
// O vídeo escolhido no celular vai direto para o Google, sem passar pelo
// Zernio nem pela memória do servidor. O caminho antigo (`publishToYouTube`)
// exigia antes hospedar o arquivo no Zernio para ter um link, e o servidor
// ainda baixava o vídeo inteiro com teto de ~95 MB. Um vídeo de 10 minutos
// morria no primeiro passo com "Failed to fetch".

/**
 * Tamanho de cada pedaço. O Google exige múltiplos de 256 KiB; 8 MiB é pequeno
 * o bastante para uma queda de rede no celular custar pouco, e grande o
 * bastante para não virar centenas de pedidos.
 */
export const PEDACO_BYTES = 8 * 1024 * 1024;
const TENTATIVAS_POR_PEDACO = 5;

export interface EnvioAoYouTube {
  accountId: string;
  title: string;
  description?: string;
  tags?: string[];
  privacyStatus?: "public" | "unlisted" | "private";
  scheduledAt?: string;
  thumbnailUrl?: string;
}

interface Dependencias {
  fetch: typeof fetch;
  esperar: (ms: number) => Promise<void>;
}

const padrao: Dependencias = {
  fetch: (input, init) => fetch(input, init),
  esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
};

/** O último byte que o Google confirma ter recebido, lido do cabeçalho Range ("bytes=0-N"). */
function confirmadoAte(res: Response): number | null {
  const m = /bytes=0-(\d+)/.exec(res.headers.get("range") || "");
  return m ? Number(m[1]) : null;
}

async function idDoVideo(res: Response): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!data.id) throw new Error(data.error?.message || "O YouTube terminou o envio sem devolver o id do vídeo.");
  return data.id;
}

/**
 * Envia um arquivo do aparelho direto ao YouTube e registra a publicação.
 *
 * Retoma de onde parou: se a rede cai no meio de um pedaço, pergunta ao
 * Google até onde chegou e continua dali, em vez de recomeçar os 200 MB.
 */
export async function enviarVideoAoYouTube(
  file: File,
  params: EnvioAoYouTube,
  onProgress?: (fracao: number) => void,
  deps: Dependencias = padrao,
): Promise<{ ok: boolean; videoId?: string; url?: string; error?: string; thumbnailError?: string }> {
  const total = file.size;
  const contentType = (await resolveFileMime(file)) || file.type || "video/mp4";
  const safeTitle = (params.title?.trim() || file.name.replace(/\.[^.]+$/, "").trim() || "Vídeo").slice(0, 100);

  const ini = await apiFetch("/api/youtube-publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...params, title: safeTitle, action: "iniciar", contentType, tamanho: total }),
  });
  const iniData = (await ini.json().catch(() => ({}))) as { uploadUrl?: string; error?: string };
  if (!ini.ok || !iniData.uploadUrl) throw new Error(iniData.error || `Erro ${ini.status} ao iniciar o envio ao YouTube`);
  const uploadUrl = iniData.uploadUrl;

  let videoId: string | undefined;
  let offset = 0;
  try {
    while (!videoId) {
      const fim = Math.min(offset + PEDACO_BYTES, total) - 1;
      let res: Response | undefined;
      for (let tentativa = 1; ; tentativa++) {
        try {
          res = await deps.fetch(uploadUrl, {
            method: "PUT",
            headers: { "Content-Range": `bytes ${offset}-${fim}/${total}` },
            body: file.slice(offset, fim + 1),
          });
          // 5xx do Google é passageiro; qualquer outra coisa é resposta de verdade.
          if (res.status < 500) break;
        } catch {
          res = undefined;
        }
        if (tentativa >= TENTATIVAS_POR_PEDACO) {
          throw new Error("A conexão caiu várias vezes seguidas durante o envio ao YouTube. Tente de novo numa rede mais estável.");
        }
        await deps.esperar(1000 * 2 ** (tentativa - 1));
        // Antes de reenviar, pergunta ao Google até onde chegou: parte do
        // pedaço pode ter sido gravada antes da queda.
        try {
          const st = await deps.fetch(uploadUrl, { method: "PUT", headers: { "Content-Range": `bytes */${total}` } });
          if (st.status === 200 || st.status === 201) {
            res = st;
            break;
          }
          if (st.status === 308) {
            const ate = confirmadoAte(st);
            offset = ate === null ? 0 : ate + 1;
            if (offset > fim) {
              res = st;
              break;
            }
          }
        } catch {
          // sem rede para perguntar: tenta o mesmo pedaço de novo
        }
      }

      if (res!.status === 200 || res!.status === 201) {
        videoId = await idDoVideo(res!);
      } else if (res!.status === 308) {
        // Pedaço aceito. O Range diz quanto de fato ficou; sem ele (o Google
        // nem sempre o expõe ao navegador), vale o pedaço inteiro.
        const ate = confirmadoAte(res!);
        offset = ate === null ? fim + 1 : ate + 1;
        onProgress?.(Math.min(1, offset / total));
      } else {
        const data = (await res!.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(data.error?.message || `O YouTube recusou o envio (${res!.status}).`);
      }
    }
  } catch (e) {
    const error = e instanceof Error ? e.message : "Erro no envio ao YouTube";
    // O histórico registra a falha; se nem isso der, o erro original é o que importa.
    await apiFetch("/api/youtube-publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...params, action: "concluir", error }),
    }).catch(() => undefined);
    throw e;
  }

  onProgress?.(1);
  const fim = await apiFetch("/api/youtube-publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...params, action: "concluir", videoId }),
  });
  const fimData = (await fim.json().catch(() => ({}))) as { url?: string; thumbnailError?: string };
  // O vídeo JÁ está no YouTube. Uma falha ao registrar não pode virar "não publicado".
  return { ok: true, videoId, url: fimData.url || `https://www.youtube.com/watch?v=${videoId}`, thumbnailError: fimData.thumbnailError };
}

export interface YouTubeHistoryEntry {
  id: string;
  accountId?: string;
  accountLabel: string;
  title: string;
  scheduledAt?: string;
  videoId?: string;
  url?: string;
  error?: string;
  createdAt: string;
}

export async function fetchYouTubeHistory(): Promise<YouTubeHistoryEntry[]> {
  const res = await apiFetch("/api/youtube-history");
  if (!res.ok) throw new Error(`Erro ao buscar histórico: ${res.status}`);
  const data = await res.json();
  return data.history || [];
}
