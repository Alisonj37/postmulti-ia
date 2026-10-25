import {
  basicAuthHeader,
  normalizeSiteUrl,
  wpEndpoint,
  type WordPressSite,
  type WpCategory,
  type WpMenu,
  type WpMenuItem,
  type WpMenuLocation,
  type WpPlugin,
  type WpPostStatus,
  type WpSidebar,
} from "./wordpress";

export interface WpTag {
  id: number;
  name: string;
  slug: string;
  count: number;
}

export interface ClonedWpPlugin extends WpPlugin {
  version?: string;
  description?: string;
  slug?: string;
}

export interface ClonedWpPost {
  id: number;
  title: string;
  slug: string;
  status: WpPostStatus;
  dateGmt: string;
  content: string;
  excerpt: string;
  categorySlugs: string[];
  tagSlugs: string[];
  featuredMediaUrl?: string;
  meta: Record<string, string>;
}

export interface ClonedWpPage {
  id: number;
  title: string;
  slug: string;
  status: WpPostStatus;
  dateGmt: string;
  content: string;
  excerpt: string;
  meta: Record<string, string>;
}

export interface ClonedMenuWithItems extends WpMenu {
  locations?: string[];
  items: WpMenuItem[];
}

export interface AdSensePreservationSummary {
  detectedPublisherIds: string[];
  hasAdsTxt: boolean;
  adsTxtLineCount: number;
  hasHeadScript: boolean;
  hasFooterScript: boolean;
  preservedSnippetsCount: number;
  sources: string[];
}

export interface WordPressSiteCloneBundle {
  schemaVersion: "postmulti-wp-clone/v1";
  exportedAt: string;
  sourceSite: {
    label: string;
    baseUrl: string;
    blogname: string;
    blogdescription: string;
    timezoneString: string;
    wplang: string;
    permalinkStructure: string;
    showOnFront: string;
    pageOnFrontSlug: string;
    pageForPostsSlug: string;
    connectorVersion: string;
  };
  adsenseAndScripts: {
    adsTxt: string;
    headCode: string;
    footerCode: string;
    publisherIds: string[];
    scriptOptions: Record<string, unknown>;
    sidebarsWidgets: Record<string, unknown>;
    widgetInstances: Record<string, unknown>;
    summary: AdSensePreservationSummary;
  };
  activeTheme: {
    name: string;
    version: string;
    stylesheet: string;
    template: string;
    themeMods: Record<string, unknown>;
    files: Record<string, string>;
  };
  plugins: ClonedWpPlugin[];
  seoOptions: {
    robotsTxt: string;
    llmsTxt: string;
    rankMath: {
      titles: Record<string, unknown>;
      general: Record<string, unknown>;
      sitemap: Record<string, unknown>;
    };
    yoast: Record<string, unknown>;
  };
  categories: WpCategory[];
  tags: WpTag[];
  menus: ClonedMenuWithItems[];
  menuLocations: WpMenuLocation[];
  sidebars: WpSidebar[];
  pages: ClonedWpPage[];
  posts: ClonedWpPost[];
}

export interface RestoreSiteCloneOptions {
  restorePlugins?: boolean;
  restoreThemeMods?: boolean;
  restoreThemeFiles?: boolean;
  restoreAdsenseAndScripts?: boolean;
  restoreSeoOptions?: boolean;
  restoreCategoriesAndTags?: boolean;
  restorePages?: boolean;
  restorePosts?: boolean;
  restoreMenus?: boolean;
  overwriteExistingPostsAndPages?: boolean;
}

export interface RestoreSiteCloneResult {
  ok: boolean;
  targetSiteUrl: string;
  restoredAt: string;
  counts: {
    pluginsInstalledOrActivated: number;
    pluginsSkipped: number;
    categoriesSynced: number;
    tagsSynced: number;
    pagesRestored: number;
    postsRestored: number;
    menusRestored: number;
    themeFilesSaved: number;
  };
  adsenseRestored: boolean;
  adsTxtRestored: boolean;
  seoOptionsRestored: boolean;
  themeModsRestored: boolean;
  warnings: string[];
}

const SEO_META_KEYS = [
  "rank_math_title",
  "rank_math_description",
  "rank_math_focus_keyword",
  "rank_math_canonical_url",
  "_yoast_wpseo_title",
  "_yoast_wpseo_metadesc",
  "_yoast_wpseo_focuskw",
  "_yoast_wpseo_canonical",
];

function extractPublisherIdsFromTexts(texts: string[]): string[] {
  const found = new Set<string>();
  const regex = /(?:ca-)?pub-\d{10,20}/gi;
  for (const text of texts) {
    if (!text) continue;
    const matches = text.match(regex);
    if (!matches) continue;
    for (const raw of matches) {
      const lower = raw.toLowerCase();
      found.add(lower.startsWith("ca-") ? lower : `ca-${lower}`);
    }
  }
  return Array.from(found);
}

function extractAdSenseScriptsFromHtml(html: string): string[] {
  if (!html) return [];
  const snippets: string[] = [];
  const scriptRegex = /<script\b[^>]*>[\s\S]*?<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(html)) !== null) {
    const tag = match[0];
    if (/googlesyndication\.com|adsbygoogle|ca-pub-\d+|google-site-verification|googletagmanager\.com/i.test(tag)) {
      snippets.push(tag.trim());
    }
  }
  const metaRegex = /<meta\b[^>]*name=["'](?:google-adsense-account|google-site-verification)["'][^>]*>/gi;
  while ((match = metaRegex.exec(html)) !== null) {
    snippets.push(match[0].trim());
  }
  return Array.from(new Set(snippets));
}

function cleanSeoMeta(rawMeta: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!rawMeta || typeof rawMeta !== "object") return result;
  const obj = rawMeta as Record<string, unknown>;
  for (const key of SEO_META_KEYS) {
    const val = obj[key];
    if (typeof val === "string" && val.trim() !== "") {
      result[key] = val;
    }
  }
  return result;
}

async function wpJson<T>(
  site: WordPressSite,
  path: string,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch
): Promise<T> {
  const auth = basicAuthHeader(site.username, site.appPassword);
  const url = wpEndpoint(site.baseUrl, path);
  const res = await fetchImpl(url, {
    ...init,
    headers: {
      Accept: "application/json",
      Authorization: auth,
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`WP REST ${path} (${res.status}): ${text.slice(0, 180)}`);
  }
  return (await res.json()) as T;
}

async function connectorJson<T>(
  site: WordPressSite,
  path: string,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch
): Promise<T> {
  const auth = basicAuthHeader(site.username, site.appPassword);
  const url = `${normalizeSiteUrl(site.baseUrl)}/wp-json/postmulti/v1/${path.replace(/^\/+/, "")}`;
  const res = await fetchImpl(url, {
    ...init,
    headers: {
      Accept: "application/json",
      Authorization: auth,
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Connector ${path} (${res.status}): ${text.slice(0, 180)}`);
  }
  return (await res.json()) as T;
}

async function fetchPaginatedWpContent(
  site: WordPressSite,
  resource: "posts" | "pages",
  maxPages: number,
  fetchImpl: typeof fetch
): Promise<Array<Record<string, unknown>>> {
  const auth = basicAuthHeader(site.username, site.appPassword);
  const all: Array<Record<string, unknown>> = [];
  const statuses = resource === "posts" ? "publish,draft,future,private" : "publish,draft,private";

  for (let page = 1; page <= maxPages; page++) {
    const url = wpEndpoint(
      site.baseUrl,
      `${resource}?per_page=100&page=${page}&context=edit&status=${statuses}&_embed=wp:featuredmedia`
    );
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: auth, Accept: "application/json" },
    });

    if (!res.ok) break;
    const items = (await res.json().catch(() => [])) as Array<Record<string, unknown>>;
    if (!Array.isArray(items) || items.length === 0) break;
    all.push(...items);
    if (items.length < 100) break;
  }

  if (all.length === 0) {
    const fallbackUrl = wpEndpoint(site.baseUrl, `${resource}?per_page=100&page=1&_embed=wp:featuredmedia`);
    const res = await fetchImpl(fallbackUrl, {
      method: "GET",
      headers: { Authorization: auth, Accept: "application/json" },
    });
    if (res.ok) {
      const items = (await res.json().catch(() => [])) as Array<Record<string, unknown>>;
      if (Array.isArray(items)) all.push(...items);
    }
  }

  return all;
}

export async function exportFullWordPressSiteClone(
  site: WordPressSite,
  fetchImpl: typeof fetch = fetch
): Promise<WordPressSiteCloneBundle> {
  const baseUrl = normalizeSiteUrl(site.baseUrl);

  // 1. Tenta consultar o endpoint dedicado do conector v1.6.0 (/wp-json/postmulti/v1/site-clone)
  const connectorData = await connectorJson<Record<string, unknown>>(site, "site-clone", { method: "GET" }, fetchImpl).catch(
    () => null
  );

  // 2. Coleta categorias, tags, menus, localizações, sidebars, posts e páginas em paralelo
  const [
    categoriesRes,
    tagsRes,
    menusRes,
    menuLocationsRaw,
    sidebarsRes,
    rawPosts,
    rawPages,
  ] = await Promise.all([
    wpJson<WpCategory[]>(site, "categories?per_page=100", {}, fetchImpl).catch(() => [] as WpCategory[]),
    wpJson<WpTag[]>(site, "tags?per_page=100", {}, fetchImpl).catch(() => [] as WpTag[]),
    wpJson<Array<WpMenu & { locations?: string[] }>>(site, "menus?per_page=100", {}, fetchImpl).catch(
      () => [] as Array<WpMenu & { locations?: string[] }>
    ),
    wpJson<Record<string, { name: string; description: string; menu: number }> | WpMenuLocation[]>(
      site,
      "menu-locations",
      {},
      fetchImpl
    ).catch(() => ({} as Record<string, { name: string; description: string; menu: number }>)),
    wpJson<WpSidebar[]>(site, "sidebars", {}, fetchImpl).catch(() => [] as WpSidebar[]),
    fetchPaginatedWpContent(site, "posts", 50, fetchImpl),
    fetchPaginatedWpContent(site, "pages", 20, fetchImpl),
  ]);

  const menuLocationsRes: WpMenuLocation[] = Array.isArray(menuLocationsRaw)
    ? menuLocationsRaw
    : Object.entries(menuLocationsRaw || {}).map(([location, val]) => ({
        location,
        name: val.name,
        description: val.description,
        menuId: val.menu,
      }));

  const catIdToSlug = new Map<number, string>();
  for (const cat of categoriesRes) catIdToSlug.set(cat.id, cat.slug);
  const tagIdToSlug = new Map<number, string>();
  for (const tag of tagsRes) tagIdToSlug.set(tag.id, tag.slug);

  // Itens de cada menu
  const menusWithItems: ClonedMenuWithItems[] = [];
  for (const menu of menusRes) {
    const rawItems = await wpJson<
      Array<{
        id: number;
        title?: { rendered?: string } | string;
        url?: string;
        type?: string;
        object?: string;
        object_id?: number;
        parent?: number;
        menu_order?: number;
      }>
    >(site, `menu-items?menus=${menu.id}&per_page=100`, {}, fetchImpl).catch(() => []);
    const items: WpMenuItem[] = rawItems.map((i) => ({
      id: Number(i.id ?? 0),
      title: typeof i.title === "string" ? i.title : String(i.title?.rendered ?? ""),
      url: String(i.url ?? ""),
      type: String(i.type ?? "custom"),
      object: String(i.object ?? "custom"),
      objectId: Number(i.object_id ?? 0),
      parent: Number(i.parent ?? 0),
      order: Number(i.menu_order ?? 1),
    }));
    menusWithItems.push({ ...menu, items });
  }

  // Mapeia Posts
  const posts: ClonedWpPost[] = rawPosts.map((raw) => {
    const titleObj = (raw.title ?? {}) as { raw?: string; rendered?: string };
    const contentObj = (raw.content ?? {}) as { raw?: string; rendered?: string };
    const excerptObj = (raw.excerpt ?? {}) as { raw?: string; rendered?: string };
    const catIds = Array.isArray(raw.categories) ? (raw.categories as number[]) : [];
    const tagIds = Array.isArray(raw.tags) ? (raw.tags as number[]) : [];
    const embedded = raw._embedded as { "wp:featuredmedia"?: Array<{ source_url?: string }> } | undefined;
    const featuredMediaUrl = embedded?.["wp:featuredmedia"]?.[0]?.source_url;
    const statusRaw = String(raw.status || "publish") as WpPostStatus;

    return {
      id: Number(raw.id ?? 0),
      title: String(titleObj.raw ?? titleObj.rendered ?? ""),
      slug: String(raw.slug ?? ""),
      status: ["publish", "draft", "future", "pending", "private"].includes(statusRaw) ? statusRaw : "publish",
      dateGmt: String(raw.date_gmt ?? raw.date ?? new Date().toISOString()),
      content: String(contentObj.raw ?? contentObj.rendered ?? ""),
      excerpt: String(excerptObj.raw ?? excerptObj.rendered ?? ""),
      categorySlugs: catIds.map((id) => catIdToSlug.get(id) || "").filter(Boolean),
      tagSlugs: tagIds.map((id) => tagIdToSlug.get(id) || "").filter(Boolean),
      featuredMediaUrl: typeof featuredMediaUrl === "string" ? featuredMediaUrl : undefined,
      meta: cleanSeoMeta(raw.meta),
    };
  });

  // Mapeia Páginas
  const pages: ClonedWpPage[] = rawPages.map((raw) => {
    const titleObj = (raw.title ?? {}) as { raw?: string; rendered?: string };
    const contentObj = (raw.content ?? {}) as { raw?: string; rendered?: string };
    const excerptObj = (raw.excerpt ?? {}) as { raw?: string; rendered?: string };
    const statusRaw = String(raw.status || "publish") as WpPostStatus;

    return {
      id: Number(raw.id ?? 0),
      title: String(titleObj.raw ?? titleObj.rendered ?? ""),
      slug: String(raw.slug ?? ""),
      status: ["publish", "draft", "future", "pending", "private"].includes(statusRaw) ? statusRaw : "publish",
      dateGmt: String(raw.date_gmt ?? raw.date ?? new Date().toISOString()),
      content: String(contentObj.raw ?? contentObj.rendered ?? ""),
      excerpt: String(excerptObj.raw ?? excerptObj.rendered ?? ""),
      meta: cleanSeoMeta(raw.meta),
    };
  });

  // 3. Tema Ativo + Arquivos do Tema
  let activeThemeName = "";
  let activeThemeVersion = "";
  let activeStylesheet = "";
  let activeTemplate = "";
  let themeMods: Record<string, unknown> = {};
  let themeFiles: Record<string, string> = {};

  if (connectorData?.active_theme && typeof connectorData.active_theme === "object") {
    const at = connectorData.active_theme as Record<string, unknown>;
    activeThemeName = String(at.name ?? "");
    activeThemeVersion = String(at.version ?? "");
    activeStylesheet = String(at.stylesheet ?? "");
    activeTemplate = String(at.template ?? "");
    themeMods = (at.theme_mods && typeof at.theme_mods === "object" && !Array.isArray(at.theme_mods))
      ? (at.theme_mods as Record<string, unknown>)
      : {};
    themeFiles = (at.files && typeof at.files === "object" && !Array.isArray(at.files))
      ? (at.files as Record<string, string>)
      : {};
  } else {
    const themes = await wpJson<
      Array<{ stylesheet: string; template?: string; name?: { rendered?: string } | string; version?: string }>
    >(site, "themes?status=active", {}, fetchImpl).catch(() => []);
    if (themes[0]) {
      activeStylesheet = themes[0].stylesheet;
      activeTemplate = themes[0].template ?? themes[0].stylesheet;
      activeThemeName = typeof themes[0].name === "string" ? themes[0].name : String(themes[0].name?.rendered ?? activeStylesheet);
      activeThemeVersion = String(themes[0].version ?? "");
    }
    const fileList = await connectorJson<Array<{ path: string; bytes: number }>>(
      site,
      "theme-files?types=php,css,js,txt",
      {},
      fetchImpl
    ).catch(() => []);
    for (const fileMeta of fileList.slice(0, 35)) {
      if (fileMeta.bytes <= 300000) {
        const fileData = await connectorJson<{ path: string; content: string }>(
          site,
          `theme-file?path=${encodeURIComponent(fileMeta.path)}`,
          {},
          fetchImpl
        ).catch(() => null);
        if (fileData?.content) {
          themeFiles[fileMeta.path] = fileData.content;
        }
      }
    }
  }

  // 4. Plugins e Opções de SEO
  let plugins: ClonedWpPlugin[] = [];
  if (Array.isArray(connectorData?.plugins)) {
    plugins = (connectorData.plugins as Array<Record<string, unknown>>).map((p) => ({
      plugin: String(p.plugin ?? ""),
      slug: String(p.slug ?? String(p.plugin ?? "").split("/")[0]),
      status: p.status === "active" ? "active" : "inactive",
      name: String(p.name ?? ""),
      version: String(p.version ?? ""),
      description: String(p.description ?? ""),
    }));
  } else {
    plugins = await wpJson<ClonedWpPlugin[]>(site, "plugins?per_page=100", {}, fetchImpl).catch(() => []);
  }

  let robotsTxt = "";
  let llmsTxt = "";
  let rankMath = {
    titles: {} as Record<string, unknown>,
    general: {} as Record<string, unknown>,
    sitemap: {} as Record<string, unknown>,
  };
  let yoast: Record<string, unknown> = {};

  if (connectorData?.seo_options && typeof connectorData.seo_options === "object") {
    const seo = connectorData.seo_options as Record<string, unknown>;
    robotsTxt = String(seo.robots_txt ?? "");
    llmsTxt = String(seo.llms_txt ?? "");
    if (seo.rank_math && typeof seo.rank_math === "object") {
      const rm = seo.rank_math as Record<string, unknown>;
      rankMath = {
        titles: (rm.titles as Record<string, unknown>) || {},
        general: (rm.general as Record<string, unknown>) || {},
        sitemap: (rm.sitemap as Record<string, unknown>) || {},
      };
    }
    if (seo.yoast && typeof seo.yoast === "object") {
      yoast = seo.yoast as Record<string, unknown>;
    }
  } else {
    const [rob, llms, rm] = await Promise.all([
      connectorJson<{ content: string }>(site, "robots-txt", {}, fetchImpl).catch(() => ({ content: "" })),
      connectorJson<{ content: string }>(site, "llms-txt", {}, fetchImpl).catch(() => ({ content: "" })),
      connectorJson<{ titles: Record<string, unknown>; general: Record<string, unknown>; sitemap: Record<string, unknown> }>(
        site,
        "rank-math-options",
        {},
        fetchImpl
      ).catch(() => ({ titles: {}, general: {}, sitemap: {} })),
    ]);
    robotsTxt = rob.content;
    llmsTxt = llms.content;
    rankMath = rm;
  }

  // 5. Google AdSense, ads.txt e Códigos <head>/<footer>
  let adsTxt = "";
  let headCode = "";
  let footerCode = "";
  let scriptOptions: Record<string, unknown> = {};
  let sidebarsWidgets: Record<string, unknown> = {};
  let widgetInstances: Record<string, unknown> = {};
  let connectorPubIds: string[] = [];

  if (connectorData?.adsense_and_scripts && typeof connectorData.adsense_and_scripts === "object") {
    const ads = connectorData.adsense_and_scripts as Record<string, unknown>;
    adsTxt = String(ads.ads_txt ?? "");
    headCode = String(ads.head_code ?? "");
    footerCode = String(ads.footer_code ?? "");
    if (Array.isArray(ads.publisher_ids)) {
      connectorPubIds = ads.publisher_ids.map((id) => String(id));
    }
    if (ads.script_options && typeof ads.script_options === "object" && !Array.isArray(ads.script_options)) {
      scriptOptions = ads.script_options as Record<string, unknown>;
    }
    if (ads.sidebars_widgets && typeof ads.sidebars_widgets === "object" && !Array.isArray(ads.sidebars_widgets)) {
      sidebarsWidgets = ads.sidebars_widgets as Record<string, unknown>;
    }
    if (ads.widget_instances && typeof ads.widget_instances === "object" && !Array.isArray(ads.widget_instances)) {
      widgetInstances = ads.widget_instances as Record<string, unknown>;
    }
  }

  if (!adsTxt) {
    try {
      const adsRes = await fetchImpl(`${baseUrl}/ads.txt`, { method: "GET" });
      if (adsRes.ok) {
        const txt = await adsRes.text();
        if (/google\.com\s*,\s*pub-\d+/i.test(txt)) {
          adsTxt = txt.trim();
        }
      }
    } catch {
      // Sem ads.txt público
    }
  }

  let extractedPublicHeadSnippets: string[] = [];
  try {
    const homeRes = await fetchImpl(baseUrl, { method: "GET" });
    if (homeRes.ok) {
      const homeHtml = await homeRes.text();
      extractedPublicHeadSnippets = extractAdSenseScriptsFromHtml(homeHtml);
      if (!headCode && extractedPublicHeadSnippets.length > 0) {
        headCode = extractedPublicHeadSnippets.join("\n");
      }
    }
  } catch {
    // Sem acesso público à home
  }

  const sources: string[] = [];
  if (adsTxt.trim() !== "") sources.push("ads.txt");
  if (headCode.trim() !== "") sources.push("wp_head");
  if (footerCode.trim() !== "") sources.push("wp_footer");
  if (Object.keys(scriptOptions).length > 0) sources.push("plugin_options");
  if (Object.keys(widgetInstances).length > 0) sources.push("widgets");
  for (const [filePath, content] of Object.entries(themeFiles)) {
    if (/(?:ca-)?pub-\d{10,20}|adsbygoogle/i.test(content)) {
      sources.push(`theme:${filePath}`);
    }
  }

  const allDetectedPubIds = Array.from(
    new Set([
      ...connectorPubIds,
      ...extractPublisherIdsFromTexts([
        adsTxt,
        headCode,
        footerCode,
        JSON.stringify(scriptOptions),
        JSON.stringify(widgetInstances),
        ...Object.values(themeFiles),
        ...posts.map((p) => p.content),
        ...pages.map((p) => p.content),
      ]),
    ])
  );

  if (!adsTxt && allDetectedPubIds.length > 0) {
    adsTxt = allDetectedPubIds
      .map((id) => `google.com, ${id.replace(/^ca-/i, "")}, DIRECT, f08c47fec0942fa0`)
      .join("\n");
    sources.push("ads.txt (auto-reconstruído do Publisher ID)");
  }

  const adsTxtLines = adsTxt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  const siteMeta = (connectorData?.site_meta && typeof connectorData.site_meta === "object")
    ? (connectorData.site_meta as Record<string, unknown>)
    : {};

  const summary: AdSensePreservationSummary = {
    detectedPublisherIds: allDetectedPubIds,
    hasAdsTxt: adsTxtLines.length > 0,
    adsTxtLineCount: adsTxtLines.length,
    hasHeadScript: headCode.trim() !== "" || extractedPublicHeadSnippets.length > 0,
    hasFooterScript: footerCode.trim() !== "",
    preservedSnippetsCount:
      extractedPublicHeadSnippets.length +
      Object.keys(scriptOptions).length +
      (headCode ? 1 : 0) +
      (footerCode ? 1 : 0),
    sources: Array.from(new Set(sources)),
  };

  return {
    schemaVersion: "postmulti-wp-clone/v1",
    exportedAt: new Date().toISOString(),
    sourceSite: {
      label: site.label,
      baseUrl,
      blogname: String(siteMeta.blogname ?? site.label),
      blogdescription: String(siteMeta.blogdescription ?? ""),
      timezoneString: String(siteMeta.timezone_string ?? "America/Sao_Paulo"),
      wplang: String(siteMeta.wplang ?? "pt_BR"),
      permalinkStructure: String(siteMeta.permalink_structure ?? "/%postname%/"),
      showOnFront: String(siteMeta.show_on_front ?? "posts"),
      pageOnFrontSlug: String(siteMeta.page_on_front_slug ?? ""),
      pageForPostsSlug: String(siteMeta.page_for_posts_slug ?? ""),
      connectorVersion: String(connectorData?.connector_version ?? "fallback-rest"),
    },
    adsenseAndScripts: {
      adsTxt,
      headCode,
      footerCode,
      publisherIds: allDetectedPubIds,
      scriptOptions,
      sidebarsWidgets,
      widgetInstances,
      summary,
    },
    activeTheme: {
      name: activeThemeName,
      version: activeThemeVersion,
      stylesheet: activeStylesheet,
      template: activeTemplate,
      themeMods,
      files: themeFiles,
    },
    plugins,
    seoOptions: {
      robotsTxt,
      llmsTxt,
      rankMath,
      yoast,
    },
    categories: categoriesRes,
    tags: tagsRes,
    menus: menusWithItems,
    menuLocations: menuLocationsRes,
    sidebars: sidebarsRes,
    pages,
    posts,
  };
}

function escapeXml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function cdata(value: string): string {
  const safe = String(value ?? "").replace(/]]>/g, "]]]]><![CDATA[>");
  return `<![CDATA[${safe}]]>`;
}

/**
 * Gera um arquivo XML no formato oficial WordPress WXR 1.2 (WordPress eXtended RSS).
 */
export function buildWordPressWxrXml(bundle: WordPressSiteCloneBundle): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8" ?>',
    '<rss version="2.0"',
    '  xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/"',
    '  xmlns:content="http://purl.org/rss/1.0/modules/content/"',
    '  xmlns:wfw="http://wellformedweb.org/CommentAPI/"',
    '  xmlns:dc="http://purl.org/dc/elements/1.1/"',
    '  xmlns:wp="http://wordpress.org/export/1.2/"',
    '>',
    '<channel>',
    `  <title>${escapeXml(bundle.sourceSite.blogname || bundle.sourceSite.label)}</title>`,
    `  <link>${escapeXml(bundle.sourceSite.baseUrl)}</link>`,
    `  <description>${escapeXml(bundle.sourceSite.blogdescription)}</description>`,
    `  <pubDate>${new Date(bundle.exportedAt).toUTCString()}</pubDate>`,
    `  <language>${escapeXml(bundle.sourceSite.wplang || "pt-BR")}</language>`,
    '  <wp:wxr_version>1.2</wp:wxr_version>',
    `  <wp:base_site_url>${escapeXml(bundle.sourceSite.baseUrl)}</wp:base_site_url>`,
    `  <wp:base_blog_url>${escapeXml(bundle.sourceSite.baseUrl)}</wp:base_blog_url>`,
  ];

  for (const cat of bundle.categories) {
    lines.push(
      "  <wp:category>",
      `    <wp:term_id>${cat.id}</wp:term_id>`,
      `    <wp:category_nicename>${cdata(cat.slug)}</wp:category_nicename>`,
      `    <wp:cat_name>${cdata(cat.name)}</wp:cat_name>`,
      "  </wp:category>"
    );
  }

  for (const tag of bundle.tags) {
    lines.push(
      "  <wp:tag>",
      `    <wp:term_id>${tag.id}</wp:term_id>`,
      `    <wp:tag_slug>${cdata(tag.slug)}</wp:tag_slug>`,
      `    <wp:tag_name>${cdata(tag.name)}</wp:tag_name>`,
      "  </wp:tag>"
    );
  }

  const appendItem = (
    item: {
      id: number;
      title: string;
      slug: string;
      status: string;
      dateGmt: string;
      content: string;
      excerpt: string;
      meta: Record<string, string>;
      categorySlugs?: string[];
      tagSlugs?: string[];
    },
    postType: "post" | "page"
  ) => {
    const dateStr = item.dateGmt ? item.dateGmt.replace("T", " ").slice(0, 19) : "2026-01-01 00:00:00";
    lines.push(
      "  <item>",
      `    <title>${cdata(item.title)}</title>`,
      `    <link>${escapeXml(`${bundle.sourceSite.baseUrl}/${item.slug}/`)}</link>`,
      `    <dc:creator>${cdata("admin")}</dc:creator>`,
      `    <content:encoded>${cdata(item.content)}</content:encoded>`,
      `    <excerpt:encoded>${cdata(item.excerpt)}</excerpt:encoded>`,
      `    <wp:post_id>${item.id}</wp:post_id>`,
      `    <wp:post_date>${cdata(dateStr)}</wp:post_date>`,
      `    <wp:post_date_gmt>${cdata(dateStr)}</wp:post_date_gmt>`,
      `    <wp:post_name>${cdata(item.slug)}</wp:post_name>`,
      `    <wp:status>${cdata(item.status)}</wp:status>`,
      `    <wp:post_type>${cdata(postType)}</wp:post_type>`
    );

    for (const cSlug of item.categorySlugs ?? []) {
      const cat = bundle.categories.find((c) => c.slug === cSlug);
      lines.push(
        `    <category domain="category" nicename="${escapeXml(cSlug)}">${cdata(cat?.name || cSlug)}</category>`
      );
    }
    for (const tSlug of item.tagSlugs ?? []) {
      const tag = bundle.tags.find((t) => t.slug === tSlug);
      lines.push(
        `    <category domain="post_tag" nicename="${escapeXml(tSlug)}">${cdata(tag?.name || tSlug)}</category>`
      );
    }
    for (const [mKey, mVal] of Object.entries(item.meta || {})) {
      lines.push(
        "    <wp:postmeta>",
        `      <wp:meta_key>${cdata(mKey)}</wp:meta_key>`,
        `      <wp:meta_value>${cdata(mVal)}</wp:meta_value>`,
        "    </wp:postmeta>"
      );
    }
    lines.push("  </item>");
  };

  for (const page of bundle.pages) appendItem(page, "page");
  for (const post of bundle.posts) appendItem(post, "post");

  lines.push("</channel>", "</rss>");
  return lines.join("\n");
}

/**
 * Restaura um WordPressSiteCloneBundle completo em qualquer site WordPress de destino
 * (inclusive em hospedagem compartilhada recém-instalada), preservando plugins, tema,
 * códigos do Google AdSense, ads.txt, SEO (Rank Math / Yoast), páginas, posts e menus.
 */
export async function restoreFullWordPressSiteClone(
  targetSite: WordPressSite,
  bundle: WordPressSiteCloneBundle,
  options: RestoreSiteCloneOptions = {},
  fetchImpl: typeof fetch = fetch
): Promise<RestoreSiteCloneResult> {
  const baseUrl = normalizeSiteUrl(targetSite.baseUrl);
  const warnings: string[] = [];

  const counts = {
    pluginsInstalledOrActivated: 0,
    pluginsSkipped: 0,
    categoriesSynced: 0,
    tagsSynced: 0,
    pagesRestored: 0,
    postsRestored: 0,
    menusRestored: 0,
    themeFilesSaved: 0,
  };

  let adsenseRestored = false;
  let adsTxtRestored = false;
  let seoOptionsRestored = false;
  let themeModsRestored = false;

  // 1. Instalar / Ativar Plugins no site de destino
  if (options.restorePlugins !== false && Array.isArray(bundle.plugins) && bundle.plugins.length > 0) {
    const existingPlugins = await wpJson<WpPlugin[]>(targetSite, "plugins?per_page=100", {}, fetchImpl).catch(
      () => [] as WpPlugin[]
    );
    const existingBySlug = new Map<string, WpPlugin>();
    for (const ep of existingPlugins) {
      const slug = ep.plugin.split("/")[0];
      existingBySlug.set(slug, ep);
      existingBySlug.set(ep.plugin, ep);
    }

    for (const plugin of bundle.plugins) {
      if (plugin.status !== "active") continue;
      const slug = plugin.slug || plugin.plugin.split("/")[0];
      if (!slug || slug === "postmulti-connector.php") continue;

      try {
        const found = existingBySlug.get(plugin.plugin) || existingBySlug.get(slug);
        if (found) {
          if (found.status !== "active") {
            await wpJson(
              targetSite,
              `plugins/${encodeURIComponent(found.plugin)}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: "active" }),
              },
              fetchImpl
            );
          }
          counts.pluginsInstalledOrActivated++;
        } else {
          await wpJson(
            targetSite,
            "plugins",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ slug, status: "active" }),
            },
            fetchImpl
          );
          counts.pluginsInstalledOrActivated++;
        }
      } catch (err) {
        counts.pluginsSkipped++;
        warnings.push(
          `Plugin "${plugin.name || slug}" não pôde ser instalado via wp.org (${err instanceof Error ? err.message : "erro"}).`
        );
      }
    }
  }

  // 2. Restaurar via Conector v1.6.0 (/wp-json/postmulti/v1/site-clone)
  try {
    const connectorPayload: Record<string, unknown> = {
      site_meta: {
        blogname: bundle.sourceSite.blogname,
        blogdescription: bundle.sourceSite.blogdescription,
        timezone_string: bundle.sourceSite.timezoneString,
        permalink_structure: bundle.sourceSite.permalinkStructure,
      },
      restore_theme_files: options.restoreThemeFiles === true,
    };

    if (options.restoreAdsenseAndScripts !== false) {
      connectorPayload.adsense_and_scripts = {
        ads_txt: bundle.adsenseAndScripts.adsTxt,
        head_code: bundle.adsenseAndScripts.headCode,
        footer_code: bundle.adsenseAndScripts.footerCode,
        script_options: bundle.adsenseAndScripts.scriptOptions,
        sidebars_widgets: bundle.adsenseAndScripts.sidebarsWidgets,
        widget_instances: bundle.adsenseAndScripts.widgetInstances,
      };
    }

    if (options.restoreSeoOptions !== false) {
      connectorPayload.seo_options = {
        robots_txt: bundle.seoOptions.robotsTxt,
        llms_txt: bundle.seoOptions.llmsTxt,
        rank_math: bundle.seoOptions.rankMath,
        yoast: bundle.seoOptions.yoast,
      };
    }

    if (options.restoreThemeMods !== false || options.restoreThemeFiles === true) {
      connectorPayload.active_theme = {
        stylesheet: bundle.activeTheme.stylesheet,
        template: bundle.activeTheme.template,
        theme_mods: bundle.activeTheme.themeMods,
        files: options.restoreThemeFiles === true ? bundle.activeTheme.files : {},
      };
    }

    const report = await connectorJson<Record<string, unknown>>(
      targetSite,
      "site-clone",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(connectorPayload),
      },
      fetchImpl
    );

    adsenseRestored = Boolean(report.adsense_restored);
    adsTxtRestored = Boolean(report.adsense_restored && bundle.adsenseAndScripts.adsTxt.trim() !== "");
    seoOptionsRestored = Boolean(report.seo_options_restored);
    themeModsRestored = Boolean(report.theme_mods_restored);
    counts.themeFilesSaved += Number(report.theme_files_saved ?? 0);
    if (Array.isArray(report.theme_files_skipped)) {
      for (const msg of report.theme_files_skipped) warnings.push(String(msg));
    }
  } catch (err) {
    warnings.push(`Conector v1.6.0: ${err instanceof Error ? err.message : "indisponível"}. Usando rotas individuais.`);
    if (options.restoreSeoOptions !== false) {
      if (bundle.seoOptions.robotsTxt) {
        await connectorJson(
          targetSite,
          "robots-txt",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: bundle.seoOptions.robotsTxt }),
          },
          fetchImpl
        ).catch(() => null);
      }
      if (bundle.seoOptions.llmsTxt) {
        await connectorJson(
          targetSite,
          "llms-txt",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: bundle.seoOptions.llmsTxt }),
          },
          fetchImpl
        ).catch(() => null);
      }
      if (bundle.seoOptions.rankMath) {
        await connectorJson(
          targetSite,
          "rank-math-options",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(bundle.seoOptions.rankMath),
          },
          fetchImpl
        ).catch(() => null);
      }
      seoOptionsRestored = true;
    }
    if (options.restoreThemeFiles === true && bundle.activeTheme.files) {
      for (const [relPath, fileContent] of Object.entries(bundle.activeTheme.files)) {
        try {
          await connectorJson(
            targetSite,
            "theme-file",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ path: relPath, content: fileContent }),
            },
            fetchImpl
          );
          counts.themeFilesSaved++;
        } catch (fileErr) {
          warnings.push(`Arquivo do tema ${relPath}: ${fileErr instanceof Error ? fileErr.message : "falhou"}`);
        }
      }
    }
  }

  // 3. Sincronizar Categorias e Tags
  const categorySlugToTargetId = new Map<string, number>();
  const tagSlugToTargetId = new Map<string, number>();

  if (options.restoreCategoriesAndTags !== false) {
    const existingCats = await wpJson<WpCategory[]>(targetSite, "categories?per_page=100", {}, fetchImpl).catch(
      () => [] as WpCategory[]
    );
    for (const c of existingCats) categorySlugToTargetId.set(c.slug, c.id);

    for (const cat of bundle.categories) {
      if (categorySlugToTargetId.has(cat.slug)) {
        counts.categoriesSynced++;
        continue;
      }
      try {
        const created = await wpJson<WpCategory>(
          targetSite,
          "categories",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: cat.name, slug: cat.slug }),
          },
          fetchImpl
        );
        categorySlugToTargetId.set(cat.slug, created.id);
        counts.categoriesSynced++;
      } catch {
        // Ignora falha individual
      }
    }

    const existingTags = await wpJson<WpTag[]>(targetSite, "tags?per_page=100", {}, fetchImpl).catch(() => [] as WpTag[]);
    for (const t of existingTags) tagSlugToTargetId.set(t.slug, t.id);

    for (const tag of bundle.tags) {
      if (tagSlugToTargetId.has(tag.slug)) {
        counts.tagsSynced++;
        continue;
      }
      try {
        const created = await wpJson<WpTag>(
          targetSite,
          "tags",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: tag.name, slug: tag.slug }),
          },
          fetchImpl
        );
        tagSlugToTargetId.set(tag.slug, created.id);
        counts.tagsSynced++;
      } catch {
        // Ignora falha individual
      }
    }
  }

  // 4. Restaurar Páginas
  if (options.restorePages !== false && bundle.pages.length > 0) {
    const existingPagesRaw = await fetchPaginatedWpContent(targetSite, "pages", 20, fetchImpl).catch(() => []);
    const existingPageBySlug = new Map<string, number>();
    for (const ep of existingPagesRaw) {
      if (typeof ep.slug === "string" && typeof ep.id === "number") {
        existingPageBySlug.set(ep.slug, ep.id);
      }
    }

    for (const page of bundle.pages) {
      try {
        const existingId = existingPageBySlug.get(page.slug);
        const body: Record<string, unknown> = {
          title: page.title,
          content: page.content,
          excerpt: page.excerpt,
          slug: page.slug,
          status: page.status === "future" ? "publish" : page.status,
        };
        if (Object.keys(page.meta).length > 0) body.meta = page.meta;

        if (existingId && options.overwriteExistingPostsAndPages !== false) {
          await wpJson(
            targetSite,
            `pages/${existingId}?context=edit`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            },
            fetchImpl
          );
          counts.pagesRestored++;
        } else if (!existingId) {
          await wpJson(
            targetSite,
            "pages?context=edit",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            },
            fetchImpl
          );
          counts.pagesRestored++;
        }
      } catch (err) {
        warnings.push(`Página "${page.title}": ${err instanceof Error ? err.message : "erro"}`);
      }
    }
  }

  // 5. Restaurar Posts (com categorias, tags e metadados de SEO Rank Math / Yoast)
  if (options.restorePosts !== false && bundle.posts.length > 0) {
    const existingPostsRaw = await fetchPaginatedWpContent(targetSite, "posts", 50, fetchImpl).catch(() => []);
    const existingPostBySlug = new Map<string, number>();
    for (const ep of existingPostsRaw) {
      if (typeof ep.slug === "string" && typeof ep.id === "number") {
        existingPostBySlug.set(ep.slug, ep.id);
      }
    }

    for (const post of bundle.posts) {
      const catIds = post.categorySlugs
        .map((slug) => categorySlugToTargetId.get(slug))
        .filter((id): id is number => typeof id === "number");
      const tagIds = post.tagSlugs
        .map((slug) => tagSlugToTargetId.get(slug))
        .filter((id): id is number => typeof id === "number");

      const body: Record<string, unknown> = {
        title: post.title,
        content: post.content,
        excerpt: post.excerpt,
        slug: post.slug,
        status: post.status === "future" ? "publish" : post.status,
      };
      if (catIds.length > 0) body.categories = catIds;
      if (tagIds.length > 0) body.tags = tagIds;
      if (Object.keys(post.meta).length > 0) body.meta = post.meta;

      try {
        const existingId = existingPostBySlug.get(post.slug);
        if (existingId && options.overwriteExistingPostsAndPages !== false) {
          await wpJson(
            targetSite,
            `posts/${existingId}?context=edit`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            },
            fetchImpl
          );
          counts.postsRestored++;
        } else if (!existingId) {
          await wpJson(
            targetSite,
            "posts?context=edit",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            },
            fetchImpl
          );
          counts.postsRestored++;
        }
      } catch (err) {
        warnings.push(`Post "${post.title}": ${err instanceof Error ? err.message : "erro"}`);
      }
    }
  }

  // 6. Restaurar Menus de Navegação
  if (options.restoreMenus !== false && bundle.menus.length > 0) {
    const existingMenus = await wpJson<WpMenu[]>(targetSite, "menus?per_page=100", {}, fetchImpl).catch(
      () => [] as WpMenu[]
    );
    const existingMenuSlugs = new Set(existingMenus.map((m) => m.slug));

    for (const menu of bundle.menus) {
      if (existingMenuSlugs.has(menu.slug)) continue;
      try {
        const createdMenu = await wpJson<WpMenu>(
          targetSite,
          "menus",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: menu.name, slug: menu.slug }),
          },
          fetchImpl
        );
        for (const item of menu.items || []) {
          if (item.url) {
            await wpJson(
              targetSite,
              "menu-items",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  title: item.title,
                  menus: createdMenu.id,
                  url: item.url,
                  type: "custom",
                  status: "publish",
                  menu_order: item.order || 1,
                }),
              },
              fetchImpl
            ).catch(() => null);
          }
        }
        counts.menusRestored++;
      } catch {
        // Ignora se o tema de destino não tiver suporte a menus REST
      }
    }
  }

  return {
    ok: true,
    targetSiteUrl: baseUrl,
    restoredAt: new Date().toISOString(),
    counts,
    adsenseRestored,
    adsTxtRestored,
    seoOptionsRestored,
    themeModsRestored,
    warnings,
  };
}
