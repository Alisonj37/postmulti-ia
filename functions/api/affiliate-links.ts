// Catálogo de links de afiliado — o que faz o review dispensar colar URL.
//
// Segue o padrão dos sites WordPress (wp-sites.ts): lista no KV, filtrada pelo
// perfil ativo. Trocar de perfil troca o catálogo junto, que é o certo para
// quem toca vários nichos: o link do nicho de cozinha não deve aparecer quando
// se está escrevendo no site de tecnologia.
//
// Rota: /api/affiliate-links   GET [?q=] | POST {link} | DELETE {id}
//       GET com ?q= já devolve o resultado da busca por nome, que é
//       exatamente o que o Content Studio e o MCP precisam.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { removeById, type KVNamespace } from "../../cf-shared/kvStore";
import { ambiguousMatches, findInCatalog, type AffiliateLink } from "../../cf-shared/affiliateCatalog";
import { AFFILIATE_LINKS_KEY, loadAffiliateLinks, saveAffiliateLink } from "../../cf-shared/affiliateStore";

type Env = AcessoEnv;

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

  // O catálogo de links de afiliado é do cliente.
  const kv = kvDoPedido(env, identidade);

  const kvConfigured = !!kv;
  const url = new URL(request.url);

  if (request.method === "GET") {
    const links = await loadAffiliateLinks(kv, url.searchParams.get("profile_id"));
    const q = (url.searchParams.get("q") || "").trim();

    if (q) {
      const achado = findInCatalog(links, q);
      return json({
        kvConfigured,
        query: q,
        match: achado?.entry ?? null,
        // Quando não dá para escolher, dizer QUAIS eram os candidatos vale mais
        // do que "não encontrei" — o usuário corrige o pedido em vez de
        // cadastrar de novo algo que já existe.
        candidates: achado ? [] : ambiguousMatches(links, q),
        total: links.length,
      });
    }

    return json({ kvConfigured, links, total: links.length });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as Partial<AffiliateLink>;
      const link = await saveAffiliateLink(kv!, body);
      return json({ ok: true, link });
    }

    if (request.method === "DELETE") {
      const body = (await request.json()) as { id?: string };
      await removeById<AffiliateLink>(kv, AFFILIATE_LINKS_KEY, body.id || "");
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 400);
  }

  return json({ error: "Método não suportado" }, 405);
};
