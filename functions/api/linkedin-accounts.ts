// Direct LinkedIn account store — for clients who already have their own
// LinkedIn Developer app + a 60-day access token for their profile or
// Company Page, and don't use Zernio. Kept fully separate from Zernio.
// Backed by the same Cloudflare KV namespace as the API keys store.
// Session-protected. Route: /api/linkedin-accounts   GET | POST {account} | DELETE {id}

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { recusaDeConexao } from "../../cf-shared/contasConectadas";
import { filterAccountsByProfile, loadAssignments, resolveProfileId } from "../../cf-shared/profiles";
import { readList, writeList, removeById, maskSecret, resolveSecret, type KVNamespace } from "../../cf-shared/kvStore";

type Env = AcessoEnv;

export const KV_KEY = "linkedin_accounts";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

export interface LinkedInAccount {
  id: string;
  label: string;
  accessToken: string;
  authorUrn: string; // "urn:li:person:XXXX" or "urn:li:organization:XXXX"
  obtainedAt?: string; // ISO — used to warn when the 60-day token is due to expire
  expiresAt?: string;
  refreshToken?: string;
  postAsOrg?: boolean;
  connectionSource?: "oauth" | "manual";
}

function publicAccount(a: LinkedInAccount) {
  return {
    id: a.id,
    label: a.label,
    authorUrn: a.authorUrn,
    obtainedAt: a.obtainedAt,
    expiresAt: a.expiresAt,
    postAsOrg: a.postAsOrg,
    connectionSource: a.connectionSource,
    hasRefreshToken: Boolean(a.refreshToken),
    accessToken: maskSecret(a.accessToken),
  };
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // As contas do LinkedIn são do cliente.
  const kv = kvDoPedido(env, identidade);

  const kvConfigured = !!kv;

  if (request.method === "GET") {
    const all = await readList<LinkedInAccount>(kv, KV_KEY);
    // Narrow to the selected profile; "all"/unset passes everything through.
    const profileId = await resolveProfileId(kv, new URL(request.url).searchParams.get("profile_id"));
    const assignments = await loadAssignments(kv);
    const accounts = filterAccountsByProfile(all, "linkedin", (a) => a.id, profileId, assignments);
    return json({ kvConfigured, accounts: accounts.map(publicAccount), profileId });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as Partial<LinkedInAccount>;
      if (!body.label || !body.authorUrn) {
        return json({ error: "label e authorUrn são obrigatórios" }, 400);
      }
      const accounts = await readList<LinkedInAccount>(kv, KV_KEY);
      const existing = body.id ? accounts.find((a) => a.id === body.id) : undefined;
      // O teto do plano, antes de gravar. Regravar uma conta que já existe
      // não conta como nova — senão o cliente do gratuito não conseguiria
      // nem corrigir um token vencido.
      const recusa = recusaDeConexao(identidade, "linkedin", accounts.length, !!existing);
      if (recusa) return recusa;
      const accessToken = resolveSecret(body.accessToken, existing?.accessToken);
      const refreshToken = resolveSecret(body.refreshToken, existing?.refreshToken);
      if (!accessToken) return json({ error: "accessToken é obrigatório" }, 400);

      const id = body.id || `li-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      // Refresh obtainedAt/expiresAt whenever a new token is actually provided (skip on a pure metadata edit).
      const tokenUpdated = Boolean(body.accessToken && !String(body.accessToken).includes("••••"));
      const nowIso = new Date().toISOString();
      const obtainedAt = tokenUpdated ? nowIso : existing?.obtainedAt || nowIso;
      const expiresAt = body.expiresAt || (tokenUpdated ? new Date(Date.now() + 60 * 86_400_000).toISOString() : existing?.expiresAt);
      const account: LinkedInAccount = {
        id,
        label: body.label,
        accessToken,
        authorUrn: body.authorUrn,
        obtainedAt,
        expiresAt,
        refreshToken: refreshToken || undefined,
        postAsOrg: body.postAsOrg ?? (body.authorUrn.startsWith("urn:li:organization:") ? true : existing?.postAsOrg),
        connectionSource: body.connectionSource || existing?.connectionSource || "manual",
      };
      await writeList(kv!, KV_KEY, [...accounts.filter((a) => a.id !== id), account]);
      return json({ ok: true, account: publicAccount(account) });
    }

    if (request.method === "DELETE") {
      const body = (await request.json()) as { id?: string };
      await removeById<LinkedInAccount>(kv, KV_KEY, body.id || "");
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }

  return json({ error: "Método não suportado" }, 405);
};
