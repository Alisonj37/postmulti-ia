// Sites WordPress conectados — o destino dos artigos do Content Studio.
//
// Segue exatamente o padrão das outras contas diretas (youtube-accounts,
// linkedin-accounts): lista no KV, segredo mascarado no GET, filtragem pelo
// perfil ativo. Um site é uma "conta" da fonte "wordpress" para os Perfis,
// então trocar de perfil troca site e contas sociais de uma vez — que é o
// comportamento certo para quem toca vários nichos.
//
// Rota: /api/wp-sites   GET | POST {site} | DELETE {id}
//       POST {testId}   → testa as credenciais sem salvar nada

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { filterAccountsByProfile, loadAssignments, resolveProfileId } from "../../cf-shared/profiles";
import { readList, writeList, removeById, maskSecret, resolveSecret, type KVNamespace } from "../../cf-shared/kvStore";
import { normalizeSiteUrl, testConnection, type WordPressSite } from "../../cf-shared/wordpress";

type Env = AcessoEnv;

const KV_KEY = "wordpress_sites";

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

  // Os sites WordPress conectados são do cliente.
  const kv = kvDoPedido(env, identidade);

  const kvConfigured = !!kv;

  if (request.method === "GET") {
    const all = await readList<WordPressSite>(kv, KV_KEY);
    const profileId = await resolveProfileId(kv, new URL(request.url).searchParams.get("profile_id"));
    const assignments = await loadAssignments(kv);
    const sites = filterAccountsByProfile(all, "wordpress", (s) => s.id, profileId, assignments);
    return json({
      kvConfigured,
      sites: sites.map((s) => ({ ...s, appPassword: maskSecret(s.appPassword) })),
      profileId,
    });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as Partial<WordPressSite> & { testId?: string };
      const sites = await readList<WordPressSite>(kv, KV_KEY);

      // ── Testar credenciais de um site já salvo, sem alterá-lo.
      if (body.testId) {
        const site = sites.find((s) => s.id === body.testId);
        if (!site) return json({ error: "Site não encontrado" }, 404);
        try {
          const me = await testConnection(site);
          return json({ ok: true, user: me.name });
        } catch (e) {
          return json({ ok: false, error: e instanceof Error ? e.message : "Falha ao conectar" });
        }
      }

      if (!body.label || !body.baseUrl || !body.username) {
        return json({ error: "label, baseUrl e username são obrigatórios" }, 400);
      }

      const existing = body.id ? sites.find((s) => s.id === body.id) : undefined;
      const appPassword = resolveSecret(body.appPassword, existing?.appPassword);
      if (!appPassword) return json({ error: "appPassword é obrigatória" }, 400);

      const id = body.id || `wp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const site: WordPressSite = {
        id,
        label: body.label,
        baseUrl: normalizeSiteUrl(body.baseUrl),
        username: body.username.trim(),
        appPassword,
      };

      // Salvar credencial que não funciona só adia a descoberta do problema
      // para a hora da publicação, quando o artigo já está pronto.
      let warning: string | undefined;
      try {
        await testConnection(site);
      } catch (e) {
        warning = e instanceof Error ? e.message : "Não consegui validar as credenciais agora.";
      }

      await writeList(kv!, KV_KEY, [...sites.filter((s) => s.id !== id), site]);
      return json({
        ok: true,
        warning,
        site: { ...site, appPassword: maskSecret(site.appPassword) },
      });
    }

    if (request.method === "DELETE") {
      const body = (await request.json()) as { id?: string };
      await removeById<WordPressSite>(kv, KV_KEY, body.id || "");
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }

  return json({ error: "Método não suportado" }, 405);
};
