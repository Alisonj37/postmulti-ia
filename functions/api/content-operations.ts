import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import { CONTENT_BATCHES_KEY, type ContentBatch } from "../../cf-shared/contentBatch";
import { CONTENT_STRATEGY_KEY, type ContentStrategyProject } from "../../cf-shared/contentStrategy";
import { ARTICLE_REVISIONS_KEY, type ArticleRevisionRecord } from "../../cf-shared/articleRevision";
import { MEDIA_KITS_KEY, WEB_STORY_RECORDS_KEY, type WebStoryRecord } from "../../cf-shared/webStory";
import { EDITORIAL_AUTHOR_KEY, EDITORIAL_TEMPLATES_KEY, EDITORIAL_TITLES_KEY } from "../../cf-shared/editorialAssets";
import {
  CONTENT_BACKUPS_KEY,
  MAX_CONTENT_BACKUPS,
  backupCounts,
  safeSiteDescriptors,
  summarizeOperations,
  type ContentBackup,
} from "../../cf-shared/contentOperations";
import {
  getRobotsTxt,
  listPlugins,
  listPosts,
  normalizeSiteUrl,
  type WordPressSite,
} from "../../cf-shared/wordpress";
import {
  buildWordPressWxrXml,
  exportFullWordPressSiteClone,
  restoreFullWordPressSiteClone,
  type RestoreSiteCloneOptions,
  type WordPressSiteCloneBundle,
} from "../../cf-shared/wordpressSiteClone";

type Env = AcessoEnv;
const SITES_KEY = "wordpress_sites";
const INTERLINK_HISTORY_KEY = "content_studio:interlink_history:v1";
const IMAGE_HISTORY_KEY = "content_studio:image_recovery:v1";

const DATA_KEYS: Record<string, string> = {
  batches: CONTENT_BATCHES_KEY,
  projects: CONTENT_STRATEGY_KEY,
  revisions: ARTICLE_REVISIONS_KEY,
  stories: WEB_STORY_RECORDS_KEY,
  mediaKits: MEDIA_KITS_KEY,
  interlinks: INTERLINK_HISTORY_KEY,
  imageRecovery: IMAGE_HISTORY_KEY,
  editorialTitles: EDITORIAL_TITLES_KEY,
  editorialTemplates: EDITORIAL_TEMPLATES_KEY,
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};
const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function loadOperationalData(kv: KVNamespace): Promise<Record<string, unknown[]>> {
  const entries = await Promise.all(Object.entries(DATA_KEYS).map(async ([name, key]) => [name, await readList<unknown>(kv, key)] as const));
  const data: Record<string, unknown[]> = Object.fromEntries(entries);
  try {
    const author = await kv.get(EDITORIAL_AUTHOR_KEY);
    data.editorialAuthor = author ? [JSON.parse(author)] : [];
  } catch {
    data.editorialAuthor = [];
  }
  return data;
}

async function makeBackup(kv: KVNamespace, sites: WordPressSite[], label: string): Promise<ContentBackup> {
  const data = await loadOperationalData(kv);
  const backup: ContentBackup = {
    id: crypto.randomUUID(),
    label: String(label || "Backup operacional").trim().slice(0, 120),
    createdAt: new Date().toISOString(),
    counts: backupCounts(data),
    data,
    sites: safeSiteDescriptors(sites),
  };
  const backups = await readList<ContentBackup>(kv, CONTENT_BACKUPS_KEY);
  await writeList(kv, CONTENT_BACKUPS_KEY, [backup, ...backups].slice(0, MAX_CONTENT_BACKUPS));
  return backup;
}

function check(id: string, label: string, status: "pass" | "warn" | "block", detail: string) {
  return { id, label, status, detail };
}

async function sitemapDiagnostic(site: WordPressSite) {
  const base = normalizeSiteUrl(site.baseUrl);
  for (const path of ["/sitemap_index.xml", "/wp-sitemap.xml"]) {
    try {
      const response = await fetch(base + path, { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "PostMultiIA-Diagnostic/1.0" } });
      const body = await response.text();
      if (response.ok && /<(?:sitemapindex|urlset)\b/i.test(body)) return { ok: true, url: base + path };
    } catch {
      // Tenta o formato seguinte.
    }
  }
  return { ok: false, url: null };
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Método não suportado." }, 405);
  const identity = await identificar(request, env);
  if (!identity) return json({ error: "Não autorizado — faça login" }, 401);
  const kv = kvDoPedido(env, identity);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  try {
    const body = await request.json() as Record<string, unknown>;
    const action = String(body.action || "overview");
    const [sites, backups] = await Promise.all([
      readList<WordPressSite>(kv, SITES_KEY),
      readList<ContentBackup>(kv, CONTENT_BACKUPS_KEY),
    ]);

    if (action === "diagnose") {
      const siteId = String(body.siteId || "");
      const site = sites.find((item) => item.id === siteId);
      if (!site) return json({ error: "Site WordPress não encontrado nesta conta." }, 404);
      const [postsResult, pluginsResult, robotsResult, sitemapResult] = await Promise.allSettled([
        listPosts(site, { perPage: 5 }),
        listPlugins(site),
        getRobotsTxt(site),
        sitemapDiagnostic(site),
      ]);
      const checks = [];
      if (postsResult.status === "fulfilled") checks.push(check("wordpress", "WordPress REST", "pass", "Autenticação válida; " + postsResult.value.length + " post(s) lido(s)."));
      else checks.push(check("wordpress", "WordPress REST", "block", postsResult.reason instanceof Error ? postsResult.reason.message : "Falha ao consultar posts."));

      if (pluginsResult.status === "fulfilled") {
        const active = pluginsResult.value.filter((plugin) => plugin.status === "active");
        const seo = active.find((plugin) => /rank math|yoast/i.test(plugin.name));
        checks.push(check("plugins", "Plugins", "pass", active.length + " plugin(s) ativo(s)."));
        checks.push(check("seo-plugin", "Plugin SEO", seo ? "pass" : "warn", seo ? seo.name + " ativo." : "Rank Math ou Yoast não foi identificado."));
      } else checks.push(check("plugins", "Plugins", "warn", "A conta WordPress não permite listar plugins."));

      if (robotsResult.status === "fulfilled") {
        const robots = robotsResult.value.content || "";
        checks.push(check("robots", "robots.txt", /disallow:\s*\//i.test(robots) ? "block" : "pass", /disallow:\s*\//i.test(robots) ? "O site inteiro parece bloqueado para rastreadores." : "robots.txt acessível sem bloqueio global."));
      } else checks.push(check("robots", "robots.txt", "warn", robotsResult.reason instanceof Error ? robotsResult.reason.message : "Conector indisponível."));

      if (sitemapResult.status === "fulfilled" && sitemapResult.value.ok) checks.push(check("sitemap", "Sitemap XML", "pass", "Encontrado em " + sitemapResult.value.url));
      else checks.push(check("sitemap", "Sitemap XML", "warn", "Nenhum sitemap XML padrão respondeu corretamente."));

      return json({
        site: { id: site.id, label: site.label, baseUrl: site.baseUrl },
        checks,
        blockers: checks.filter((item) => item.status === "block"),
        warnings: checks.filter((item) => item.status === "warn"),
        checkedAt: new Date().toISOString(),
      });
    }

    if (action === "wp_full_clone_export") {
      const siteId = String(body.siteId || "");
      const site = sites.find((item) => item.id === siteId);
      if (!site) return json({ error: "Site WordPress de origem não encontrado nesta conta." }, 404);
      const bundle = await exportFullWordPressSiteClone(site);
      const wxrXml = buildWordPressWxrXml(bundle);
      return json({ bundle, wxrXml });
    }

    if (action === "wp_full_clone_restore") {
      const targetSiteId = String(body.targetSiteId || "");
      const targetSite = sites.find((item) => item.id === targetSiteId);
      if (!targetSite) return json({ error: "Site WordPress de destino não encontrado nesta conta." }, 404);
      const bundle = body.bundle as WordPressSiteCloneBundle | undefined;
      if (!bundle || bundle.schemaVersion !== "postmulti-wp-clone/v1") {
        return json({ error: "Arquivo de clone WordPress inválido ou corrompido." }, 400);
      }
      const options = (body.options && typeof body.options === "object")
        ? (body.options as RestoreSiteCloneOptions)
        : {};
      const result = await restoreFullWordPressSiteClone(targetSite, bundle, options);
      return json({ result });
    }

    if (action === "backup_create") {
      const backup = await makeBackup(kv, sites, String(body.label || ""));
      return json({ backup: { ...backup, data: undefined } }, 201);
    }

    if (action === "backup_get") {
      const backup = backups.find((item) => item.id === String(body.id || ""));
      if (!backup) return json({ error: "Backup não encontrado nesta conta." }, 404);
      return json({ backup });
    }

    if (action === "backup_restore") {
      const id = String(body.id || "");
      if (String(body.confirmId || "") !== id) return json({ error: "Confirmação de restauração inválida." }, 400);
      const backup = backups.find((item) => item.id === id);
      if (!backup) return json({ error: "Backup não encontrado nesta conta." }, 404);
      await makeBackup(kv, sites, "Antes de restaurar: " + backup.label);
      for (const [name, values] of Object.entries(backup.data || {})) {
        if (name === "editorialAuthor" && Array.isArray(values) && values[0]) {
          await kv.put(EDITORIAL_AUTHOR_KEY, JSON.stringify(values[0]));
          continue;
        }
        const key = DATA_KEYS[name];
        if (key && Array.isArray(values)) await writeList(kv, key, values);
      }
      return json({ ok: true, restored: backup.counts, backupId: id });
    }

    if (action !== "overview") return json({ error: "Ação inválida." }, 400);
    const data = await loadOperationalData(kv);
    const summary = summarizeOperations({
      batches: data.batches as ContentBatch[],
      projects: data.projects as ContentStrategyProject[],
      revisions: data.revisions as ArticleRevisionRecord[],
      stories: data.stories as WebStoryRecord[],
      mediaKits: data.mediaKits,
      lastBackupAt: backups[0]?.createdAt,
    });
    return json({
      summary,
      sites: sites.map((site) => ({ id: site.id, label: site.label, baseUrl: site.baseUrl })),
      backups: backups.map(({ id, label, createdAt, counts }) => ({ id, label, createdAt, counts })),
      recentFailedBatches: (data.batches as ContentBatch[]).filter((batch) => ["failed", "partial"].includes(batch.status)).slice(-10).reverse(),
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 502);
  }
};
