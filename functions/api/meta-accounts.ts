// Direct Meta (Facebook/Instagram) account store — for clients who already
// have their own Meta Business Manager set up (App ID, Page ID, Instagram
// Business Account ID, Page Access Token) and don't use Zernio. Kept fully
// separate from the Zernio accounts (late-proxy). Backed by the same
// Cloudflare KV namespace as the API keys store. Session-protected.
// Route: /api/meta-accounts   GET | POST {account} | DELETE {id}

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { recusaDeConexao } from "../../cf-shared/contasConectadas";
import { filterAccountsByProfile, loadAssignments, resolveProfileId } from "../../cf-shared/profiles";
import { readList, writeList, removeById, maskSecret, resolveSecret, type KVNamespace } from "../../cf-shared/kvStore";
import { inscreverNoWebhook } from "../../cf-shared/metaGraph";

type Env = AcessoEnv;

export const KV_KEY = "meta_accounts";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

export interface MetaAccount {
  id: string;
  label: string;
  pageId: string;
  pageAccessToken: string;
  /** Token só do Instagram, quando difere do da Página. Vazio = usa o da Página. */
  igAccessToken?: string;
  igUserId?: string;
  appId?: string;
  /** Data ISO de obtenção/atualização do token (usada para monitorar janela de 60 dias). */
  obtainedAt?: string;
  /** Data ISO de expiração estimada ou informada pela Meta. */
  expiresAt?: string;
  /** Verdadeiro quando o token é permanente (ex.: Usuário do Sistema com expires_at === 0). */
  neverExpires?: boolean;
  connectionSource?: "oauth" | "manual";
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // As contas da Meta são do cliente: token e segredo de app dele.
  const kv = kvDoPedido(env, identidade);

  const kvConfigured = !!kv;

  if (request.method === "GET") {
    const all = await readList<MetaAccount>(kv, KV_KEY);
    // Narrow to the selected profile; "all"/unset passes everything through.
    const profileId = await resolveProfileId(kv, new URL(request.url).searchParams.get("profile_id"));
    const assignments = await loadAssignments(kv);
    const accounts = filterAccountsByProfile(all, "meta", (a) => a.id, profileId, assignments);
    const masked = accounts.map((a) => ({
      ...a,
      pageAccessToken: maskSecret(a.pageAccessToken),
      igAccessToken: a.igAccessToken ? maskSecret(a.igAccessToken) : undefined,
    }));
    return json({ kvConfigured, accounts: masked, profileId });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as Partial<MetaAccount>;
      if (!body.label || !body.pageId) {
        return json({ error: "label e pageId são obrigatórios" }, 400);
      }
      const accounts = await readList<MetaAccount>(kv, KV_KEY);
      const existing = body.id ? accounts.find((a) => a.id === body.id) : undefined;
      // O teto do plano, antes de gravar. Regravar uma conta que já existe
      // não conta como nova — senão o cliente do gratuito não conseguiria
      // nem corrigir um token vencido.
      const recusa = recusaDeConexao(identidade, "meta", accounts.length, !!existing);
      if (recusa) return recusa;
      const pageAccessToken = resolveSecret(body.pageAccessToken, existing?.pageAccessToken);
      const igAccessToken = resolveSecret(body.igAccessToken, existing?.igAccessToken);
      if (!pageAccessToken) return json({ error: "pageAccessToken é obrigatório" }, 400);

      const id = body.id || `meta-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const tokenUpdated = Boolean(body.pageAccessToken && !String(body.pageAccessToken).includes("••••"));
      const nowIso = new Date().toISOString();
      const obtainedAt = tokenUpdated ? nowIso : existing?.obtainedAt || nowIso;
      const neverExpires = body.neverExpires ?? (tokenUpdated ? undefined : existing?.neverExpires);
      const expiresAt = neverExpires
        ? undefined
        : body.expiresAt || (tokenUpdated ? new Date(Date.now() + 60 * 86_400_000).toISOString() : existing?.expiresAt);

      const account: MetaAccount = {
        id,
        label: body.label,
        pageId: body.pageId,
        pageAccessToken,
        igAccessToken: igAccessToken || undefined,
        igUserId: body.igUserId || undefined,
        appId: body.appId || undefined,
        obtainedAt,
        expiresAt,
        neverExpires,
        connectionSource: body.connectionSource || existing?.connectionSource || "manual",
      };
      await writeList(kv!, KV_KEY, [...accounts.filter((a) => a.id !== id), account]);
      // Sem esta inscrição nenhum comentário da conta chega ao "comentário
      // vira DM". Só faz sentido com Instagram ligado à Página.
      const webhook = account.igUserId ? await inscreverNoWebhook(account.pageId, account.pageAccessToken) : undefined;
      return json({
        ok: true,
        webhook,
        account: {
          ...account,
          pageAccessToken: maskSecret(account.pageAccessToken),
          igAccessToken: account.igAccessToken ? maskSecret(account.igAccessToken) : undefined,
        },
      });
    }

    if (request.method === "DELETE") {
      const body = (await request.json()) as { id?: string };
      await removeById<MetaAccount>(kv, KV_KEY, body.id || "");
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }

  return json({ error: "Método não suportado" }, 405);
};
