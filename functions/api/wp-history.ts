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

import { requireSession } from "../../cf-shared/session";
import { filterAccountsByProfile, loadAssignments, resolveProfileId } from "../../cf-shared/profiles";
import { readList, type KVNamespace } from "../../cf-shared/kvStore";
import type { WordPressSite } from "../../cf-shared/wordpress";

interface Env {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
}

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
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  const url = new URL(request.url);
  const limit = Math.min(Number(url.searchParams.get("limit")) || 50, 200);

  const profileId = await resolveProfileId(env.PMIA_KV, url.searchParams.get("profile_id"));
  const assignments = await loadAssignments(env.PMIA_KV);
  const sites = await readList<WordPressSite>(env.PMIA_KV, SITES_KEY);
  const visiveis = new Set(
    filterAccountsByProfile(sites, "wordpress", (s) => s.id, profileId, assignments).map((s) => s.id),
  );

  const history = await readList<WpHistoryEntry>(env.PMIA_KV, HISTORY_KEY);
  const articles = history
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
    }))
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
    .slice(0, limit);

  return json({ kvConfigured: !!env.PMIA_KV, profileId, articles });
};
