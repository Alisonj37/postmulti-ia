// Contas do TikTok ligadas direto pela API oficial — sem passar pela Zernio.
//
// Mesmo padrão das outras contas diretas (youtube-accounts, linkedin-accounts):
// lista no KV, segredo mascarado no GET, filtragem pelo perfil ativo.
//
// Rota: /api/tiktok-accounts   GET | POST {account} | DELETE {id}

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { recusaDeConexao } from "../../cf-shared/contasConectadas";
import { filterAccountsByProfile, loadAssignments, resolveProfileId } from "../../cf-shared/profiles";
import { readList, writeList, removeById, maskSecret, resolveSecret, type KVNamespace } from "../../cf-shared/kvStore";
import type { TikTokAccount } from "../../cf-shared/tiktokApi";

type Env = AcessoEnv;

export const TIKTOK_KV_KEY = "tiktok_accounts";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // As contas do TikTok são do cliente.
  const kv = kvDoPedido(env, identidade);

  const kvConfigured = !!kv;

  if (request.method === "GET") {
    const all = await readList<TikTokAccount>(kv, TIKTOK_KV_KEY);
    const profileId = await resolveProfileId(kv, new URL(request.url).searchParams.get("profile_id"));
    const assignments = await loadAssignments(kv);
    const accounts = filterAccountsByProfile(all, "tiktok", (a) => a.id, profileId, assignments);
    // Nem o segredo do app nem o refresh token saem daqui em claro.
    const masked = accounts.map((a) => ({
      ...a,
      clientSecret: maskSecret(a.clientSecret),
      refreshToken: maskSecret(a.refreshToken),
    }));
    return json({ kvConfigured, accounts: masked, profileId });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as Partial<TikTokAccount>;
      if (!body.label?.trim() || !body.clientKey?.trim()) {
        return json({ error: "label e clientKey são obrigatórios" }, 400);
      }
      const accounts = await readList<TikTokAccount>(kv, TIKTOK_KV_KEY);
      const existing = body.id ? accounts.find((a) => a.id === body.id) : undefined;
      // O teto do plano, antes de gravar. Regravar uma conta que já existe
      // não conta como nova — senão o cliente do gratuito não conseguiria
      // nem corrigir um token vencido.
      const recusa = recusaDeConexao(identidade, "tiktok", accounts.length, !!existing);
      if (recusa) return recusa;

      // Mascarado de volta significa "não mexi neste campo" — sobrescrever com
      // a máscara apagaria a credencial de verdade.
      const clientSecret = resolveSecret(body.clientSecret, existing?.clientSecret);
      const refreshToken = resolveSecret(body.refreshToken, existing?.refreshToken);
      if (!clientSecret) return json({ error: "clientSecret é obrigatório" }, 400);
      if (!refreshToken) return json({ error: "Conecte a conta pelo botão de login do TikTok para obter o acesso." }, 400);

      const id = body.id || `tt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const account: TikTokAccount = {
        id,
        label: body.label.trim(),
        clientKey: body.clientKey.trim(),
        clientSecret,
        refreshToken,
        openId: body.openId,
        displayName: body.displayName,
        avatarUrl: body.avatarUrl,
        refreshExpiresAt: body.refreshExpiresAt,
      };

      await writeList(kv!, TIKTOK_KV_KEY, [...accounts.filter((a) => a.id !== id), account]);
      return json({
        ok: true,
        account: { ...account, clientSecret: maskSecret(account.clientSecret), refreshToken: maskSecret(account.refreshToken) },
      });
    }

    if (request.method === "DELETE") {
      const body = (await request.json()) as { id?: string };
      await removeById<TikTokAccount>(kv, TIKTOK_KV_KEY, body.id || "");
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 400);
  }

  return json({ error: "Método não suportado" }, 405);
};
