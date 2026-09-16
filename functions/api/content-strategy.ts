import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList } from "../../cf-shared/kvStore";
import { listPosts, type WordPressSite } from "../../cf-shared/wordpress";
import {
  CONTENT_STRATEGY_KEY,
  MAX_STRATEGY_ITEMS,
  assessCannibalization,
  letterOf,
  uniqueTitles,
  type ContentStrategyItem,
  type ContentStrategyProject,
  type StrategyKind,
} from "../../cf-shared/contentStrategy";

type Env = AcessoEnv;
const SITES_KEY = "wordpress_sites";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};
const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

function findSite(sites: WordPressSite[], siteId: unknown): WordPressSite | null {
  const id = String(siteId || "").trim();
  return sites.find((site) => site.id === id) || null;
}

function projectItems(body: Record<string, unknown>, kind: StrategyKind): ContentStrategyItem[] {
  const now = Date.now();
  const values = kind === "cluster"
    ? [String(body.pillar || ""), ...(Array.isArray(body.satellites) ? body.satellites : [])]
    : (Array.isArray(body.terms) ? body.terms : []);
  const titles = uniqueTitles(values, MAX_STRATEGY_ITEMS);
  return titles.map((title, index) => ({
    id: now.toString(36) + "-" + index.toString(36) + "-" + crypto.randomUUID().slice(0, 8),
    title,
    keyword: title,
    role: kind === "cluster" ? (index === 0 ? "pillar" : "satellite") : "glossary",
    letter: kind === "glossary" ? letterOf(title) : undefined,
    status: "planned",
  }));
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identity = await identificar(request, env);
  if (!identity) return json({ error: "Não autorizado — faça login" }, 401);
  const kv = kvDoPedido(env, identity);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const [projects, sites] = await Promise.all([
    readList<ContentStrategyProject>(kv, CONTENT_STRATEGY_KEY),
    readList<WordPressSite>(kv, SITES_KEY),
  ]);

  if (request.method === "GET") {
    return json({ projects: projects.slice(-100).reverse() });
  }

  try {
    const body = await request.json() as Record<string, unknown>;

    if (request.method === "POST" && body.action === "scan_cannibalization") {
      const site = findSite(sites, body.siteId);
      if (!site) return json({ error: "Site WordPress não encontrado nesta conta." }, 404);
      const topics = uniqueTitles(Array.isArray(body.topics) ? body.topics : []);
      if (!topics.length) return json({ error: "Adicione ao menos uma pauta para analisar." }, 400);
      const posts = await listPosts(site, { perPage: 100 });
      const risks = assessCannibalization(topics, posts.map((post) => ({ id: post.id, title: post.title, url: post.url })));
      return json({ risks, checkedPosts: posts.length, checkedTopics: topics.length });
    }

    if (request.method === "POST") {
      const site = findSite(sites, body.siteId);
      if (!site) return json({ error: "Site WordPress não encontrado nesta conta." }, 404);
      const kind = String(body.kind || "") as StrategyKind;
      if (!["cluster", "glossary"].includes(kind)) return json({ error: "Tipo de estratégia inválido." }, 400);
      const items = projectItems(body, kind);
      if (items.length < (kind === "cluster" ? 2 : 1)) {
        return json({ error: kind === "cluster" ? "O cluster precisa de uma página pilar e ao menos um satélite." : "O glossário precisa de ao menos um termo." }, 400);
      }
      const now = new Date().toISOString();
      const name = String(body.name || (kind === "cluster" ? body.pillar : "Glossário")).trim().slice(0, 180);
      const project: ContentStrategyProject = {
        id: crypto.randomUUID(),
        kind,
        name: name || (kind === "cluster" ? "Cluster editorial" : "Glossário editorial"),
        siteId: site.id,
        siteLabel: site.label,
        audience: String(body.audience || "").trim().slice(0, 300) || undefined,
        intent: uniqueTitles(Array.isArray(body.intent) ? body.intent : [], 10),
        items,
        status: "planned",
        createdAt: now,
        updatedAt: now,
      };
      await writeList(kv, CONTENT_STRATEGY_KEY, [...projects, project].slice(-100));
      return json({ project }, 201);
    }

    if (request.method === "PATCH") {
      const id = String(body.id || "");
      const index = projects.findIndex((project) => project.id === id);
      if (index < 0) return json({ error: "Projeto editorial não encontrado." }, 404);
      const action = String(body.action || "");
      if (action !== "attach_batch") return json({ error: "Ação inválida. Use attach_batch." }, 400);
      const batchId = String(body.batchId || "").trim();
      if (!batchId) return json({ error: "batchId é obrigatório." }, 400);
      const current = projects[index];
      const updated: ContentStrategyProject = {
        ...current,
        batchId,
        status: "queued",
        updatedAt: new Date().toISOString(),
        items: current.items.map((item) => ({ ...item, status: "queued" })),
      };
      projects[index] = updated;
      await writeList(kv, CONTENT_STRATEGY_KEY, projects);
      return json({ project: updated });
    }

    return json({ error: "Método não suportado." }, 405);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 502);
  }
};
