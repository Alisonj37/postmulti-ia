// Login com Facebook, para conectar Páginas e contas do Instagram clicando
// "Conectar conta" em vez de caçar token no Business Manager e colar na mão.
//
// O app pede App ID e App Secret uma única vez (Configurações → Meta App ID /
// Meta App Secret), e cada "Conectar conta" abre a tela de login da própria
// Meta. O usuário escolhe lá quais Páginas autorizar; o app volta com a lista
// pronta para escolher — sem token nenhum passando pelo campo de texto.
//
// A troca do código pelo token, e a troca do token de usuário por um de longa
// duração, acontecem no servidor: exigem o App Secret, que nunca pode chegar
// ao navegador.

const GRAPH_VERSION = "v21.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

/**
 * Permissões pedidas na tela de login.
 *
 * pages_show_list é o que lista as Páginas em /me/accounts; as demais são as
 * mesmas que o app já pede para publicar e ler métricas de Facebook e
 * Instagram — pedir tudo de uma vez evita ter que refazer o login depois
 * porque faltou uma permissão.
 */
export const META_OAUTH_SCOPES = [
  "pages_show_list",
  "pages_manage_posts",
  "pages_read_engagement",
  "pages_read_user_content",
  "read_insights",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
  "business_management",
  // NÃO pedir instagram_manage_comments, instagram_manage_messages nem
  // pages_manage_metadata: a Meta não reconhece essas permissões e o login
  // inteiro é bloqueado com "Invalid Scopes" — o botão "Conectar com
  // Facebook" parou de funcionar em 27/11/2026 por causa delas. Sem elas o
  // token não lê comentário, não manda DM e não inscreve a Página no webhook,
  // mas pedir é pior: nada é autorizado.
] as const;

export interface AuthorizeParams {
  appId: string;
  redirectUri: string;
  state: string;
}

/** Monta a URL da tela de login da Meta. Erra antes de mandar o usuário para lugar nenhum quando falta algo. */
export function buildAuthorizeUrl(params: AuthorizeParams): string {
  if (!params.appId?.trim()) {
    throw new Error("App ID da Meta não configurado — cadastre em Configurações → Meta App ID.");
  }
  if (!params.redirectUri?.trim()) throw new Error("URL de redirecionamento ausente.");
  if (!params.state?.trim()) throw new Error("state ausente — é o que impede um retorno forjado.");

  const url = new URL(`https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`);
  url.searchParams.set("client_id", params.appId.trim());
  url.searchParams.set("redirect_uri", params.redirectUri.trim());
  url.searchParams.set("state", params.state);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", META_OAUTH_SCOPES.join(","));
  return url.toString();
}

interface GraphTokenBody {
  access_token: string;
  expires_in?: number;
  error?: { message?: string; type?: string; code?: number };
}

async function graphGet<T extends { error?: { message?: string } }>(path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`${GRAPH}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetch(url.toString());
  } catch (e) {
    throw new Error(`Não consegui falar com a Meta: ${e instanceof Error ? e.message : "erro de rede"}`);
  }
  const body = (await res.json().catch(() => ({}))) as T;
  if (!res.ok || body.error) {
    throw new Error(body.error?.message || `A Meta respondeu ${res.status}.`);
  }
  return body;
}

export interface ExchangedToken {
  accessToken: string;
  expiresInSec?: number;
}

/** Troca o código de autorização pelo token de usuário (curto prazo). */
export async function exchangeCodeForUserToken(
  appId: string,
  appSecret: string,
  code: string,
  redirectUri: string,
): Promise<ExchangedToken> {
  if (!appId || !appSecret) throw new Error("App ID e App Secret da Meta são obrigatórios.");
  if (!code) throw new Error("Código de autorização ausente.");
  const data = await graphGet<GraphTokenBody>("oauth/access_token", {
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: redirectUri,
    code,
  });
  return { accessToken: data.access_token, expiresInSec: data.expires_in };
}

/** Troca o token de usuário de curto prazo por um de longa duração (~60 dias). */
export async function exchangeForLongLivedToken(
  appId: string,
  appSecret: string,
  shortLivedToken: string,
): Promise<ExchangedToken> {
  const data = await graphGet<GraphTokenBody>("oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortLivedToken,
  });
  return { accessToken: data.access_token, expiresInSec: data.expires_in };
}

export interface ManagedPage {
  pageId: string;
  pageName: string;
  /** Token da própria Página — o que create_post/publish_to_meta usam para publicar. */
  pageAccessToken: string;
  igUserId?: string;
  igUsername?: string;
}

interface AccountsBody {
  data?: {
    id: string;
    name: string;
    access_token: string;
    instagram_business_account?: { id: string; username?: string };
  }[];
  error?: { message?: string };
}

/**
 * Páginas que o usuário administra, com o token de cada uma e a conta do
 * Instagram vinculada — tudo numa chamada só, via expansão de campo do Graph
 * (evita N+1 requisições, uma por Página, para descobrir o Instagram de cada uma).
 */
export async function fetchManagedPages(userAccessToken: string): Promise<ManagedPage[]> {
  const data = await graphGet<AccountsBody>("me/accounts", {
    fields: "id,name,access_token,instagram_business_account{id,username}",
    access_token: userAccessToken,
    limit: "100",
  });
  return (data.data || []).map((p) => ({
    pageId: p.id,
    pageName: p.name,
    pageAccessToken: p.access_token,
    igUserId: p.instagram_business_account?.id,
    igUsername: p.instagram_business_account?.username,
  }));
}
