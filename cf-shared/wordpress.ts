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
 * Endereço do site, sempre em HTTPS.
 *
 * Forçar o esquema não é preferência — é o que faz a autenticação funcionar.
 * Quem cadastra "http://meusite.com.br" cai numa armadilha silenciosa: o site
 * redireciona para https, e o cabeçalho Authorization É DESCARTADO na troca de
 * esquema. O WordPress recebe a requisição sem credencial nenhuma e responde
 * `rest_not_logged_in` ("Você não está logado neste momento"), que parece erro
 * de senha e não é. Batendo direto em https, não há redirecionamento e o
 * cabeçalho chega inteiro.
 *
 * Não há caso legítimo de http aqui: o WordPress desativa Application Password
 * fora de HTTPS, então um site que só atende http não funcionaria de qualquer
 * forma — e aí o erro que aparece é o de verdade, não este disfarçado.
 */
export function normalizeSiteUrl(raw: string): string {
  const value = raw.trim().replace(/\/+$/, "");
  if (/^https:\/\//i.test(value)) return value;
  if (/^http:\/\//i.test(value)) return value.replace(/^http:\/\//i, "https://");
  return `https://${value}`;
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
export function describeWpError(status: number, body: string, baseUrl: string): string {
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
    res = await fetch(url, {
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
  if (!res.ok) throw new Error(describeWpError(res.status, text, site.baseUrl));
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
  let imgRes: Response;
  try {
    imgRes = await fetch(imageUrl);
  } catch (e) {
    throw new Error(`Não consegui baixar a imagem de capa: ${e instanceof Error ? e.message : "erro"}`);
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
