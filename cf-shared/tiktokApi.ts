// TikTok direto — Login Kit (OAuth v2) + Content Posting API.
//
// POR QUE ISTO EXISTE:
//
// Publicar no TikTok dependia da Zernio. Quando o limite do plano acaba, a
// automação inteira para. Aqui a conta é do próprio usuário, ligada pela API
// oficial do TikTok: sem intermediário, sem limite de terceiro.
//
// O QUE O TIKTOK EXIGE E NÃO É ÓBVIO:
//
// 1. O access token dura 24 HORAS. Qualquer automação que rode amanhã precisa
//    renovar com o refresh token — por isso todo publish renova antes, em vez
//    de guardar um token e torcer.
//
// 2. Antes de postar é obrigatório consultar creator_info: é de lá que vem
//    quais privacidades a conta aceita. Mandar uma que ela não aceita é erro.
//
// 3. Enquanto o app do usuário não passar pela auditoria do TikTok, TODO post
//    sai como privado (SELF_ONLY), por decisão do TikTok. Não é bug e não tem
//    como contornar por código — está dito na tela para ninguém achar que o
//    app engoliu a publicação.
//
// 4. PULL_FROM_URL (mandar só o link do vídeo) exige que o DOMÍNIO do link
//    esteja verificado no portal do TikTok. Como os vídeos daqui ficam num CDN
//    de terceiros, que ninguém pode verificar, o caminho usado é FILE_UPLOAD:
//    o servidor busca o vídeo e envia os bytes. Não depende de verificar
//    domínio nenhum e funciona com qualquer origem.

import { fetchWithTimeout, MEDIA_TIMEOUT_MS } from "./timeout";
const TIKTOK_AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/";
const TIKTOK_API = "https://open.tiktokapis.com/v2";

/** video.publish = postar no perfil. user.info.basic = nome/foto da conta. */
export const TIKTOK_SCOPES = ["user.info.basic", "video.publish"] as const;

/**
 * Um pedaço só até este tamanho.
 *
 * O TikTok aceita pedaços de 5 MB a 64 MB. Vídeo que cabe em 64 MB vai numa
 * requisição, que é o caso de praticamente todo vídeo curto — e evita a dança
 * de Range no arquivo de origem.
 */
export const TIKTOK_MAX_SINGLE_CHUNK = 64 * 1024 * 1024;

export type TikTokPrivacy = "PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS" | "FOLLOWER_OF_CREATOR" | "SELF_ONLY";

export interface TikTokAccount {
  id: string;
  label: string;
  clientKey: string;
  clientSecret: string;
  refreshToken: string;
  openId?: string;
  displayName?: string;
  avatarUrl?: string;
  /** Quando o refresh token expira (o TikTok dá 365 dias). */
  refreshExpiresAt?: string;
}

// ─────────────────────────────────────────────────────────────── OAuth

/**
 * O que foi colado parece mesmo um Client Key?
 *
 * O portal do TikTok mostra vários identificadores na mesma tela (App ID,
 * Client Key, Client Secret) e colar o errado dá um "client_key" seco na tela
 * de login, sem dizer o que está errado — o erro acontece no TikTok, então o
 * app nem fica sabendo. Conferir o formato aqui transforma isso num aviso
 * antes de o usuário sair da página.
 *
 * É AVISO, não bloqueio: o formato é observado, não documentado como garantia,
 * e barrar uma chave válida por causa disso seria pior do que o problema.
 */
export function clientKeyWarning(clientKey: string): string | null {
  const key = (clientKey || "").trim();
  if (!key) return null;
  if (key !== clientKey) return "A chave tinha espaços em volta — foram removidos. Confira se colou ela inteira.";
  if (/^\d+$/.test(key)) {
    return 'Isto parece o "App ID" (só números), e o campo pede o "Client Key" — no portal do TikTok ele começa com "aw".';
  }
  if (!/^aw/i.test(key)) {
    return 'O Client Key do TikTok normalmente começa com "aw". Confira se não copiou outro campo da tela do app.';
  }
  return null;
}

export interface AuthorizeParams {
  clientKey: string;
  redirectUri: string;
  state: string;
  scopes?: readonly string[];
}

/**
 * A URL para onde mandar o usuário autorizar.
 *
 * `state` não é enfeite: é o que impede alguém de forjar o retorno do OAuth
 * (CSRF). Quem chama gera um valor aleatório e confere na volta.
 */
export function buildAuthorizeUrl(params: AuthorizeParams): string {
  if (!params.clientKey.trim()) throw new Error("Informe o Client Key do seu app TikTok.");
  if (!params.redirectUri.trim()) throw new Error("Informe a URL de redirecionamento cadastrada no app TikTok.");
  if (!params.state.trim()) throw new Error("state é obrigatório para proteger o retorno do login.");

  const q = new URLSearchParams({
    client_key: params.clientKey.trim(),
    scope: (params.scopes ?? TIKTOK_SCOPES).join(","),
    response_type: "code",
    redirect_uri: params.redirectUri.trim(),
    state: params.state.trim(),
  });
  return `${TIKTOK_AUTH_URL}?${q}`;
}

export interface TikTokTokens {
  accessToken: string;
  refreshToken: string;
  openId: string;
  scope: string;
  expiresInSec: number;
  refreshExpiresInSec: number;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  open_id?: string;
  scope?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  error?: string;
  error_description?: string;
}

/** O TikTok responde 200 com `error` no corpo, então as duas camadas são checadas. */
function readTokens(payload: TokenResponse, contexto: string): TikTokTokens {
  if (payload.error) {
    throw new Error(`TikTok recusou (${payload.error}): ${payload.error_description || contexto}`);
  }
  if (!payload.access_token || !payload.refresh_token) {
    throw new Error(`TikTok não devolveu os tokens em ${contexto}.`);
  }
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    openId: payload.open_id || "",
    scope: payload.scope || "",
    expiresInSec: payload.expires_in ?? 0,
    refreshExpiresInSec: payload.refresh_expires_in ?? 0,
  };
}

async function tokenRequest(body: Record<string, string>, contexto: string): Promise<TikTokTokens> {
  const res = await fetchWithTimeout(`${TIKTOK_API}/oauth/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const text = await res.text();
  let payload: TokenResponse;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`TikTok respondeu algo inesperado (${res.status}): ${text.slice(0, 300)}`);
  }
  return readTokens(payload, contexto);
}

export function exchangeCode(clientKey: string, clientSecret: string, code: string, redirectUri: string): Promise<TikTokTokens> {
  return tokenRequest(
    {
      client_key: clientKey,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    },
    "a troca do código de autorização",
  );
}

export function refreshAccessToken(clientKey: string, clientSecret: string, refreshToken: string): Promise<TikTokTokens> {
  return tokenRequest(
    {
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    },
    "a renovação do token",
  );
}

// ─────────────────────────────────────────────────────── Dados da conta

export interface CreatorInfo {
  nickname: string;
  avatarUrl?: string;
  /** Privacidades que ESTA conta aceita. Mandar outra é erro do TikTok. */
  privacyOptions: TikTokPrivacy[];
  maxVideoSeconds?: number;
  commentDisabled?: boolean;
  duetDisabled?: boolean;
  stitchDisabled?: boolean;
}

interface TikTokEnvelope<T> {
  data?: T;
  error?: { code?: string; message?: string; log_id?: string };
}

/** O TikTok usa `error.code === "ok"` para sucesso — checar só o HTTP não basta. */
async function apiPost<T>(path: string, accessToken: string, body: unknown): Promise<T> {
  const res = await fetchWithTimeout(`${TIKTOK_API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  let payload: TikTokEnvelope<T>;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`TikTok respondeu algo inesperado (${res.status}): ${text.slice(0, 300)}`);
  }
  const code = payload.error?.code;
  if (code && code !== "ok") {
    throw new Error(`TikTok recusou (${code}): ${payload.error?.message || "sem detalhe"}`);
  }
  if (!res.ok) throw new Error(`TikTok respondeu ${res.status}: ${text.slice(0, 300)}`);
  if (!payload.data) throw new Error("TikTok não devolveu dados na resposta.");
  return payload.data;
}

export async function fetchCreatorInfo(accessToken: string): Promise<CreatorInfo> {
  const data = await apiPost<{
    creator_nickname?: string;
    creator_avatar_url?: string;
    privacy_level_options?: string[];
    max_video_post_duration_sec?: number;
    comment_disabled?: boolean;
    duet_disabled?: boolean;
    stitch_disabled?: boolean;
  }>("/post/publish/creator_info/query/", accessToken, {});

  return {
    nickname: data.creator_nickname || "",
    avatarUrl: data.creator_avatar_url,
    privacyOptions: (data.privacy_level_options || []) as TikTokPrivacy[],
    maxVideoSeconds: data.max_video_post_duration_sec,
    commentDisabled: data.comment_disabled,
    duetDisabled: data.duet_disabled,
    stitchDisabled: data.stitch_disabled,
  };
}

// ─────────────────────────────────────────────────────────── Publicação

export const TIKTOK_TITLE_MAX = 2200;

export interface TikTokPostOptions {
  title: string;
  privacy?: TikTokPrivacy;
  disableComment?: boolean;
  disableDuet?: boolean;
  disableStitch?: boolean;
  coverTimestampMs?: number;
}

export interface PostInfoResult {
  postInfo: Record<string, unknown>;
  warnings: string[];
}

/**
 * Monta o post_info conferindo o que a conta aceita.
 *
 * A privacidade é validada contra o que veio de creator_info, e não contra uma
 * lista fixa: contas de menores, por exemplo, não podem postar público. Mandar
 * uma opção não permitida faz o TikTok recusar depois do vídeo já ter subido —
 * conferir aqui transforma isso num aviso antes do upload.
 */
export function buildPostInfo(options: TikTokPostOptions, allowed: TikTokPrivacy[]): PostInfoResult {
  const warnings: string[] = [];
  const title = (options.title || "").trim();
  if (!title) throw new Error("A legenda do vídeo é obrigatória.");

  let finalTitle = title;
  if (finalTitle.length > TIKTOK_TITLE_MAX) {
    finalTitle = finalTitle.slice(0, TIKTOK_TITLE_MAX);
    warnings.push(`A legenda passava de ${TIKTOK_TITLE_MAX} caracteres e foi cortada.`);
  }

  let privacy = options.privacy || "SELF_ONLY";
  if (allowed.length > 0 && !allowed.includes(privacy)) {
    const alternativa = allowed.includes("SELF_ONLY") ? "SELF_ONLY" : allowed[0];
    warnings.push(
      `Esta conta não aceita a privacidade "${privacy}" (aceita: ${allowed.join(", ")}). Publicando como "${alternativa}".`,
    );
    privacy = alternativa;
  }

  const postInfo: Record<string, unknown> = {
    title: finalTitle,
    privacy_level: privacy,
    disable_comment: options.disableComment ?? false,
    disable_duet: options.disableDuet ?? false,
    disable_stitch: options.disableStitch ?? false,
  };
  if (options.coverTimestampMs !== undefined) postInfo.video_cover_timestamp_ms = options.coverTimestampMs;

  return { postInfo, warnings };
}

/**
 * Quantos pedaços, e de que tamanho.
 *
 * O TikTok aceita pedaço de 5 MB a 64 MB, e `total_chunk_count` tem que bater
 * com a conta que ELE faz. Enquanto o vídeo couber em um pedaço, é uma
 * requisição só — o caso de praticamente todo vídeo curto.
 */
export function planUpload(videoSize: number): { chunkSize: number; totalChunkCount: number } {
  if (!Number.isFinite(videoSize) || videoSize <= 0) {
    throw new Error("Não consegui descobrir o tamanho do vídeo para enviar ao TikTok.");
  }
  if (videoSize > TIKTOK_MAX_SINGLE_CHUNK) {
    throw new Error(
      `O vídeo tem ${(videoSize / 1024 / 1024).toFixed(1)} MB e o envio por aqui vai até ${TIKTOK_MAX_SINGLE_CHUNK / 1024 / 1024} MB. Corte o vídeo ou reduza a qualidade antes de publicar.`,
    );
  }
  return { chunkSize: videoSize, totalChunkCount: 1 };
}

export interface PublishResult {
  publishId: string;
  warnings: string[];
}

/**
 * Publica o vídeo: inicializa, envia os bytes e devolve o publish_id.
 *
 * O vídeo é repassado em streaming da origem para o TikTok. Carregá-lo inteiro
 * na memória estouraria o limite do Worker num vídeo grande, e o processo
 * morreria sem nem chegar no catch.
 */
export async function publishVideo(
  accessToken: string,
  videoUrl: string,
  options: TikTokPostOptions,
  allowedPrivacy: TikTokPrivacy[],
): Promise<PublishResult> {
  const { postInfo, warnings } = buildPostInfo(options, allowedPrivacy);

  const src = await fetchWithTimeout(videoUrl, {}, MEDIA_TIMEOUT_MS);
  if (!src.ok) throw new Error(`Não consegui baixar o vídeo de origem (${src.status}).`);
  const declarado = Number(src.headers.get("content-length") || 0);
  const { chunkSize, totalChunkCount } = planUpload(declarado);

  const init = await apiPost<{ publish_id?: string; upload_url?: string }>(
    "/post/publish/video/init/",
    accessToken,
    {
      post_info: postInfo,
      source_info: {
        source: "FILE_UPLOAD",
        video_size: declarado,
        chunk_size: chunkSize,
        total_chunk_count: totalChunkCount,
      },
    },
  );
  if (!init.publish_id || !init.upload_url) throw new Error("TikTok não devolveu o endereço de upload.");
  if (!src.body) throw new Error("A origem do vídeo respondeu sem corpo.");

  const up = await fetchWithTimeout(init.upload_url, {
    method: "PUT",
    headers: {
      "Content-Type": src.headers.get("content-type") || "video/mp4",
      "Content-Length": String(declarado),
      // O TikTok exige o intervalo mesmo quando é o arquivo inteiro.
      "Content-Range": `bytes 0-${declarado - 1}/${declarado}`,
    },
    body: src.body,
  }, MEDIA_TIMEOUT_MS);
  if (!up.ok) {
    throw new Error(`O TikTok recusou o envio do vídeo (${up.status}): ${(await up.text()).slice(0, 300)}`);
  }

  return { publishId: init.publish_id, warnings };
}

export interface PublishStatus {
  status: string;
  done: boolean;
  failed: boolean;
  publiclyAvailablePostId?: string;
  failReason?: string;
}

/** Traduz o estado do TikTok para algo que a tela consegue mostrar. */
export function describePublishStatus(raw: { status?: string; fail_reason?: string; publicaly_available_post_id?: unknown; publicly_available_post_id?: unknown }): PublishStatus {
  const status = raw.status || "PROCESSING_UPLOAD";
  const ids = (raw.publicly_available_post_id ?? raw.publicaly_available_post_id) as unknown;
  const postId = Array.isArray(ids) ? String(ids[0] ?? "") : ids ? String(ids) : "";
  return {
    status,
    done: status === "PUBLISH_COMPLETE",
    failed: status === "FAILED",
    publiclyAvailablePostId: postId || undefined,
    failReason: raw.fail_reason,
  };
}

export async function fetchPublishStatus(accessToken: string, publishId: string): Promise<PublishStatus> {
  const data = await apiPost<Record<string, unknown>>("/post/publish/status/fetch/", accessToken, { publish_id: publishId });
  return describePublishStatus(data as Parameters<typeof describePublishStatus>[0]);
}

export const TIKTOK_AUDIT_NOTICE =
  "Enquanto o seu app TikTok não passar pela auditoria do próprio TikTok, TODO vídeo publicado pela API fica em modo privado (só você vê), por regra deles. Para publicar público, envie o app para auditoria no portal de desenvolvedores.";
