import {
  CONTENT_BATCHES_KEY,
  MAX_BATCH_ATTEMPTS,
  MAX_BATCH_ITEMS,
  MAX_BATCH_SOURCE_CHARS,
  batchStatusFromItems,
  validateContentBatch,
  type ContentBatch,
  type ContentBatchItem,
} from "./contentBatch";
import {
  CONTENT_STRATEGY_KEY,
  MAX_STRATEGY_ITEMS,
  assessCannibalization,
  groupDuplicateTitles,
  letterOf,
  uniqueTitles,
  type ContentStrategyItem,
  type ContentStrategyProject,
  type StrategyKind,
} from "./contentStrategy";
import {
  CONTENT_BACKUPS_KEY,
  MAX_CONTENT_BACKUPS,
  backupCounts,
  safeSiteDescriptors,
  summarizeOperations,
  type ContentBackup,
} from "./contentOperations";
import {
  CONTENT_AUTOMATION_CONTROLS_KEY,
  CONTENT_AUTOMATION_RULES_KEY,
  CONTENT_AUTOMATION_RUNS_KEY,
  applyContentAutomationControl,
  prepareContentAutomationRuleForStorage,
  type ContentAutomationControls,
  type ContentAutomationRule,
  type ContentAutomationRun,
} from "./contentAutomation";
import { ARTICLE_REVISIONS_KEY, type ArticleRevisionRecord } from "./articleRevision";
import { EDITORIAL_AUTHOR_KEY, EDITORIAL_TEMPLATES_KEY, EDITORIAL_TITLES_KEY } from "./editorialAssets";
import { MEDIA_KITS_KEY, WEB_STORY_RECORDS_KEY, type WebStoryRecord } from "./webStory";
import { inspectPostImages, replaceImageUrlInHtml } from "./imageRecovery";
import { buildRelatedBlock, injectContextualLinks, keywords, scoreRelated } from "./internalLinks";
import { readList, writeList, type KVNamespace } from "./kvStore";
import { buildLlmsTxt, inspectTechnicalSeoHtml, robotsIssues } from "./technicalSeo";
import {
  chooseCaptionTrack,
  extractYouTubeVideoId,
  parseCaptionTracks,
  transcriptFromJson3,
} from "./youtubeArticle";
import {
  getLlmsTxt,
  getMediaSourceUrl,
  getPost,
  getRankMathOptions,
  getRobotsTxt,
  listPlugins,
  listPosts,
  normalizeSiteUrl,
  updateLlmsTxt,
  updatePost,
  uploadFeaturedImage,
  type WordPressSite,
  type WpPostSummary,
} from "./wordpress";

interface ContentStudioMcpEnv {
  PMIA_KV?: KVNamespace;
}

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

const TOOL_NAMES = new Set([
  "manage_content_strategy",
  "manage_content_batch",
  "manage_wordpress_interlinks",
  "recover_wordpress_images",
  "youtube_article_source",
  "manage_content_calendar",
  "content_operations",
  "audit_content_site",
  "manage_wordpress_llms_txt",
  "scan_duplicate_content",
  "manage_content_automations",
]);

export const CONTENT_STUDIO_MCP_TOOLS = [
  {
    name: "manage_content_strategy",
    description:
      "Gerencia a estratégia editorial GEO do Content Studio: lista projetos, cria cluster pilar/satélites ou glossário A-Z, verifica canibalização e vincula um projeto a um lote.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "scan_cannibalization", "attach_batch"] },
        site_id: { type: "string", description: "Site via list_sites; obrigatório exceto em list." },
        kind: { type: "string", enum: ["cluster", "glossary"] },
        name: { type: "string" },
        pillar: { type: "string" },
        satellites: { type: "array", items: { type: "string" } },
        terms: { type: "array", items: { type: "string" } },
        audience: { type: "string" },
        intent: { type: "array", items: { type: "string" } },
        topics: { type: "array", items: { type: "string" } },
        project_id: { type: "string" },
        batch_id: { type: "string" },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "manage_content_batch",
    description:
      "Gerencia lotes de até 20 artigos do Content Studio: lista, cria, cancela ou recoloca itens com falha na fila com limite de tentativas.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "cancel", "retry"] },
        batch_id: { type: "string" },
        site_id: { type: "string" },
        kind: { type: "string", enum: ["news", "article", "review"] },
        publish_mode: { type: "string", enum: ["draft", "publish"] },
        topics: { type: "array", items: { type: "string" } },
        keyword: { type: "string" },
        categories: { type: "array", items: { type: "string" } },
        audience: { type: "string" },
        source_material: { type: "string" },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "manage_wordpress_interlinks",
    description:
      "Analisa ou aplica links internos seguros em um artigo WordPress. Só usa posts do mesmo site conectado, evita links repetidos e limita a três por execução.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["scan", "apply"] },
        site_id: { type: "string" },
        post_id: { type: "number" },
        candidate_ids: { type: "array", items: { type: "number" } },
        append_related: { type: "boolean" },
      },
      required: ["action", "site_id", "post_id"],
      additionalProperties: false,
    },
  },
  {
    name: "recover_wordpress_images",
    description:
      "Diagnostica imagens temporárias/quebradas de um artigo e permite reprocessar capa ou imagem do corpo para a mídia permanente do WordPress.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["scan", "replace_featured", "replace_body"] },
        site_id: { type: "string" },
        post_id: { type: "number" },
        image_url: { type: "string" },
        source_url: { type: "string" },
      },
      required: ["action", "site_id", "post_id"],
      additionalProperties: false,
    },
  },
  {
    name: "youtube_article_source",
    description:
      "Lê título, autor, miniatura e transcrição acessível de um vídeo do YouTube para usar como fonte de um artigo; informa quando a transcrição manual é necessária.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        preferred_language: { type: "string", description: "Padrão pt." },
      },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: "manage_content_calendar",
    description:
      "Lista rascunhos, pendentes e agendados de um site WordPress, agenda um artigo ou devolve um agendamento para rascunho.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "schedule", "unschedule"] },
        site_id: { type: "string" },
        post_id: { type: "number" },
        scheduled_at: { type: "string", description: "ISO 8601; pelo menos um minuto no futuro." },
      },
      required: ["action", "site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "content_operations",
    description:
      "Painel operacional do Content Studio: visão de filas/riscos/backups, criação e leitura de backup e restauração confirmada. Backups nunca incluem credenciais WordPress.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["overview", "backup_create", "backup_get", "backup_restore"] },
        label: { type: "string" },
        backup_id: { type: "string" },
        confirm_id: { type: "string", description: "Na restauração deve ser idêntico a backup_id." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "audit_content_site",
    description:
      "Executa diagnóstico do site conectado: WordPress REST, plugins, SEO, robots, sitemap, canonical, viewport, Open Graph, JSON-LD, hreflang e llms.txt.",
    inputSchema: {
      type: "object",
      properties: { site_id: { type: "string" } },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "manage_wordpress_llms_txt",
    description:
      "Lê, grava ou gera o /llms.txt do WordPress com até 50 conteúdos publicados, pelo conector PostMulti 1.5.0.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["get", "update", "generate"] },
        site_id: { type: "string" },
        content: { type: "string" },
        description: { type: "string" },
      },
      required: ["action", "site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "scan_duplicate_content",
    description:
      "Varre os artigos publicados de um site e agrupa os que tratam do mesmo assunto com títulos quase idênticos — o padrão de conteúdo duplicado que derruba o ranking no Google. Só lê: devolve o canônico sugerido (o mais antigo) e os duplicados de cada grupo, para você consolidar ou redirecionar.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Site via list_sites." },
        limit: { type: "number", description: "Quantos artigos publicados varrer (20 a 300, padrão 200)." },
      },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "manage_content_automations",
    description:
      "Piloto automático do Content Studio (Produção em massa → Controle das automações; o equivalente à SARA Autopilot do plugin GEO Método SEO). 'list' mostra cada regra — site, tipo, horário, se está ativa, última tentativa, último sucesso, próximo disparo, último erro, contas em que divulga — e as últimas execuções com o resultado. 'run_now' põe uma regra ativa para rodar no próximo minuto. 'set_enabled' liga ou pausa uma regra.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "run_now", "set_enabled"] },
        rule_id: { type: "string", description: "Id da regra (via action 'list'). Obrigatório em run_now e set_enabled." },
        enabled: { type: "boolean", description: "Em set_enabled: true liga, false pausa." },
        runs_limit: { type: "number", description: "Quantas execuções recentes devolver em 'list' (padrão 20, máx. 100)." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
] as const;

export function isContentStudioMcpTool(name: string): boolean {
  return TOOL_NAMES.has(name);
}

function kvOf(env: ContentStudioMcpEnv): KVNamespace {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare.");
  return env.PMIA_KV;
}

async function sitesOf(env: ContentStudioMcpEnv): Promise<WordPressSite[]> {
  return readList<WordPressSite>(kvOf(env), SITES_KEY);
}

async function siteOf(env: ContentStudioMcpEnv, siteId: unknown): Promise<WordPressSite> {
  const id = String(siteId || "").trim();
  if (!id) throw new Error("site_id é obrigatório; use list_sites.");
  const site = (await sitesOf(env)).find((item) => item.id === id);
  if (!site) throw new Error("Site WordPress não encontrado nesta conta.");
  return site;
}

function positiveId(value: unknown, name = "post_id"): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new Error(name + " inválido.");
  return id;
}

async function appendHistory(kv: KVNamespace, key: string, entry: Record<string, unknown>): Promise<void> {
  const current = await readList<Record<string, unknown>>(kv, key);
  await writeList(kv, key, [...current, entry].slice(-100));
}

function strategyItems(args: Record<string, unknown>, kind: StrategyKind): ContentStrategyItem[] {
  const values = kind === "cluster"
    ? [String(args.pillar || ""), ...(Array.isArray(args.satellites) ? args.satellites : [])]
    : (Array.isArray(args.terms) ? args.terms : []);
  return uniqueTitles(values, MAX_STRATEGY_ITEMS).map((title, index) => ({
    id: crypto.randomUUID(),
    title,
    keyword: title,
    role: kind === "cluster" ? (index === 0 ? "pillar" : "satellite") : "glossary",
    letter: kind === "glossary" ? letterOf(title) : undefined,
    status: "planned",
  }));
}

async function manageStrategy(env: ContentStudioMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const kv = kvOf(env);
  const projects = await readList<ContentStrategyProject>(kv, CONTENT_STRATEGY_KEY);
  const action = String(args.action || "");
  if (action === "list") return { projects: projects.slice(-100).reverse() };

  if (action === "scan_cannibalization") {
    const site = await siteOf(env, args.site_id);
    const topics = uniqueTitles(Array.isArray(args.topics) ? args.topics : []);
    if (!topics.length) throw new Error("Adicione ao menos uma pauta para analisar.");
    const posts = await listPosts(site, { perPage: 100 });
    return {
      risks: assessCannibalization(topics, posts.map((post) => ({ id: post.id, title: post.title, url: post.url }))),
      checkedPosts: posts.length,
      checkedTopics: topics.length,
    };
  }

  if (action === "attach_batch") {
    const projectId = String(args.project_id || "");
    const batchId = String(args.batch_id || "").trim();
    const index = projects.findIndex((project) => project.id === projectId);
    if (index < 0) throw new Error("Projeto editorial não encontrado.");
    if (!batchId) throw new Error("batch_id é obrigatório.");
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
    return { project: updated };
  }

  if (action !== "create") throw new Error("Ação inválida em manage_content_strategy.");
  const site = await siteOf(env, args.site_id);
  const kind = String(args.kind || "") as StrategyKind;
  if (!["cluster", "glossary"].includes(kind)) throw new Error("kind precisa ser cluster ou glossary.");
  const items = strategyItems(args, kind);
  if (items.length < (kind === "cluster" ? 2 : 1)) {
    throw new Error(kind === "cluster" ? "O cluster precisa de pilar e ao menos um satélite." : "O glossário precisa de ao menos um termo.");
  }
  const now = new Date().toISOString();
  const project: ContentStrategyProject = {
    id: crypto.randomUUID(),
    kind,
    name: String(args.name || (kind === "cluster" ? args.pillar : "Glossário editorial")).trim().slice(0, 180),
    siteId: site.id,
    siteLabel: site.label,
    audience: String(args.audience || "").trim().slice(0, 300) || undefined,
    intent: uniqueTitles(Array.isArray(args.intent) ? args.intent : [], 10),
    items,
    status: "planned",
    createdAt: now,
    updatedAt: now,
  };
  await writeList(kv, CONTENT_STRATEGY_KEY, [...projects, project].slice(-100));
  return { project };
}

function newBatch(args: Record<string, unknown>, site: WordPressSite): ContentBatch {
  const now = new Date().toISOString();
  const items: ContentBatchItem[] = (Array.isArray(args.topics) ? args.topics : [])
    .map(String)
    .map((topic) => topic.trim())
    .filter(Boolean)
    .slice(0, MAX_BATCH_ITEMS)
    .map((topic) => ({
      id: crypto.randomUUID(),
      topic,
      keyword: String(args.keyword || "").trim() || undefined,
      status: "queued",
      attempts: 0,
      lastError: null,
      postUrl: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
    }));
  return {
    id: crypto.randomUUID(),
    siteId: site.id,
    siteLabel: site.label,
    kind: String(args.kind || "") as ContentBatch["kind"],
    publishMode: String(args.publish_mode || "") as ContentBatch["publishMode"],
    categories: (Array.isArray(args.categories) ? args.categories : []).map(String).map((item) => item.trim()).filter(Boolean).slice(0, 20),
    audience: String(args.audience || "").trim() || undefined,
    sourceMaterial: String(args.source_material || "").slice(0, MAX_BATCH_SOURCE_CHARS) || undefined,
    items,
    status: "queued",
    maxAttempts: MAX_BATCH_ATTEMPTS,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    finishedAt: null,
    lastError: null,
  };
}

async function manageBatch(env: ContentStudioMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const kv = kvOf(env);
  const batches = await readList<ContentBatch>(kv, CONTENT_BATCHES_KEY);
  const action = String(args.action || "");
  if (action === "list") return { batches: batches.slice(-50).reverse() };
  if (action === "create") {
    const site = await siteOf(env, args.site_id);
    const batch = newBatch(args, site);
    const issue = validateContentBatch(batch);
    if (issue) throw new Error(issue);
    await writeList(kv, CONTENT_BATCHES_KEY, [...batches, batch].slice(-50));
    return { batch };
  }

  const id = String(args.batch_id || "");
  const index = batches.findIndex((batch) => batch.id === id);
  if (index < 0) throw new Error("Lote não encontrado nesta conta.");
  const batch = batches[index];
  if (action === "cancel") {
    batch.items = batch.items.map((item) =>
      ["queued", "running"].includes(item.status) ? { ...item, status: "cancelled", finishedAt: new Date().toISOString() } : item,
    );
    batch.status = batchStatusFromItems(batch.items, true);
    batch.finishedAt = new Date().toISOString();
  } else if (action === "retry") {
    batch.items = batch.items.map((item) =>
      item.status === "failed" && item.attempts < batch.maxAttempts
        ? { ...item, status: "queued", lastError: null, startedAt: null, finishedAt: null }
        : item,
    );
    batch.status = batchStatusFromItems(batch.items);
    batch.finishedAt = null;
  } else {
    throw new Error("Ação inválida em manage_content_batch.");
  }
  batch.updatedAt = new Date().toISOString();
  batches[index] = batch;
  await writeList(kv, CONTENT_BATCHES_KEY, batches);
  return { batch };
}

function visibleText(html: string): string {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&[a-z0-9#]+;/gi, " ").replace(/\s+/g, " ").trim();
}

function anchorFor(html: string, title: string): string | null {
  const text = visibleText(html).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return keywords(title).sort((a, b) => b.length - a.length).find((term) => text.includes(term)) || null;
}

function interlinkSuggestion(post: WpPostSummary, contentHtml: string, score: number) {
  const alreadyLinked = contentHtml.includes(post.url);
  const anchor = anchorFor(contentHtml, post.title);
  return { id: post.id, title: post.title, url: post.url, score, anchor, alreadyLinked, canInject: Boolean(anchor) && !alreadyLinked };
}

async function manageInterlinks(env: ContentStudioMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const kv = kvOf(env);
  const site = await siteOf(env, args.site_id);
  const postId = positiveId(args.post_id);
  const [post, allPosts] = await Promise.all([getPost(site, postId), listPosts(site, { perPage: 100 })]);
  const candidates = allPosts.filter((candidate) => candidate.id !== postId);
  const ranked = scoreRelated(candidates.map((candidate) => ({ title: candidate.title, url: candidate.url })), { title: post.title });
  const scores = new Map(ranked.map((item) => [item.url, item.score]));
  const ordered = [
    ...ranked.map((item) => candidates.find((candidate) => candidate.url === item.url)).filter(Boolean),
    ...candidates.filter((candidate) => !scores.has(candidate.url)),
  ] as WpPostSummary[];
  const suggestions = ordered.slice(0, 12).map((candidate) => interlinkSuggestion(candidate, post.contentRaw, scores.get(candidate.url) || 0));
  if (String(args.action) === "scan") return { post: { id: post.id, title: post.title, url: post.url }, suggestions, inspectedPosts: candidates.length };
  if (String(args.action) !== "apply") throw new Error("Ação inválida; use scan ou apply.");

  const requested = [...new Set((Array.isArray(args.candidate_ids) ? args.candidate_ids : []).map(Number).filter(Number.isInteger))].slice(0, 3);
  if (!requested.length) throw new Error("Selecione ao menos um candidate_id.");
  const selected = requested.map((id) => candidates.find((item) => item.id === id)).filter((item): item is WpPostSummary => Boolean(item));
  if (selected.length !== requested.length) throw new Error("Um artigo selecionado não pertence ao site.");

  const before = post.contentRaw;
  const contextual = selected
    .filter((candidate) => !before.includes(candidate.url))
    .map((candidate) => ({ anchor: anchorFor(before, candidate.title), url: candidate.url }))
    .filter((item): item is { anchor: string; url: string } => Boolean(item.anchor));
  let content = injectContextualLinks(before, contextual);
  const injected = selected.filter((candidate) => !before.includes(candidate.url) && content.includes(candidate.url));
  const remaining = selected.filter((candidate) => !before.includes(candidate.url) && !injected.some((item) => item.id === candidate.id));
  if (args.append_related !== false && remaining.length && !/class=["'][^"']*pmia-relacionados/i.test(content)) content += "\n\n" + buildRelatedBlock(remaining);
  const linked = selected.filter((candidate) => !before.includes(candidate.url) && content.includes(candidate.url));
  if (content === before) throw new Error("Nenhum link novo pôde ser inserido.");

  const updated = await updatePost(site, postId, { content });
  await appendHistory(kv, INTERLINK_HISTORY_KEY, {
    id: crypto.randomUUID(), siteId: site.id, postId, postTitle: post.title,
    linkedPostIds: linked.map((item) => item.id), linkedUrls: linked.map((item) => item.url),
    url: updated.link, createdAt: new Date().toISOString(),
  });
  return { ok: true, url: updated.link, linked: linked.map(({ id, title, url }) => ({ id, title, url })) };
}

function imageUrl(value: unknown): string {
  const raw = String(value || "").trim();
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new Error("image_url precisa ser uma URL válida."); }
  if (!["https:", "http:"].includes(parsed.protocol)) throw new Error("image_url precisa usar http ou https.");
  return raw;
}

function imageFileName(title: string, suffix: string): string {
  const slug = title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "imagem";
  return slug.slice(0, 70) + "-" + suffix + ".jpg";
}

async function recoverImages(env: ContentStudioMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const kv = kvOf(env);
  const site = await siteOf(env, args.site_id);
  const postId = positiveId(args.post_id);
  const post = await getPost(site, postId);
  const diagnostic = inspectPostImages({ contentHtml: post.contentRaw, featuredMediaId: post.featuredMediaId });
  const action = String(args.action || "");
  if (action === "scan") return { post: { id: post.id, title: post.title, url: post.url, featuredMediaId: post.featuredMediaId }, diagnostic };

  const replacement = imageUrl(args.image_url);
  if (action === "replace_featured") {
    const mediaId = await uploadFeaturedImage(site, replacement, imageFileName(post.title, "capa"));
    const updated = await updatePost(site, postId, { featuredMediaId: mediaId });
    await appendHistory(kv, IMAGE_HISTORY_KEY, { id: crypto.randomUUID(), siteId: site.id, postId, action, mediaId, url: updated.link, createdAt: new Date().toISOString() });
    return { ok: true, action, mediaId, url: updated.link };
  }
  if (action !== "replace_body") throw new Error("Ação inválida em recover_wordpress_images.");
  const sourceUrl = String(args.source_url || "").trim();
  if (!diagnostic.bodyImages.some((item) => item.src === sourceUrl && item.temporary)) {
    throw new Error("source_url não corresponde a uma imagem temporária encontrada neste artigo.");
  }
  const mediaId = await uploadFeaturedImage(site, replacement, imageFileName(post.title, "corpo"));
  const localUrl = await getMediaSourceUrl(site, mediaId);
  const content = replaceImageUrlInHtml(post.contentRaw, sourceUrl, localUrl);
  if (content === post.contentRaw) throw new Error("A imagem não foi localizada no HTML atual.");
  const updated = await updatePost(site, postId, { content });
  await appendHistory(kv, IMAGE_HISTORY_KEY, { id: crypto.randomUUID(), siteId: site.id, postId, action, sourceUrl, mediaId, url: updated.link, createdAt: new Date().toISOString() });
  return { ok: true, action, mediaId, localUrl, url: updated.link };
}

async function youtubeSource(args: Record<string, unknown>): Promise<unknown> {
  const videoId = extractYouTubeVideoId(String(args.url || ""));
  if (!videoId) throw new Error("URL ou ID de vídeo do YouTube inválido.");
  const videoUrl = "https://www.youtube.com/watch?v=" + videoId;
  const headers = { "User-Agent": "Mozilla/5.0 (compatible; PostMultiIA/1.0)" };
  const [metadataResponse, watchResponse] = await Promise.all([
    fetch("https://www.youtube.com/oembed?url=" + encodeURIComponent(videoUrl) + "&format=json", { headers }),
    fetch(videoUrl + "&hl=pt", { headers }),
  ]);
  const metadata = metadataResponse.ok ? await metadataResponse.json() as { title?: string; author_name?: string; thumbnail_url?: string } : {};
  let transcript = "";
  let captionLanguage: string | null = null;
  let captionKind: string | null = null;
  let captionError: string | null = null;
  if (watchResponse.ok) {
    const track = chooseCaptionTrack(parseCaptionTracks(await watchResponse.text()), [String(args.preferred_language || "pt"), "pt-BR", "pt", "en"]);
    if (track) {
      try {
        const response = await fetch(track.baseUrl + (track.baseUrl.includes("?") ? "&" : "?") + "fmt=json3", { headers });
        if (response.ok) {
          transcript = transcriptFromJson3(await response.json());
          captionLanguage = track.languageCode || null;
          captionKind = track.kind || null;
        } else captionError = "O YouTube recusou a leitura da faixa de legendas.";
      } catch {
        captionError = "A faixa de legendas não pôde ser convertida.";
      }
    } else captionError = "Este vídeo não oferece legendas acessíveis.";
  } else captionError = "O YouTube não liberou a página para leitura automática.";
  return {
    videoId, videoUrl, title: metadata.title || "Vídeo do YouTube " + videoId,
    author: metadata.author_name || null,
    thumbnailUrl: metadata.thumbnail_url || "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg",
    transcript, captionLanguage, captionKind,
    captionError: transcript ? null : captionError || "Transcrição indisponível; use o campo manual.",
  };
}

async function manageCalendar(env: ContentStudioMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const site = await siteOf(env, args.site_id);
  const action = String(args.action || "");
  if (action === "list") {
    const [future, drafts, pending] = await Promise.all([
      listPosts(site, { status: "future", perPage: 100 }),
      listPosts(site, { status: "draft", perPage: 50 }),
      listPosts(site, { status: "pending", perPage: 50 }),
    ]);
    return { future, drafts, pending };
  }
  const postId = positiveId(args.post_id);
  if (action === "unschedule") {
    const result = await updatePost(site, postId, { status: "draft" });
    return { ok: true, postId, status: result.status, url: result.link };
  }
  if (action !== "schedule") throw new Error("Ação inválida em manage_content_calendar.");
  const date = new Date(String(args.scheduled_at || ""));
  if (!Number.isFinite(date.getTime()) || date.getTime() < Date.now() + 60000) throw new Error("Agende pelo menos um minuto no futuro.");
  const result = await updatePost(site, postId, { status: "future", dateGmt: date.toISOString() });
  return { ok: true, postId, status: result.status, url: result.link, dateGmt: result.dateGmt };
}

async function operationalData(kv: KVNamespace): Promise<Record<string, unknown[]>> {
  const data: Record<string, unknown[]> = Object.fromEntries(
    await Promise.all(Object.entries(DATA_KEYS).map(async ([name, key]) => [name, await readList<unknown>(kv, key)])),
  );
  try {
    const author = await kv.get(EDITORIAL_AUTHOR_KEY);
    data.editorialAuthor = author ? [JSON.parse(author)] : [];
  } catch {
    data.editorialAuthor = [];
  }
  return data;
}

async function makeBackup(kv: KVNamespace, sites: WordPressSite[], label: string): Promise<ContentBackup> {
  const data = await operationalData(kv);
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

async function contentOperations(env: ContentStudioMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const kv = kvOf(env);
  const [sites, backups] = await Promise.all([sitesOf(env), readList<ContentBackup>(kv, CONTENT_BACKUPS_KEY)]);
  const action = String(args.action || "");
  if (action === "backup_create") {
    const backup = await makeBackup(kv, sites, String(args.label || ""));
    return { backup: { id: backup.id, label: backup.label, createdAt: backup.createdAt, counts: backup.counts } };
  }
  const id = String(args.backup_id || "");
  if (action === "backup_get") {
    const backup = backups.find((item) => item.id === id);
    if (!backup) throw new Error("Backup não encontrado nesta conta.");
    return { backup };
  }
  if (action === "backup_restore") {
    if (String(args.confirm_id || "") !== id) throw new Error("Confirmação de restauração inválida.");
    const backup = backups.find((item) => item.id === id);
    if (!backup) throw new Error("Backup não encontrado nesta conta.");
    await makeBackup(kv, sites, "Antes de restaurar: " + backup.label);
    for (const [name, values] of Object.entries(backup.data || {})) {
      if (name === "editorialAuthor" && Array.isArray(values) && values[0]) {
        await kv.put(EDITORIAL_AUTHOR_KEY, JSON.stringify(values[0]));
        continue;
      }
      const key = DATA_KEYS[name];
      if (key && Array.isArray(values)) await writeList(kv, key, values);
    }
    return { ok: true, restored: backup.counts, backupId: id };
  }
  if (action !== "overview") throw new Error("Ação inválida em content_operations.");
  const data = await operationalData(kv);
  return {
    summary: summarizeOperations({
      batches: data.batches as ContentBatch[],
      projects: data.projects as ContentStrategyProject[],
      revisions: data.revisions as ArticleRevisionRecord[],
      stories: data.stories as WebStoryRecord[],
      mediaKits: data.mediaKits,
      lastBackupAt: backups[0]?.createdAt,
    }),
    sites: safeSiteDescriptors(sites),
    backups: backups.map(({ id: backupId, label, createdAt, counts }) => ({ id: backupId, label, createdAt, counts })),
    recentFailedBatches: (data.batches as ContentBatch[]).filter((batch) => ["failed", "partial"].includes(batch.status)).slice(-10).reverse(),
  };
}

async function sitemap(site: WordPressSite): Promise<{ ok: boolean; url: string | null }> {
  const base = normalizeSiteUrl(site.baseUrl);
  for (const path of ["/sitemap_index.xml", "/wp-sitemap.xml"]) {
    try {
      const response = await fetch(base + path, { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "PostMultiIA-Diagnostic/1.0" } });
      const body = await response.text();
      if (response.ok && /<(?:sitemapindex|urlset)\b/i.test(body)) return { ok: true, url: base + path };
    } catch {
      // Tenta o próximo formato.
    }
  }
  return { ok: false, url: null };
}

function diagnostic(id: string, label: string, status: "pass" | "warn" | "block", detail: string) {
  return { id, label, status, detail };
}

async function auditSite(env: ContentStudioMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const site = await siteOf(env, args.site_id);
  const homepageUrl = normalizeSiteUrl(site.baseUrl);
  const [postsResult, pluginsResult, robotsResult, sitemapResult, llmsResult, rankMathResult, homepageResult] = await Promise.allSettled([
    listPosts(site, { perPage: 5 }),
    listPlugins(site),
    getRobotsTxt(site),
    sitemap(site),
    getLlmsTxt(site),
    getRankMathOptions(site),
    fetch(homepageUrl, { signal: AbortSignal.timeout(10000), headers: { "User-Agent": "PostMultiIA-TechnicalSEO/1.0" } }).then(async (response) => {
      if (!response.ok) throw new Error("Página inicial respondeu HTTP " + response.status + ".");
      return response.text();
    }),
  ]);
  const checks = [];
  checks.push(postsResult.status === "fulfilled"
    ? diagnostic("wordpress", "WordPress REST", "pass", "Autenticação válida; " + postsResult.value.length + " post(s) lido(s).")
    : diagnostic("wordpress", "WordPress REST", "block", postsResult.reason instanceof Error ? postsResult.reason.message : "Falha no WordPress REST."));
  if (pluginsResult.status === "fulfilled") {
    const active = pluginsResult.value.filter((plugin) => plugin.status === "active");
    const seo = active.find((plugin) => /rank math|yoast/i.test(plugin.name));
    checks.push(diagnostic("plugins", "Plugins", "pass", active.length + " plugin(s) ativo(s)."));
    checks.push(diagnostic("seo-plugin", "Plugin SEO", seo ? "pass" : "warn", seo ? seo.name + " ativo." : "Rank Math ou Yoast não identificado."));
  } else checks.push(diagnostic("plugins", "Plugins", "warn", "A conta WordPress não permite listar plugins."));
  if (robotsResult.status === "fulfilled") checks.push(...robotsIssues(robotsResult.value.content || ""));
  else checks.push(diagnostic("robots", "robots.txt", "warn", "Conector indisponível para leitura de robots.txt."));
  checks.push(sitemapResult.status === "fulfilled" && sitemapResult.value.ok
    ? diagnostic("sitemap", "Sitemap XML", "pass", "Encontrado em " + sitemapResult.value.url)
    : diagnostic("sitemap", "Sitemap XML", "warn", "Nenhum sitemap XML padrão respondeu corretamente."));
  checks.push(llmsResult.status === "fulfilled" && String(llmsResult.value.content || "").trim()
    ? diagnostic("llms", "llms.txt", "pass", "Arquivo publicado e legível.")
    : diagnostic("llms", "llms.txt", "warn", "llms.txt ausente ou conector anterior à versão 1.5.0."));
  checks.push(rankMathResult.status === "fulfilled"
    ? diagnostic("rankmath", "Rank Math", "pass", "Opções técnicas acessíveis pelo conector.")
    : diagnostic("rankmath", "Rank Math", "warn", "Opções do Rank Math indisponíveis."));
  if (homepageResult.status === "fulfilled") checks.push(...inspectTechnicalSeoHtml(homepageResult.value));
  else checks.push(diagnostic("homepage", "Página inicial", "block", homepageResult.reason instanceof Error ? homepageResult.reason.message : "Falha ao ler HTML."));
  return {
    site: { id: site.id, label: site.label, baseUrl: site.baseUrl },
    checks,
    blockers: checks.filter((item) => item.status === "block"),
    warnings: checks.filter((item) => item.status === "warn"),
    checkedAt: new Date().toISOString(),
  };
}

async function manageLlms(env: ContentStudioMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const site = await siteOf(env, args.site_id);
  const action = String(args.action || "");
  if (action === "get") return { site: site.label, ...(await getLlmsTxt(site)) };
  if (action === "update") {
    const content = String(args.content || "").trim();
    if (!content) throw new Error("content é obrigatório.");
    return { site: site.label, ...(await updateLlmsTxt(site, content + "\n")) };
  }
  if (action !== "generate") throw new Error("Ação inválida em manage_wordpress_llms_txt.");
  const posts = await listPosts(site, { status: "publish", perPage: 50 });
  const content = buildLlmsTxt({
    siteName: site.label,
    siteUrl: normalizeSiteUrl(site.baseUrl),
    description: String(args.description || "").trim() || undefined,
    articles: posts.map((post) => ({ title: post.title, url: post.url })),
  });
  return { site: site.label, generated: true, ...(await updateLlmsTxt(site, content)), content };
}

async function scanDuplicates(env: ContentStudioMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const site = await siteOf(env, args.site_id);
  const requested = Number(args.limit);
  const limit = Math.min(Math.max(Number.isFinite(requested) ? Math.trunc(requested) : 200, 20), 300);

  const posts: WpPostSummary[] = [];
  for (let page = 1; page <= 3 && posts.length < limit; page++) {
    const batch = await listPosts(site, { status: "publish", perPage: 100, page });
    posts.push(...batch);
    if (batch.length < 100) break;
  }

  const scanned = posts.slice(0, limit);
  const groups = groupDuplicateTitles(
    scanned.map((post) => ({ id: post.id, title: post.title, url: post.url, date: post.date })),
  );

  return {
    site: site.label,
    checkedPosts: scanned.length,
    duplicateGroups: groups.length,
    duplicatePosts: groups.reduce((total, group) => total + group.duplicates.length, 0),
    groups,
  };
}

/**
 * O mesmo que a tela faz em /api/content-automations: a regra guardada passa
 * pelos controles manuais (liga/pausa), que o Cron Worker nunca escreve.
 */
async function manageAutomations(env: ContentStudioMcpEnv, args: Record<string, unknown>): Promise<unknown> {
  const kv = kvOf(env);
  const rules = await readList<ContentAutomationRule>(kv, CONTENT_AUTOMATION_RULES_KEY);
  const controlsRaw = await kv.get(CONTENT_AUTOMATION_CONTROLS_KEY);
  const controls = (controlsRaw ? JSON.parse(controlsRaw) : {}) as ContentAutomationControls;
  const action = String(args.action || "");

  if (action === "list") {
    const limite = Math.min(100, Math.max(1, Number(args.runs_limit) || 20));
    const runs = await readList<ContentAutomationRun>(kv, CONTENT_AUTOMATION_RUNS_KEY);
    const publicas = rules.map((rule) => applyContentAutomationControl(rule, controls));
    return {
      summary: {
        rules: publicas.length,
        active: publicas.filter((r) => r.enabled).length,
        failing: publicas.filter((r) => r.enabled && r.lastError).length,
        queued: publicas.filter((r) => r.runRequestedAt).length,
      },
      rules: publicas.map((r) => ({
        id: r.id,
        name: r.name,
        enabled: r.enabled,
        site: r.siteLabel || r.siteId,
        site_id: r.siteId,
        kind: r.kind,
        niche: r.niche,
        publish_mode: r.publishMode,
        schedule: r.schedule,
        last_run_at: r.lastRunAt,
        last_success_at: r.lastSuccessAt,
        next_run_at: r.nextRunAt,
        last_error: r.lastError,
        run_requested_at: r.runRequestedAt || null,
        share_account_ids: r.shareAccountIds || [],
      })),
      runs: runs.slice(-limite).reverse(),
    };
  }

  const id = String(args.rule_id || "");
  const index = rules.findIndex((rule) => rule.id === id);
  if (index < 0) throw new Error("Regra de automação não encontrada nesta conta. Use action 'list' para ver os ids.");
  const current = applyContentAutomationControl(rules[index], controls);
  const now = new Date().toISOString();

  if (action === "run_now") {
    if (!current.enabled) throw new Error("Ative a automação antes de executar agora (action 'set_enabled').");
    rules[index] = { ...current, runRequestedAt: now, nextRunAt: now, lastError: null, updatedAt: now };
    await writeList(kv, CONTENT_AUTOMATION_RULES_KEY, rules);
    return { rule_id: id, queued: true, message: "Regra na fila: o agendador roda no próximo minuto." };
  }

  if (action === "set_enabled") {
    if (typeof args.enabled !== "boolean") throw new Error("Informe enabled: true ou false.");
    const ligar = args.enabled;
    const ligando = ligar && !current.enabled;
    controls[id] = ligar
      ? { enabled: true, updatedAt: now }
      : { enabled: false, updatedAt: now, schedule: current.schedule, lastError: current.lastError };
    await kv.put(CONTENT_AUTOMATION_CONTROLS_KEY, JSON.stringify(controls));
    const next: ContentAutomationRule = {
      ...current,
      enabled: ligar,
      updatedAt: now,
      runRequestedAt: ligar ? (ligando ? now : current.runRequestedAt) : null,
      nextRunAt: ligar ? (ligando ? now : current.nextRunAt) : null,
    };
    rules[index] = prepareContentAutomationRuleForStorage(next, controls);
    await writeList(kv, CONTENT_AUTOMATION_RULES_KEY, rules);
    return { rule_id: id, enabled: ligar };
  }

  throw new Error("Ação inválida em manage_content_automations.");
}

export async function executeContentStudioMcpTool(
  env: ContentStudioMcpEnv,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "manage_content_strategy": return manageStrategy(env, args);
    case "manage_content_batch": return manageBatch(env, args);
    case "manage_wordpress_interlinks": return manageInterlinks(env, args);
    case "recover_wordpress_images": return recoverImages(env, args);
    case "youtube_article_source": return youtubeSource(args);
    case "manage_content_calendar": return manageCalendar(env, args);
    case "content_operations": return contentOperations(env, args);
    case "audit_content_site": return auditSite(env, args);
    case "manage_wordpress_llms_txt": return manageLlms(env, args);
    case "scan_duplicate_content": return scanDuplicates(env, args);
    case "manage_content_automations": return manageAutomations(env, args);
    default: throw new Error("Ferramenta do Content Studio desconhecida: " + name);
  }
}
