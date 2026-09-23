// Artigos já publicados no WordPress — a matéria-prima da agenda da semana.
//
// O histórico já era gravado por wp-publish.ts (e lido pelo analytics de
// clique), mas não havia como a tela pedir essa lista. Sem ela, "cada artigo
// publicado vira um lote de posts sociais" viraria copiar e colar título e URL
// à mão, artigo por artigo.
//
// Só leitura, só o dono, e filtrado pelo perfil ativo — o mesmo site que o
// perfil enxerga no Content Studio.
//
// Rota: /api/wp-history   GET

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { filterAccountsByProfile, loadAssignments, resolveProfileId } from "../../cf-shared/profiles";
import { readList, type KVNamespace } from "../../cf-shared/kvStore";
import { listPosts, type WordPressSite } from "../../cf-shared/wordpress";
import { juntarArtigos, type ArtigoDaLista } from "../../cf-shared/artigosPublicados";

type Env = AcessoEnv;

interface WpHistoryEntry {
  id?: string;
  siteId?: string;
  siteLabel?: string;
  title?: string;
  postId?: number;
  url?: string;
  status?: string;
  scheduledAt?: string;
  createdAt?: string;
  error?: string;
  excerpt?: string;
  imageUrl?: string;
  origem?: string;
}

const HISTORY_KEY = "wordpress_post_history";
const SITES_KEY = "wordpress_sites";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "GET") return json({ error: "Método não suportado" }, 405);
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // O histórico é do cliente que publicou.
  const kv = kvDoPedido(env, identidade);

  const url = new URL(request.url);
  const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 200);

  const profileId = await resolveProfileId(kv, url.searchParams.get("profile_id"));
  const assignments = await loadAssignments(kv);
  const sites = await readList<WordPressSite>(kv, SITES_KEY);
  const visiveis = new Set(
    filterAccountsByProfile(sites, "wordpress", (s) => s.id, profileId, assignments).map((s) => s.id),
  );

  const history = await readList<WpHistoryEntry>(kv, HISTORY_KEY);
  const doHistorico: ArtigoDaLista[] = history
    // Tentativa que falhou não é artigo publicado, e sem URL não há o que
    // divulgar.
    .filter((h) => !h.error && h.url && h.siteId && visiveis.has(h.siteId))
    .map((h) => ({
      id: h.id || `${h.siteId}-${h.postId}`,
      siteId: h.siteId as string,
      siteLabel: h.siteLabel,
      title: h.title || "(sem título)",
      url: h.url as string,
      status: h.status,
      createdAt: h.createdAt,
      excerpt: h.excerpt,
      imageUrl: h.imageUrl,
      origem: h.origem || "content-studio",
    }));

  // DIRETO DOS SITES: artigo publicado por fora do histórico (rotinas antigas
  // pelo MCP, plugin, painel do WordPress) também tem de aparecer para ser
  // divulgado. Um site fora do ar não derruba a lista.
  let doSite: ArtigoDaLista[] = [];
  if (url.searchParams.get("sites") !== "0") {
    const alvos = sites.filter((s) => visiveis.has(s.id)).slice(0, 20);
    const porSite = await Promise.all(
      alvos.map(async (site) => {
        try {
          const posts = await listPosts(site, { status: "publish", perPage: 10 });
          return posts.map((p) => ({
            id: `${site.id}-${p.id}`,
            siteId: site.id,
            siteLabel: site.label,
            title: p.title || "(sem título)",
            url: p.url,
            status: p.status,
            createdAt: p.date,
            origem: "site",
          }));
        } catch {
          return [];
        }
      }),
    );
    doSite = porSite.flat();
  }

  const articles = juntarArtigos(doHistorico, doSite).slice(0, limit);

  return json({ kvConfigured: !!kv, profileId, articles });
};
