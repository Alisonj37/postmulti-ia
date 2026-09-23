// Publishes a video directly to YouTube using a client's own OAuth
// credentials — no Zernio involved. Route: /api/youtube-publish
// Native scheduling: privacyStatus "private" + publishAt.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { contarPublicacao, recusaDePublicacao } from "../../cf-shared/travaDeLimite";
import { iniciarEnvioDireto, publishToYouTube, setYouTubeThumbnail, type YouTubeAccount as YouTubeApiAccount } from "../../cf-shared/youtubeApi";
import { readList, type KVNamespace } from "../../cf-shared/kvStore";
import { recordHistory as appendHistory } from "../../cf-shared/historyStore";

/** O KV já no escopo da conta — é o que estas funções auxiliares recebem. */
type KVDoPedido =
  | {
      get(key: string): Promise<string | null>;
      put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
    }
  | undefined;

type Env = AcessoEnv;

interface StoredYouTubeAccount {
  id: string;
  label: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

const ACCOUNTS_KEY = "youtube_accounts";
const HISTORY_KEY = "youtube_post_history";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

interface PublishBody {
  /**
   * Sem ação: o caminho antigo, em que o servidor baixa `videoUrl`.
   * "iniciar": abre a sessão para o navegador mandar o arquivo direto ao YouTube.
   * "concluir": o navegador terminou o envio — registra e conta a publicação.
   */
  action?: "iniciar" | "concluir";
  contentType?: string;
  tamanho?: number;
  videoId?: string;
  /** Em "concluir", o motivo quando o envio do navegador falhou. */
  error?: string;
  accountId?: string;
  videoUrl?: string;
  title?: string;
  description?: string;
  tags?: string[];
  privacyStatus?: "public" | "unlisted" | "private";
  scheduledAt?: string;
  thumbnailUrl?: string;
}

interface HistoryEntry {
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

async function resolveAccount(kv: KVDoPedido, accountId: string): Promise<StoredYouTubeAccount> {
  if (!kv) throw new Error("Armazenamento (KV) não configurado no Cloudflare");
  const accounts = await readList<StoredYouTubeAccount>(kv, ACCOUNTS_KEY);
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta do YouTube não encontrada");
  return account;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // A publicação usa as contas e o histórico do cliente.
  const kv = kvDoPedido(env, identidade);

  const body = (await request.json().catch(() => ({}))) as PublishBody;
  if (!body.accountId) return json({ error: "accountId é obrigatório" }, 400);
  if (!body.title) return json({ error: "title é obrigatório" }, 400);
  if (!body.action && !body.videoUrl) return json({ error: "videoUrl é obrigatório" }, 400);

  let account: StoredYouTubeAccount;
  try {
    account = await resolveAccount(kv, body.accountId);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 404);
  }

  const apiAccount: YouTubeApiAccount = { clientId: account.clientId, clientSecret: account.clientSecret, refreshToken: account.refreshToken };

  // ── ENVIO DIRETO DO NAVEGADOR ─────────────────────────────────────────
  //
  // O arquivo do aparelho vai do navegador direto ao Google. Aqui só passa o
  // que exige segredo (abrir a sessão) e o que exige registro (histórico e
  // teto do plano). Ver `iniciarEnvioDireto`.
  if (body.action === "iniciar") {
    // O teto do plano é conferido ANTES de o cliente gastar minutos enviando
    // um vídeo que seria recusado no fim.
    const recusa = await recusaDePublicacao(kv, identidade, ["youtube"]);
    if (recusa) return recusa;
    try {
      const { uploadUrl } = await iniciarEnvioDireto(
        apiAccount,
        {
          title: body.title,
          description: body.description,
          tags: body.tags,
          privacyStatus: body.privacyStatus,
          scheduledAt: body.scheduledAt,
          contentType: String(body.contentType || ""),
          tamanho: Number(body.tamanho),
        },
        new URL(request.url).origin,
      );
      return json({ ok: true, uploadUrl });
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : "Erro ao iniciar o envio" }, 502);
    }
  }

  if (body.action === "concluir") {
    if (body.error || !body.videoId) {
      await appendHistory(kv, HISTORY_KEY, {
        id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        accountId: body.accountId,
        accountLabel: account.label,
        title: body.title,
        scheduledAt: body.scheduledAt,
        error: body.error || "O envio terminou sem o id do vídeo.",
        createdAt: new Date().toISOString(),
      });
      return json({ ok: true });
    }
    let thumbnailError: string | undefined;
    if (body.thumbnailUrl) {
      try {
        await setYouTubeThumbnail(apiAccount, body.videoId, body.thumbnailUrl);
      } catch (e) {
        thumbnailError = e instanceof Error ? e.message : "Erro ao enviar a capa";
      }
    }
    const url = `https://www.youtube.com/watch?v=${body.videoId}`;
    await appendHistory(kv, HISTORY_KEY, {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: body.accountId,
      accountLabel: account.label,
      title: body.title,
      scheduledAt: body.scheduledAt,
      videoId: body.videoId,
      url,
      createdAt: new Date().toISOString(),
    });
    await contarPublicacao(kv, identidade, ["youtube"]);
    return json({ ok: true, videoId: body.videoId, url, thumbnailError });
  }

  try {
    const recusa = await recusaDePublicacao(kv, identidade, ["youtube"]);
    if (recusa) return recusa;

    const result = await publishToYouTube(apiAccount, {
      videoUrl: body.videoUrl as string,
      title: body.title,
      description: body.description,
      tags: body.tags,
      privacyStatus: body.privacyStatus,
      scheduledAt: body.scheduledAt,
    });

    // A capa é um segundo pedido, depois do vídeo já existir. Uma falha aqui
    // NÃO invalida a publicação: o vídeo está no ar e o usuário precisa saber
    // disso, então o erro vira aviso em vez de derrubar a resposta inteira.
    let thumbnailError: string | undefined;
    if (body.thumbnailUrl) {
      try {
        await setYouTubeThumbnail(apiAccount, result.videoId, body.thumbnailUrl);
      } catch (e) {
        thumbnailError = e instanceof Error ? e.message : "Erro ao enviar a capa";
      }
    }

    await appendHistory(kv, HISTORY_KEY, {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: body.accountId,
      accountLabel: account.label,
      title: body.title,
      scheduledAt: body.scheduledAt,
      videoId: result.videoId,
      url: result.url,
      createdAt: new Date().toISOString(),
    });

    await contarPublicacao(kv, identidade, ["youtube"]);
    return json({ ok: true, videoId: result.videoId, url: result.url, thumbnailError });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erro desconhecido";
    await appendHistory(kv, HISTORY_KEY, {
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      accountId: body.accountId,
      accountLabel: account.label,
      title: body.title,
      scheduledAt: body.scheduledAt,
      error: message,
      createdAt: new Date().toISOString(),
    });
    return json({ error: message }, 502);
  }
};
