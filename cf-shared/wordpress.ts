// Publicação em sites WordPress pela REST API própria do WordPress.
//
// Autenticação por Application Password (nativa desde o WP 5.6): o usuário
// gera uma senha específica para o app no perfil dele e pode revogá-la sem
// mexer na senha real. É o método oficial para integrações de servidor — nada
// de plugin extra, nada de guardar a senha de login.
//
// As duas armadilhas reais desta integração, ambas tratadas aqui porque o erro
// cru do WordPress não ajuda ninguém a resolvê-las:
//
// 1. Muitas hospedagens compartilhadas (Apache/CGI) DESCARTAM o cabeçalho
//    Authorization antes do PHP ver. O WordPress então responde 401 dizendo
//    apenas "credenciais inválidas", e a pessoa fica trocando a senha à toa —
//    quando a correção é liberar o cabeçalho no .htaccess.
// 2. Application Password exige HTTPS. Em http:// o WordPress simplesmente
//    não oferece o recurso, e o erro também sai como credencial inválida.

import { fetchWithTimeout, MEDIA_TIMEOUT_MS } from "./timeout";
import { publicHttpUrl } from "./mediaStore";
export interface WordPressSite {
  id: string;
  label: string;
  /** Endereço do site, ex.: https://meusite.com.br */
  baseUrl: string;
  username: string;
  /** Application Password (com ou sem os espaços que o WP mostra). */
  appPassword: string;
}

export type WpPostStatus = "draft" | "publish" | "future" | "pending" | "private";

export interface WpPostInput {
  title: string;
  /** HTML do corpo. */
  content: string;
  status: WpPostStatus;
  excerpt?: string;
  slug?: string;
  /** ISO. Obrigatório quando status = "future". */
  dateGmt?: string;
  categoryIds?: number[];
  tagIds?: number[];
  featuredMediaId?: number;
  /** Post meta (Rank Math / Yoast). Só grava se o site registrou no REST. */
  meta?: Record<string, string>;
}

export interface WpPostResult {
  id: number;
  link: string;
  status: string;
  /** A meta como o WordPress a devolveu — serve para conferir o que grudou. */
  meta?: Record<string, unknown>;
  /** O conteúdo como ficou salvo, para conferir o que foi removido. */
  contentRaw?: string;
  dateGmt?: string;
}

/**
 * Endereço do site, sempre em HTTPS e validado contra IPs privados/internos (SSRF).
 *
 * Forçar o esquema não é preferência — é o que faz a autenticação funcionar.
 * Quem cadastra "http://meusite.com.br" cai numa armadilha silenciosa: o site
 * redireciona para https, e o cabeçalho Authorization É DESCARTADO na troca de
 * esquema. O WordPress recebe a requisição sem credencial nenhuma e responde
 * `rest_not_logged_in` ("Você não está logado neste momento"), que parece erro
 * de senha e não é. Batendo direto em https, não há redirecionamento e o
 * cabeçalho chega inteiro.
 */
export function normalizeSiteUrl(raw: string): string {
  const value = String(raw || "").trim().replace(/\/+$/, "");
  let candidate: string;
  if (/^https:\/\//i.test(value)) candidate = value;
  else if (/^http:\/\//i.test(value)) candidate = value.replace(/^http:\/\//i, "https://");
  else if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    throw new Error("Apenas endereços HTTP/HTTPS públicos são aceitos para o WordPress.");
  } else {
    candidate = `https://${value}`;
  }
  const safe = publicHttpUrl(candidate);
  if (!safe || safe.protocol !== "https:") {
    throw new Error("Endereço do site WordPress inválido ou aponta para rede privada/interna bloqueada.");
  }
  return candidate;
}

/** Junta o endereço do site com o caminho da REST API, sem barra dobrada. */
export function wpEndpoint(baseUrl: string, path: string): string {
  const clean = path.replace(/^\/+/, "");
  return `${normalizeSiteUrl(baseUrl)}/wp-json/wp/v2/${clean}`;
}

/**
 * Cabeçalho Basic com a Application Password.
 *
 * Os espaços que o WordPress exibe na senha ("abcd EFGH ijkl") são só
 * apresentação — o valor real é sem eles, e colar como aparece na tela é o
 * caminho normal de quem está configurando.
 */
export function basicAuthHeader(username: string, appPassword: string): string {
  const raw = `${username.trim()}:${appPassword.replace(/\s+/g, "")}`;
  // btoa existe no Worker e no navegador; a entrada é ASCII (usuário + senha
  // gerada pelo WP), então não precisa da dança de UTF-8.
  return `Basic ${btoa(raw)}`;
}

/** Traduz a resposta do WordPress para uma mensagem com conserto conhecido. */
export function describeWpError(status: number, body: string, baseUrl: string, path = ""): string {
  const isHtml = /^\s*<(!doctype|html)/i.test(body);
  const parsed = (() => {
    try {
      return JSON.parse(body) as { message?: string; code?: string };
    } catch {
      return null;
    }
  })();
  const detail = parsed?.message ? parsed.message.replace(/<[^>]+>/g, "") : "";

  if (status === 401) {
    // Os dois 401 do WordPress querem consertos OPOSTOS, e a mensagem dele não
    // distingue: `rest_not_logged_in` significa que NENHUMA credencial chegou
    // ao PHP (quase sempre o servidor descartando o cabeçalho Authorization),
    // enquanto senha errada devolve incorrect_password/invalid_username.
    // Mandar quem tem o cabeçalho bloqueado gerar senha nova é a receita para
    // a pessoa tentar cinco vezes e desistir.
    if (parsed?.code === "rest_not_logged_in" || /não está logado|not logged in/i.test(detail)) {
      return [
        "O servidor do site recebeu a requisição SEM as credenciais — não é senha errada.",
        "Isso quase sempre é a hospedagem descartando o cabeçalho Authorization. Adicione ao .htaccess, no topo:",
        'SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1',
        "Se o site usa Nginx, peça ao suporte para repassar o cabeçalho Authorization ao PHP.",
      ].join(" ");
    }
    return [
      "O WordPress recusou o usuário ou a senha.",
      "Use o nome de usuário do WordPress (não o e-mail) e gere uma Application Password nova em Usuários → seu perfil → Senhas de aplicativo.",
      detail,
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (status === 403) {
    if (/^plugins/.test(path)) {
      return [
        "O WordPress recusou instalar/ativar/desativar este plugin, mesmo com uma conta Administrador — isso não é falta de papel de usuário.",
        "As causas mais comuns: a constante DISALLOW_FILE_MODS está definida em wp-config.php (hospedagens gerenciadas costumam usar isso pra travar mudança de plugin fora do painel delas); o site é uma instalação multisite, onde só o Super Admin da rede pode gerenciar plugins por padrão; ou algum outro plugin/mu-plugin no site está restringindo a capacidade activate_plugins/install_plugins dessa conta.",
        "Teste ativar o mesmo plugin direto pelo wp-admin (painel visual) — se funcionar por lá mas não pela API, confirma que é uma dessas causas, não a conta em si.",
        detail,
      ]
        .filter(Boolean)
        .join(" ");
    }
    return `Este usuário não tem permissão para publicar. Use uma conta com papel de Autor, Editor ou Administrador. ${detail}`.trim();
  }
  if (status === 404 || isHtml) {
    return `Não encontrei a REST API em ${baseUrl}. Confirme o endereço e que a REST API não está desativada por plugin de segurança. ${detail}`.trim();
  }
  return detail || `O WordPress respondeu ${status}.`;
}

async function wpRequest<T>(site: WordPressSite, path: string, init: RequestInit = {}): Promise<T> {
  const url = wpEndpoint(site.baseUrl, path);
  let res: Response;
  try {
    res = await fetchWithTimeout(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: basicAuthHeader(site.username, site.appPassword),
      },
    });
  } catch (e) {
    throw new Error(`Não consegui falar com ${site.baseUrl}: ${e instanceof Error ? e.message : "erro de rede"}`);
  }
  const text = await res.text();
  if (!res.ok) throw new Error(describeWpError(res.status, text, site.baseUrl, path));
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Resposta inesperada de ${site.baseUrl} — não veio JSON da REST API.`);
  }
}

/** Confere as credenciais e devolve quem é o usuário conectado. */
export async function testConnection(site: WordPressSite): Promise<{ name: string; id: number }> {
  const me = await wpRequest<{ id: number; name: string }>(site, "users/me?context=edit");
  return { id: me.id, name: me.name };
}

/**
 * Converte nomes de categoria/tag em ids, criando o que não existe.
 *
 * O WordPress só aceita ids nos campos `categories` e `tags`, mas quem escreve
 * pensa em nomes ("Fones", "Review"). Sem isto, cada publicação exigiria abrir
 * o painel do site para descobrir números.
 */
export async function resolveTermIds(
  site: WordPressSite,
  taxonomy: "categories" | "tags",
  names: string[],
): Promise<number[]> {
  const ids: number[] = [];
  for (const raw of names.map((n) => n.trim()).filter(Boolean)) {
    const found = await wpRequest<{ id: number; name: string }[]>(
      site,
      `${taxonomy}?search=${encodeURIComponent(raw)}&per_page=20`,
    );
    const exact = found.find((t) => t.name.toLowerCase() === raw.toLowerCase());
    if (exact) {
      ids.push(exact.id);
      continue;
    }
    const created = await wpRequest<{ id: number }>(site, taxonomy, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: raw }),
    });
    ids.push(created.id);
  }
  return ids;
}

const MEDIA_MAX_BYTES = 25 * 1024 * 1024;

/** Sobe uma imagem para a biblioteca do site e devolve o id, para virar destacada. */
export async function uploadFeaturedImage(site: WordPressSite, imageUrl: string, filename: string): Promise<number> {
  const safeImageUrl = publicHttpUrl(imageUrl);
  if (!safeImageUrl) {
    throw new Error("URL da imagem de capa inválida ou bloqueada por apontar para rede interna.");
  }
  let imgRes: Response;
  try {
    imgRes = await fetchWithTimeout(safeImageUrl.toString(), { redirect: "manual" }, MEDIA_TIMEOUT_MS);
  } catch (e) {
    throw new Error(`Não consegui baixar a imagem de capa: ${e instanceof Error ? e.message : "erro"}`);
  }
  if (imgRes.status >= 300 && imgRes.status < 400) {
    throw new Error("Redirecionamento não permitido ao baixar a imagem de capa.");
  }
  if (!imgRes.ok) throw new Error(`Não consegui baixar a imagem de capa: ${imgRes.status}`);

  const contentType = (imgRes.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
  const bytes = await imgRes.arrayBuffer();
  if (bytes.byteLength > MEDIA_MAX_BYTES) {
    throw new Error(`A imagem de capa tem ${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB — acima do limite de 25 MB.`);
  }

  const created = await wpRequest<{ id: number }>(site, "media", {
    method: "POST",
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename.replace(/["\\]/g, "")}"`,
    },
    body: bytes,
  });
  return created.id;
}

/** Devolve a URL local de um attachment já hospedado na Biblioteca do WordPress. */
export async function getMediaSourceUrl(site: WordPressSite, mediaId: number): Promise<string> {
  const media = await wpRequest<{ source_url?: string }>(site, `media/${mediaId}?context=edit`);
  if (!media.source_url) throw new Error("O WordPress recebeu a imagem, mas não devolveu a URL local do attachment.");
  return media.source_url;
}

export async function createPost(site: WordPressSite, input: WpPostInput): Promise<WpPostResult> {
  if (!input.title.trim()) throw new Error("O artigo precisa de um título.");
  if (input.status === "future" && !input.dateGmt) {
    throw new Error("Para agendar, informe a data de publicação.");
  }

  const body: Record<string, unknown> = {
    title: input.title,
    content: input.content,
    status: input.status,
  };
  if (input.excerpt) body.excerpt = input.excerpt;
  if (input.slug) body.slug = input.slug;
  if (input.dateGmt) body.date_gmt = input.dateGmt;
  if (input.categoryIds?.length) body.categories = input.categoryIds;
  if (input.tagIds?.length) body.tags = input.tagIds;
  if (input.featuredMediaId) body.featured_media = input.featuredMediaId;
  if (input.meta && Object.keys(input.meta).length > 0) body.meta = input.meta;

  // context=edit para o WordPress devolver `content.raw` e `meta`: sem isso não
  // há como saber se o <script> de dados estruturados sobreviveu ao kses nem se
  // a meta de SEO foi aceita — as duas coisas somem em silêncio.
  const post = await wpRequest<{
    id: number;
    link: string;
    status: string;
    date_gmt?: string;
    meta?: Record<string, unknown>;
    content?: { raw?: string; rendered?: string };
  }>(site, "posts?context=edit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  return {
    id: post.id,
    link: post.link,
    status: post.status,
    meta: post.meta,
    contentRaw: post.content?.raw ?? post.content?.rendered,
    dateGmt: post.date_gmt,
  };
}

export interface SitePost {
  id: number;
  title: string;
  url: string;
  terms?: string[];
}

/**
 * Posts já publicados no site, para virarem links internos.
 *
 * `search` vazio devolve os mais recentes — que é o comportamento certo quando
 * o assunto é novo no site e nada casa por palavra.
 */
export async function searchPosts(site: WordPressSite, search: string, perPage = 20): Promise<SitePost[]> {
  const q = search.trim() ? `&search=${encodeURIComponent(search.trim())}` : "";
  const posts = await wpRequest<
    { id: number; link: string; title?: { rendered?: string } }[]
  >(site, `posts?status=publish&per_page=${Math.min(perPage, 50)}&orderby=date&order=desc${q}`);

  return posts.map((p) => ({
    id: p.id,
    // O WordPress devolve o título com entidades HTML ("&#8211;"): deixá-las
    // cruas faria o link interno sair com lixo no texto.
    title: decodeEntities(p.title?.rendered || "").trim(),
    url: p.link,
  }));
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

// ---- Gestão de site já publicado — editar/listar/apagar post, plugins e robots.txt ----
//
// createPost acima cobre só a criação (rascunho por padrão, §13). O que falta
// para "acesso total" é mexer no que já está no ar: editar um post publicado,
// gerenciar plugin e configurar robots.txt. Ficam neste mesmo arquivo porque
// usam a mesma autenticação e o mesmo wpRequest — não há motivo para um
// segundo cliente HTTP.

export interface WpPostSummary {
  id: number;
  title: string;
  status: string;
  slug: string;
  url: string;
  date: string;
}

export async function listPosts(
  site: WordPressSite,
  opts: { search?: string; status?: string; perPage?: number; page?: number } = {},
): Promise<WpPostSummary[]> {
  const params = new URLSearchParams({
    context: "edit", // para enxergar rascunhos, não só publicados
    per_page: String(Math.min(opts.perPage || 20, 100)),
    page: String(opts.page || 1),
  });
  if (opts.search?.trim()) params.set("search", opts.search.trim());
  if (opts.status && opts.status !== "any") params.set("status", opts.status);

  const posts = await wpRequest<
    { id: number; slug: string; link: string; status: string; date: string; title?: { raw?: string; rendered?: string } }[]
  >(site, `posts?${params.toString()}`);

  return posts.map((p) => ({
    id: p.id,
    title: decodeEntities(p.title?.raw ?? p.title?.rendered ?? "").trim(),
    status: p.status,
    slug: p.slug,
    url: p.link,
    date: p.date,
  }));
}

export interface WpPostDetail extends WpPostSummary {
  contentRaw: string;
  excerptRaw: string;
  categories: number[];
  tags: number[];
  featuredMediaId?: number;
  /** Meta registrada no REST (Rank Math/Yoast e integrações compatíveis). */
  meta?: Record<string, unknown>;
}

export async function getPost(site: WordPressSite, id: number): Promise<WpPostDetail> {
  const p = await wpRequest<{
    id: number;
    slug: string;
    link: string;
    status: string;
    date: string;
    title?: { raw?: string; rendered?: string };
    content?: { raw?: string; rendered?: string };
    excerpt?: { raw?: string; rendered?: string };
    categories?: number[];
    tags?: number[];
    featured_media?: number;
    meta?: Record<string, unknown>;
  }>(site, `posts/${id}?context=edit`);

  return {
    id: p.id,
    title: decodeEntities(p.title?.raw ?? p.title?.rendered ?? "").trim(),
    status: p.status,
    slug: p.slug,
    url: p.link,
    date: p.date,
    contentRaw: p.content?.raw ?? p.content?.rendered ?? "",
    excerptRaw: p.excerpt?.raw ?? p.excerpt?.rendered ?? "",
    categories: p.categories ?? [],
    tags: p.tags ?? [],
    featuredMediaId: p.featured_media || undefined,
    meta: p.meta,
  };
}

export interface UpdatePostInput {
  title?: string;
  content?: string;
  excerpt?: string;
  slug?: string;
  status?: WpPostStatus;
  dateGmt?: string;
  categoryIds?: number[];
  tagIds?: number[];
  /** Attachment da biblioteca do WordPress usado como imagem destacada. */
  featuredMediaId?: number;
  /** Post meta (Rank Math / Yoast). Só grava se o site registrou no REST — ver seoMeta.ts. */
  meta?: Record<string, string>;
}

/** Edita um post JÁ EXISTENTE. Só os campos informados mudam — o resto do post fica como está. */
export async function updatePost(site: WordPressSite, id: number, input: UpdatePostInput): Promise<WpPostResult> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = input.title;
  if (input.content !== undefined) body.content = input.content;
  if (input.excerpt !== undefined) body.excerpt = input.excerpt;
  if (input.slug !== undefined) body.slug = input.slug;
  if (input.status !== undefined) body.status = input.status;
  if (input.dateGmt !== undefined) body.date_gmt = input.dateGmt;
  if (input.categoryIds !== undefined) body.categories = input.categoryIds;
  if (input.tagIds !== undefined) body.tags = input.tagIds;
  if (input.featuredMediaId !== undefined) body.featured_media = input.featuredMediaId;
  if (input.meta && Object.keys(input.meta).length > 0) body.meta = input.meta;
  if (Object.keys(body).length === 0) throw new Error("Nada para atualizar — informe ao menos um campo.");

  const post = await wpRequest<{
    id: number;
    link: string;
    status: string;
    meta?: Record<string, unknown>;
    content?: { raw?: string; rendered?: string };
  }>(site, `posts/${id}?context=edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  return {
    id: post.id,
    link: post.link,
    status: post.status,
    meta: post.meta,
    contentRaw: post.content?.raw ?? post.content?.rendered,
  };
}

export async function deletePost(site: WordPressSite, id: number, force = false): Promise<{ deleted: boolean }> {
  const result = await wpRequest<{ deleted?: boolean }>(site, `posts/${id}?force=${force ? "true" : "false"}`, {
    method: "DELETE",
  });
  return { deleted: result.deleted !== false };
}

// ---- Plugins (WP core REST API desde a 5.5 — exige install_plugins/activate_plugins) ----

export interface WpPlugin {
  plugin: string; // ex.: "akismet/akismet"
  status: "active" | "inactive";
  name: string;
}

/** Plugins que um agente de IA pode instalar sozinho — conhecidos, populares e de baixo risco. Qualquer outro é recusado. */
export const VETTED_PLUGINS: Record<string, string> = {
  "seo-by-rank-math": "Rank Math SEO",
  "wordpress-seo": "Yoast SEO",
  "classic-editor": "Classic Editor",
  wordfence: "Wordfence Security",
  akismet: "Akismet Anti-Spam",
  "wp-super-cache": "WP Super Cache",
  redirection: "Redirection",
  "contact-form-7": "Contact Form 7",
  updraftplus: "UpdraftPlus (backup)",
  "wp-optimize": "WP-Optimize",
};

export async function listPlugins(site: WordPressSite): Promise<WpPlugin[]> {
  return wpRequest<WpPlugin[]>(site, "plugins?per_page=100");
}

export async function installPlugin(site: WordPressSite, slug: string): Promise<WpPlugin> {
  if (!VETTED_PLUGINS[slug]) {
    throw new Error(
      `Plugin "${slug}" não está na lista de plugins aprovados para instalação automática. Liberados: ${Object.keys(VETTED_PLUGINS).join(", ")}.`,
    );
  }
  return wpRequest<WpPlugin>(site, "plugins", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slug, status: "active" }),
  });
}

export async function setPluginStatus(site: WordPressSite, pluginFile: string, status: "active" | "inactive"): Promise<WpPlugin> {
  return wpRequest<WpPlugin>(site, `plugins/${encodeURIComponent(pluginFile)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
}

// ---- robots.txt — não existe endpoint REST nativo do WordPress para isto.
// Passa pelo conector próprio (wordpress-connector/postmulti-connector.php),
// que expõe /wp-json/postmulti/v1/robots-txt usando só o filtro nativo
// `robots_txt` do core — funciona com ou sem plugin de SEO instalado.

async function connectorRequest<T>(site: WordPressSite, path: string, init: RequestInit = {}): Promise<T> {
  const url = `${normalizeSiteUrl(site.baseUrl)}/wp-json/postmulti/v1/${path.replace(/^\/+/, "")}`;
  let res: Response;
  try {
    res = await fetchWithTimeout(url, {
      ...init,
      headers: { ...(init.headers || {}), Authorization: basicAuthHeader(site.username, site.appPassword) },
    });
  } catch (e) {
    throw new Error(`Não consegui falar com ${site.baseUrl}: ${e instanceof Error ? e.message : "erro de rede"}`);
  }
  if (res.status === 404) {
    throw new Error(
      "Esse site ainda não tem o conector do PostMulti IA instalado (wordpress-connector/postmulti-connector.php em wp-content/mu-plugins/) — sem ele, robots.txt não pode ser lido/gravado pela API.",
    );
  }
  const text = await res.text();
  if (!res.ok) throw new Error(describeWpError(res.status, text, site.baseUrl));
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Resposta inesperada de ${site.baseUrl}.`);
  }
}

export async function getRobotsTxt(site: WordPressSite): Promise<{ content: string; is_custom: boolean }> {
  return connectorRequest(site, "robots-txt");
}

export async function updateRobotsTxt(site: WordPressSite, content: string): Promise<{ content: string }> {
  return connectorRequest(site, "robots-txt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
}

export async function getLlmsTxt(site: WordPressSite): Promise<{ content: string }> {
  return connectorRequest(site, "llms-txt");
}

export async function updateLlmsTxt(site: WordPressSite, content: string): Promise<{ content: string; url: string }> {
  return connectorRequest(site, "llms-txt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
}

// ---- Opções gerais do Rank Math (organização/pessoa, logo, perfis sociais
// sameAs) — schema de identidade (Knowledge Graph) do site inteiro, diferente
// da meta por post que seoMeta.ts já cobre. Também passa pelo conector: são
// duas option names internas do Rank Math sem endpoint REST nativo.

export interface RankMathOptions {
  titles: Record<string, unknown>;
  general: Record<string, unknown>;
  sitemap: Record<string, unknown>;
}

/** Lê as opções cruas do Rank Math como estão salvas no site — base para descobrir os nomes de campo reais antes de gravar. */
export async function getRankMathOptions(site: WordPressSite): Promise<RankMathOptions> {
  return connectorRequest(site, "rank-math-options");
}

/**
 * Grava só os campos informados dentro de `titles`/`general`/`sitemap` — faz
 * merge com o que já existe no site, nunca apaga configuração que a pessoa já
 * tinha feito manualmente no painel.
 */
export async function updateRankMathOptions(
  site: WordPressSite,
  patch: { titles?: Record<string, unknown>; general?: Record<string, unknown>; sitemap?: Record<string, unknown> },
): Promise<RankMathOptions> {
  return connectorRequest(site, "rank-math-options", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

// ---- Opções genéricas de plugin (wp_options) — configura qualquer plugin
// que guarde as próprias configurações como uma option do WordPress (é o
// caso da maioria: WP-Optimize, Akismet, WP Super Cache etc.), sem precisar
// de uma rota nova por plugin como foi feito pro Rank Math acima. O conector
// bloqueia um conjunto fixo de options do núcleo do WordPress (endereço do
// site, tema, plugins ativos, permalinks) — essas nunca são lidas/gravadas
// por aqui, mesmo que pedidas.

export interface PluginOptionRead {
  exists: boolean;
  value: unknown;
  blocked?: boolean;
}

export interface PluginOptionWriteResult {
  saved: boolean;
  value?: unknown;
  blocked?: boolean;
}

/** Lê uma ou mais options de plugin pelo nome exato — use antes de gravar, pra ver o formato já salvo no site. */
export async function getPluginOptions(site: WordPressSite, names: string[]): Promise<Record<string, PluginOptionRead>> {
  const query = encodeURIComponent(names.join(","));
  return connectorRequest(site, `plugin-options?names=${query}`);
}

/**
 * Grava options de plugin pelo nome. Por padrão faz merge raso quando o
 * valor novo e o já salvo são objetos/arrays (nunca apaga o resto da
 * configuração existente); passe merge=false para substituir o valor
 * inteiro.
 */
export async function updatePluginOptions(
  site: WordPressSite,
  options: Record<string, unknown>,
  merge = true,
): Promise<Record<string, PluginOptionWriteResult>> {
  return connectorRequest(site, "plugin-options", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ options, merge }),
  });
}

// ---- IndexNow — avisa o motor de busca (Bing, Yandex, Seznam, Naver) no
// instante da publicação em vez de esperar o rastreador passar sozinho. O
// Google não participa do protocolo; para o Google, o sitemap atualizado e o
// Search Console (via Site Kit) continuam sendo o caminho.
//
// A chave de verificação é gerada e guardada pelo conector, que também serve
// o arquivo <chave>.txt exigido pelo protocolo — aqui só lemos a chave e
// batemos direto na API pública do IndexNow com a lista de URLs.

export interface IndexNowKeyInfo {
  key: string;
  key_location: string;
  host: string;
}

export async function getIndexNowKey(site: WordPressSite): Promise<IndexNowKeyInfo> {
  return connectorRequest(site, "indexnow-key");
}

/** Avisa o IndexNow que as URLs mudaram. Falha aqui nunca deve travar uma publicação — é um extra, não um requisito. */
export async function pingIndexNow(site: WordPressSite, urls: string[]): Promise<{ submitted: boolean; status?: number }> {
  if (urls.length === 0) return { submitted: false };
  const { key, key_location, host } = await getIndexNowKey(site);
  const res = await fetchWithTimeout("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host, key, keyLocation: key_location, urlList: urls }),
  });
  return { submitted: res.ok, status: res.status };
}

// ---- Páginas (wp/v2/pages) — diferente de posts: sem data de publicação em
// destaque, sem categoria/tag, não entram no sitemap de notícias. É o tipo
// certo para "Sobre" e "Política Editorial", páginas institucionais que o
// Google News exige para aceitar um site como publicação.

export interface WpPageInput {
  title: string;
  content: string;
  status: WpPostStatus;
  slug?: string;
}

/** Páginas já existentes, para não duplicar "Sobre"/"Política Editorial" ao publicar de novo. */
export async function listPages(site: WordPressSite, search = "", perPage = 20): Promise<SitePost[]> {
  const q = search.trim() ? `&search=${encodeURIComponent(search.trim())}` : "";
  const pages = await wpRequest<{ id: number; link: string; title?: { rendered?: string } }[]>(
    site,
    `pages?status=publish,draft&per_page=${Math.min(perPage, 50)}${q}`,
  );
  return pages.map((p) => ({
    id: p.id,
    title: decodeEntities(p.title?.rendered || "").trim(),
    url: p.link,
  }));
}

export async function createPage(site: WordPressSite, input: WpPageInput): Promise<WpPostResult> {
  if (!input.title.trim()) throw new Error("A página precisa de um título.");
  const body: Record<string, unknown> = {
    title: input.title,
    content: input.content,
    status: input.status,
  };
  if (input.slug) body.slug = input.slug;

  const page = await wpRequest<{ id: number; link: string; status: string }>(site, "pages?context=edit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { id: page.id, link: page.link, status: page.status };
}

export async function getPage(site: WordPressSite, id: number): Promise<WpPostDetail> {
  const p = await wpRequest<{
    id: number;
    slug: string;
    link: string;
    status: string;
    date: string;
    title?: { raw?: string; rendered?: string };
    content?: { raw?: string; rendered?: string };
    excerpt?: { raw?: string; rendered?: string };
  }>(site, `pages/${id}?context=edit`);

  return {
    id: p.id,
    title: decodeEntities(p.title?.raw ?? p.title?.rendered ?? "").trim(),
    status: p.status,
    slug: p.slug,
    url: p.link,
    date: p.date,
    contentRaw: p.content?.raw ?? p.content?.rendered ?? "",
    excerptRaw: p.excerpt?.raw ?? p.excerpt?.rendered ?? "",
    categories: [],
    tags: [],
  };
}

export interface UpdatePageInput {
  title?: string;
  content?: string;
  slug?: string;
  status?: WpPostStatus;
}

/** Edita uma Página já existente. Só os campos informados mudam. */
export async function updatePage(site: WordPressSite, id: number, input: UpdatePageInput): Promise<WpPostResult> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = input.title;
  if (input.content !== undefined) body.content = input.content;
  if (input.slug !== undefined) body.slug = input.slug;
  if (input.status !== undefined) body.status = input.status;
  if (Object.keys(body).length === 0) throw new Error("Nada para atualizar — informe ao menos um campo.");

  const page = await wpRequest<{ id: number; link: string; status: string }>(site, `pages/${id}?context=edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { id: page.id, link: page.link, status: page.status };
}

export async function deletePage(site: WordPressSite, id: number, force = false): Promise<{ deleted: boolean }> {
  const result = await wpRequest<{ deleted?: boolean }>(site, `pages/${id}?force=${force ? "true" : "false"}`, {
    method: "DELETE",
  });
  return { deleted: result.deleted !== false };
}

// ---- Tema ativo — usado para achar a option theme_mods_{stylesheet}
// (localização de menu) e para restringir leitura/gravação de arquivo ao
// diretório do tema certo.

export interface WpActiveTheme {
  stylesheet: string;
  name: string;
  version?: string;
}

export async function getActiveTheme(site: WordPressSite): Promise<WpActiveTheme> {
  const themes = await wpRequest<{ stylesheet: string; name?: { rendered?: string } | string; version?: string }[]>(
    site,
    "themes?status=active",
  );
  const active = themes[0];
  if (!active) throw new Error("Não encontrei o tema ativo do site.");
  const name = typeof active.name === "string" ? active.name : active.name?.rendered ?? active.stylesheet;
  return { stylesheet: active.stylesheet, name, version: active.version };
}

// ---- Favicon (site_icon) — campo nativo do core (wp/v2/settings) desde o
// WP 5.9, sem precisar do conector. A imagem precisa virar mídia primeiro;
// uploadFeaturedImage já faz exatamente esse passo para a imagem de capa
// dos artigos, então é reaproveitada aqui também.

export async function setSiteIcon(site: WordPressSite, mediaId: number): Promise<{ siteIcon: number }> {
  const result = await wpRequest<{ site_icon: number }>(site, "settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ site_icon: mediaId }),
  });
  return { siteIcon: result.site_icon };
}

// ---- Categorias (wp/v2/categories) — resolveTermIds já cria por trás das
// publicações; isto expõe listar/criar direto, para montar o Menu principal
// e o rodapé com as categorias do site.

export interface WpCategory {
  id: number;
  name: string;
  slug: string;
  count: number;
  parent: number;
}

export async function listCategories(site: WordPressSite, search = ""): Promise<WpCategory[]> {
  const q = search.trim() ? `&search=${encodeURIComponent(search.trim())}` : "";
  return wpRequest<WpCategory[]>(site, `categories?per_page=100&orderby=count&order=desc${q}`);
}

export interface CreateCategoryInput {
  name: string;
  slug?: string;
  parentId?: number;
  description?: string;
}

export async function createCategory(site: WordPressSite, input: CreateCategoryInput): Promise<WpCategory> {
  if (!input.name.trim()) throw new Error("O nome da categoria é obrigatório.");
  const body: Record<string, unknown> = { name: input.name.trim() };
  if (input.slug) body.slug = input.slug;
  if (input.parentId) body.parent = input.parentId;
  if (input.description) body.description = input.description;
  return wpRequest<WpCategory>(site, "categories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// ---- Menus (wp/v2/menus e wp/v2/menu-items) — REST nativo desde o WP 5.9,
// desde que o tema registre nav menus (praticamente todo tema registra).

export interface WpMenu {
  id: number;
  name: string;
  slug: string;
}

export async function listMenus(site: WordPressSite): Promise<WpMenu[]> {
  return wpRequest<WpMenu[]>(site, "menus?per_page=100");
}

export async function createMenu(site: WordPressSite, name: string): Promise<WpMenu> {
  if (!name.trim()) throw new Error("O nome do menu é obrigatório.");
  return wpRequest<WpMenu>(site, "menus", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: name.trim() }),
  });
}

export interface WpMenuItem {
  id: number;
  title: string;
  url: string;
  type: string;
  object: string;
  objectId: number;
  parent: number;
  order: number;
}

export async function listMenuItems(site: WordPressSite, menuId: number): Promise<WpMenuItem[]> {
  const items = await wpRequest<
    { id: number; title?: { rendered?: string }; url: string; type: string; object: string; object_id: number; parent: number; menu_order: number }[]
  >(site, `menu-items?menus=${menuId}&per_page=100`);
  return items.map((i) => ({
    id: i.id,
    title: decodeEntities(i.title?.rendered || "").trim(),
    url: i.url,
    type: i.type,
    object: i.object,
    objectId: i.object_id,
    parent: i.parent,
    order: i.menu_order,
  }));
}

export interface MenuItemInput {
  menuId: number;
  title: string;
  /** "custom" para um link qualquer; "post_type" para página/post; "taxonomy" para categoria/tag. Padrão: "custom". */
  type?: "custom" | "post_type" | "taxonomy";
  /** Obrigatório quando type="custom" — ignorado nos outros tipos (o WordPress monta o link a partir de objectId). */
  url?: string;
  /** "page"/"post" (type=post_type) ou "category"/"post_tag" (type=taxonomy). */
  object?: string;
  objectId?: number;
  parentId?: number;
  order?: number;
}

export async function createMenuItem(site: WordPressSite, input: MenuItemInput): Promise<WpMenuItem> {
  if (!input.title.trim()) throw new Error("O título do item de menu é obrigatório.");
  const type = input.type || "custom";
  if (type === "custom" && !input.url?.trim()) throw new Error("Item do tipo 'custom' precisa de 'url'.");
  if (type !== "custom" && !input.objectId) throw new Error("Informe 'object_id' (id da página/post/categoria) para este tipo de item.");

  const body: Record<string, unknown> = {
    title: input.title.trim(),
    type,
    status: "publish",
    menus: input.menuId,
  };
  if (input.url) body.url = input.url;
  if (input.object) body.object = input.object;
  if (input.objectId) body.object_id = input.objectId;
  if (input.parentId) body.parent = input.parentId;
  if (input.order !== undefined) body.menu_order = input.order;

  const item = await wpRequest<{
    id: number;
    title?: { rendered?: string };
    url: string;
    type: string;
    object: string;
    object_id: number;
    parent: number;
    menu_order: number;
  }>(site, "menu-items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  return {
    id: item.id,
    title: decodeEntities(item.title?.rendered || input.title).trim(),
    url: item.url,
    type: item.type,
    object: item.object,
    objectId: item.object_id,
    parent: item.parent,
    order: item.menu_order,
  };
}

// ---- Localização do menu (cabeçalho "primary", rodapé "footer" etc.) — o
// core só LÊ localizações pela REST (wp/v2/menu-locations); atribuir um
// menu a uma localização é um theme_mod, sem endpoint de escrita nativo.
// Passa pelo endpoint genérico de opções do conector (plugin-options),
// fazendo merge só da chave nav_menu_locations — as outras configurações do
// tema já salvas em theme_mods_{tema} (cores, imagem de cabeçalho etc.) não
// são tocadas.

export interface WpMenuLocation {
  location: string;
  name: string;
  description: string;
  menuId: number;
}

export async function listMenuLocations(site: WordPressSite): Promise<WpMenuLocation[]> {
  const raw = await wpRequest<Record<string, { name: string; description: string; menu: number }>>(site, "menu-locations");
  return Object.entries(raw).map(([location, v]) => ({ location, name: v.name, description: v.description, menuId: v.menu }));
}

export async function setMenuLocation(site: WordPressSite, location: string, menuId: number): Promise<{ location: string; menuId: number }> {
  const theme = await getActiveTheme(site);
  const optionName = `theme_mods_${theme.stylesheet}`;
  const current = await getPluginOptions(site, [optionName]);
  const entry = current[optionName];
  if (entry?.blocked) {
    throw new Error(`A option "${optionName}" está bloqueada pelo conector — não é possível atribuir o menu por aqui.`);
  }
  const currentMods = entry?.exists && entry.value && typeof entry.value === "object" ? (entry.value as Record<string, unknown>) : {};
  const currentLocations =
    currentMods.nav_menu_locations && typeof currentMods.nav_menu_locations === "object"
      ? (currentMods.nav_menu_locations as Record<string, number>)
      : {};
  const newLocations = { ...currentLocations, [location]: menuId };

  await updatePluginOptions(site, { [optionName]: { nav_menu_locations: newLocations } }, true);
  return { location, menuId };
}

// ---- Sidebars/widgets (wp/v2/sidebars, wp/v2/widgets) — REST nativo desde
// o WP 5.8. Cobre temas clássicos com área de rodapé registrada; um tema de
// bloco (FSE) sem sidebar clássica não aparece em listSidebars — nesse caso
// o rodapé mora num template part, fora do que isto cobre.

export interface WpSidebar {
  id: string;
  name: string;
  description: string;
}

export async function listSidebars(site: WordPressSite): Promise<WpSidebar[]> {
  return wpRequest<WpSidebar[]>(site, "sidebars");
}

/** Adiciona um bloco de HTML (widget de bloco nativo do core) numa sidebar — tipicamente a de rodapé. */
export async function addBlockWidget(site: WordPressSite, sidebarId: string, html: string): Promise<{ id: string; sidebar: string }> {
  if (!html.trim()) throw new Error("O conteúdo do widget é obrigatório.");
  const created = await wpRequest<{ id: string; sidebar: string }>(site, "widgets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id_base: "block",
      sidebar: sidebarId,
      instance: { raw: { content: html } },
    }),
  });
  return { id: created.id, sidebar: created.sidebar };
}

// ---- Arquivos do tema (functions.php, style.css, footer.php etc.) — o core
// REST não expõe leitura/gravação de arquivo nenhuma; passa pelo conector.
// Um erro de sintaxe em functions.php derruba o site inteiro (tela branca),
// então o conector roda "php -l" antes de gravar e recusa quando não
// compila — a mesma cautela do Editor de Arquivos de Tema nativo do
// wp-admin, só que pela API.

export interface WpThemeFile {
  path: string;
  bytes: number;
  modified?: string | null;
}

export async function listThemeFiles(site: WordPressSite, types?: string[]): Promise<WpThemeFile[]> {
  const q = types?.length ? `?types=${encodeURIComponent(types.join(","))}` : "";
  return connectorRequest<WpThemeFile[]>(site, `theme-files${q}`);
}

export async function getThemeFile(site: WordPressSite, path: string): Promise<{ path: string; content: string }> {
  return connectorRequest(site, `theme-file?path=${encodeURIComponent(path)}`);
}

export interface UpdateThemeFileResult {
  path: string;
  saved: boolean;
  previousContent: string;
  syntaxChecked: boolean;
}

export async function updateThemeFile(site: WordPressSite, path: string, content: string): Promise<UpdateThemeFileResult> {
  const result = await connectorRequest<{ path: string; saved: boolean; previous_content: string; syntax_checked: boolean }>(
    site,
    "theme-file",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, content }),
    },
  );
  return { path: result.path, saved: result.saved, previousContent: result.previous_content, syntaxChecked: result.syntax_checked };
}
