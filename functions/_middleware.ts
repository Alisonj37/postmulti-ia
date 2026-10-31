// PostMulti IA — MCP server + OAuth, as a single Cloudflare Pages middleware.
//
// This one entry point handles every request to the site:
//   • /mcp-server ................ the MCP (Model Context Protocol) endpoint
//   • /oauth/register|authorize|token ... a minimal OAuth 2.1 authorization server
//   • /.well-known/oauth-* ....... OAuth discovery metadata
//   • everything else ............ passes through to the static site (context.next)
//
// Two auth modes coexist against the SAME server:
//   • Static bearer token (MCP_ACCESS_TOKEN) — for header-based clients like
//     Claude Code and Codex: Authorization: Bearer <token>.
//   • OAuth 2.1 login — for claude.ai and ChatGPT connectors, which require an
//     OAuth flow. The consent screen asks the user to paste the same token, so
//     only the owner can authorize. Everything is stateless (signed codes/
//     tokens via HMAC), so no database/KV is needed.
//
// The MCP tools call the Zernio API directly (shared with the /api functions),
// reading ZERNIO_API_KEY from a Cloudflare environment variable.

import { recordHistory } from "../cf-shared/historyStore";
import { recordServerActivity } from "../cf-shared/activityLog";
import {
  HERMES_CATEGORIES,
  buildHermesConfigYaml,
  buildHermesOpenApiSpec,
  categorizeMcpTool,
  filterHermesTools,
  formatHermesToolResponseXml,
  mapToolToActivityCategory,
  normalizeHermesToolName,
  parseHermesToolCallPayload,
  toHermesXmlToolsPrompt,
  toOpenAiFunctionTools,
  type HermesToolCategory,
} from "../cf-shared/hermesAgent";
import {
  isToolAllowedByHermesKey,
  requiredScopeForTool,
  verifyHermesScopedKey,
  type HermesScope,
} from "../cf-shared/hermesWebhooks";
import { bloquearSeNaoLiberado } from "../cf-shared/bloqueio";
import { comLimiteDoPlano } from "../cf-shared/travaDeLimite";
import { avaliarLimiteDeIa, avaliarLimiteDePosts, consumoDaFerramenta, lerUso, redesDaFerramenta, somarIa, somarPost } from "../cf-shared/limitesDoPlano";
import { planoEfetivo, podeUsar, recadoDeRecursoTrancado, recursoDaFerramenta } from "../cf-shared/recursosDoPlano";
import { contasHabilitadas, type AcessoEnv } from "../cf-shared/acesso";
import { avaliarConta, ehDono, lerConta } from "../cf-shared/contas";
import { contaDoToken } from "../cf-shared/mcpDaConta";
import { kvDaConta } from "../cf-shared/kvDaConta";
import { chaveGuardada } from "../cf-shared/chavesDaConta";
import { zernioProxy, unpublishPostRaw, deletePostRaw } from "../cf-shared/zernio";
import { fetchAnalytics } from "../cf-shared/analytics";
import { publishToMetaTargets, type MetaPostType } from "../cf-shared/metaGraph";
import { extrairEconomizando, pesquisarEconomizando } from "../cf-shared/economiaDeScraping";
import { extractUrl, searchQuery, PROVIDERS, type Provider, type ScrapeKeys, type SearchTopic } from "../cf-shared/scraping";
import {
  publishToYouTube,
  deleteYouTubeVideo,
  commentOnYouTubeVideo,
  getYouTubeChannelInfo,
  updateYouTubeChannelBranding,
  type YouTubeAccount as YouTubeApiAccount,
} from "../cf-shared/youtubeApi";
import {
  createPost,
  resolveTermIds,
  searchPosts,
  uploadFeaturedImage,
  listPosts,
  getPost,
  updatePost,
  deletePost,
  listPlugins,
  installPlugin,
  setPluginStatus,
  getRobotsTxt,
  updateRobotsTxt,
  getRankMathOptions,
  updateRankMathOptions,
  getPluginOptions,
  updatePluginOptions,
  pingIndexNow,
  listPages,
  createPage,
  getPage,
  updatePage,
  deletePage,
  getActiveTheme,
  setSiteIcon,
  listCategories,
  createCategory,
  listMenus,
  createMenu,
  listMenuItems,
  createMenuItem,
  listMenuLocations,
  setMenuLocation,
  listSidebars,
  addBlockWidget,
  listThemeFiles,
  getThemeFile,
  updateThemeFile,
  VETTED_PLUGINS,
  type WordPressSite,
  type WpPostStatus,
  type MenuItemInput,
} from "../cf-shared/wordpress";
import { assembleArticleHtml, buildContentPrompt, parseGeneratedContent, slugify, type ContentMode, type ExperienceType } from "../cf-shared/contentStudio";
import { buildArticleJsonLd, hasJsonLd, JSONLD_STRIPPED_HELP } from "../cf-shared/schema";
import {
  LENGTH_TARGETS,
  buildOutlinePrompt,
  buildSectionPrompt,
  writeSections,
  cleanSectionHtml,
  countWords,
  normalizeLength,
  parseOutline,
  planSectionBudget,
} from "../cf-shared/longForm";
import { buildSeoMeta, RANK_MATH_KEYS, rankMathMetaMissing, REGISTER_META_HELP, REGISTER_META_SNIPPET } from "../cf-shared/seoMeta";
import {
  applyLinkPolicy,
  buildRelatedBlock,
  hostOf,
  hostsFromSources,
  injectContextualLinks,
  scoreRelated,
} from "../cf-shared/internalLinks";
import { decideProductImage, ensureDisclosure, ML_PANEL_URL, type AffiliateConfig } from "../cf-shared/affiliate";
import { OUTLINE_MAX_TOKENS, maxTokensForWords } from "../cf-shared/articleQuota";
import { resolveServerModel } from "../cf-shared/aiModels";

import {
  TIKTOK_AUDIT_NOTICE,
  fetchCreatorInfo as tiktokCreatorInfo,
  fetchPublishStatus as tiktokPublishStatus,
  publishVideo as tiktokPublishVideo,
  type TikTokAccount,
  type TikTokPrivacy,
} from "../cf-shared/tiktokApi";
import { accessTokenFor as tiktokAccessToken } from "./api/tiktok-publish";
import { TIKTOK_KV_KEY } from "./api/tiktok-accounts";
import { ambiguousMatches, findInCatalog } from "../cf-shared/affiliateCatalog";
import { resolveProductForReview, type AmazonSearchHit } from "../cf-shared/affiliateResolve";
import { loadAffiliateLinks, saveAffiliateLink } from "../cf-shared/affiliateStore";
import { runPreflight } from "../cf-shared/preflight";
import { evaluateContentQuality, qualityAsPreflightIssues } from "../cf-shared/contentQuality";
import { VIDEO_URL_HELP, buildVideoEmbed } from "../cf-shared/videoEmbed";
import { parseSearchResults, searchRequest } from "../cf-shared/productLookup";
import { generateServerText } from "../cf-shared/serverAi";
import { analisarManual, gerarRoteiro, guardarRegistro, lerPedido, listarRegistros, pesquisarOportunidade, viralLigada, type KvDoViral } from "../cf-shared/viralServico";
import { CONTENT_STUDIO_MCP_TOOLS, executeContentStudioMcpTool, isContentStudioMcpTool } from "../cf-shared/contentStudioMcp";
import { SEARCH_CONSOLE_MCP_TOOLS, executeSearchConsoleMcpTool, isSearchConsoleMcpTool } from "../cf-shared/searchConsoleMcp";
import { VIDEO_SERIES_MCP_TOOLS, SERIES_BYTEPLUS_VIDEO_MODELS, executeVideoSeries } from "../cf-shared/videoSeries";
import { publishToLinkedIn } from "../cf-shared/linkedinApi";
import { readList, writeList, type KVNamespace } from "../cf-shared/kvStore";
import {
  loadProfiles,
  createProfile,
  deleteProfile,
  loadAssignments,
  assignAccounts,
  getActiveProfile,
  setActiveProfile,
  filterAccountsByProfile,
  resolveProfileId,
  accountsForProfile,
  accountRef,
  ALL_PROFILES,
} from "../cf-shared/profiles";
import {
  triggerAutomations,
  loadAutomations,
  createAutomation,
  setAutomationActive,
  deleteAutomation,
  type AutomationTrigger,
  type AutomationAction,
} from "../cf-shared/automations";
import {
  renderHtmlToImageUrl as renderMarkupGoImage,
  renderTemplateToImageUrl as renderMarkupGoTemplate,
} from "../cf-shared/markupgo";
import { CAROUSEL_TEMPLATES, getCarouselTemplate, type SlideRenderOptions } from "../cf-shared/carouselTemplates";
import {
  MARKUPGO_ENGINE_ID,
  MARKUPGO_TEMPLATE_KEY_NAMES,
  buildTemplateContext,
  inferSlideKind,
  resolveTemplateIds,
} from "../cf-shared/markupgoTemplates";
import { DESIGN_THEMES, buildDesignSlide } from "../cf-shared/carouselDesign";
import { HIGHLIGHT_THEMES, buildHighlightSlide, splitTakeaway } from "../cf-shared/carouselHighlight";
import { CARD_FORMATS, CARD_THEMES, buildSocialCard, getCardFormat } from "../cf-shared/socialCard";

/** Id do motor editorial no parâmetro `template` do generate_carousel. */
const DESIGN_ENGINE_ID = "design";
/** Id da família didática 4:5 no mesmo parâmetro. */
const HIGHLIGHT_ENGINE_ID = "highlight";
import {
  generateKieImage,
  generateKieVideo,
  generateKieTalkingVideo,
  createKieImageTask,
  getKieTaskStatus,
  KIE_IMAGE_MODELS,
  KIE_VIDEO_MODELS,
  VEO_MAX_REFERENCE_IMAGES,
  type KieAspectRatio,
  type KieVideoAspectRatio,
} from "../cf-shared/kieai";
import { generateFreeImage, FREE_ENGINE, WORKERS_AI_IMAGE_MODELS, type WorkersAiBinding } from "../cf-shared/workersAi";
import { putBase64ToBucket, type R2Bucket } from "../cf-shared/mediaStore";
import { MEDIA_KEY, addItems, bestUrl, listFolders, moveToFolder, sortByNewest, type MediaItem, type MediaKind } from "../cf-shared/mediaLibrary";
import {
  fetchFacebookAnalytics,
  fetchInstagramAnalytics,
  fetchYouTubeAnalytics,
  fetchLinkedInAnalytics,
  aggregateDirect,
  type DirectAccountAnalytics,
} from "../cf-shared/directAnalytics";
import { wordsFromSegments, type SubtitleSegment } from "../cf-shared/subtitles";
import { startVideoEditJob, runVideoEditJobAndWait } from "../cf-shared/videoEditor";
import { SMART_CROP_FORMATS, reformatImage } from "../cf-shared/smartCrop";
import { buildComposition, TEMPLATES, type TemplateSceneInput } from "../cf-shared/hyperframesTemplates";
import {
  chaveDoJobDeCriativos,
  estadoDoJob,
  recadoDoJob,
  TTL_DO_JOB,
  urlsProntas,
  type JobDeCriativos,
  type PecaDoCriativo,
} from "../cf-shared/criativosJob";
import { atualizarJobDeCriativos, iniciarJobDeCriativos } from "../cf-shared/criativosServico";
import {
  analisarProdutoComVisao,
  ESTILOS_DE_CRIATIVO,
  fotoAceitavel,
  lerAnaliseDoProduto,
  lerPromptsGerados,
  MAXIMO_DE_IMAGENS,
  MODELOS_COM_REFERENCIA,
  modeloComReferencia,
  promptDosCriativos,
  quantidadeValida,
} from "../cf-shared/criativos";
import {
  runVideoUsePipeline,
  VIDEO_USE_COLOR_GRADES,
  DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT,
} from "../cf-shared/videoUseEngine";
import {
  buildAutomaticMotionComposition,
  buildMotionComposition,
  updateMotionAudio,
  validateMotionComposition,
  type MotionAsset,
  type MotionCompositionRequest,
} from "../cf-shared/motionComposition";
import { detectMotionStyleCommand, MOTION_STYLE_COMMANDS } from "../cf-shared/motionStyleCatalog";
import {
  buildOneClickInstallBashScript,
  buildPostMultiEcosystemMap,
  buildUniversalPostMultiSkillMarkdown,
  type UniversalSkillProviderId,
} from "../cf-shared/universalSkillPack";

interface StoredMetaAccount {
  id: string;
  label: string;
  pageId: string;
  pageAccessToken: string;
  /**
   * Token próprio do Instagram, quando a conta não usa o mesmo da Página.
   * A tela de contas grava este campo desde sempre; faltava aqui, e o
   * publish_to_meta o perdia no caminho (ver o uso em toolPublishToMeta).
   */
  igAccessToken?: string;
  igUserId?: string;
  appId?: string;
}
interface StoredYouTubeAccount {
  id: string;
  label: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}
interface StoredLinkedInAccount {
  id: string;
  label: string;
  accessToken: string;
  authorUrn: string;
}
export interface Env extends AcessoEnv {
  MCP_ACCESS_TOKEN?: string;
  HYPERFRAMES_SECRET?: string;
  /** Escopo efêmero definido somente após autenticar um token MCP de cliente. */
  PMIA_ACCOUNT_SCOPE?: string;
  /**
   * O plano da conta que está chamando, carregado junto com o escopo.
   *
   * Viaja aqui porque depois da troca do KV não dá mais para ler a conta: o
   * KV passa a ser o da conta, e o registro da conta mora numa chave global.
   * Ausente é o dono ou o modo sem contas — os dois sem plano e sem teto.
   */
  PMIA_ACCOUNT_PLAN?: string;
  /** Escopos restritos da chave de API do Agente Hermes (hermes:read, hermes:write, hermes:delete). */
  HERMES_KEY_SCOPES?: HermesScope[];
  /** Categorias liberadas na chave de API do Agente Hermes. */
  HERMES_KEY_CATEGORIES?: HermesToolCategory[];
  /** Verdadeiro quando a chamada veio do Agente Hermes (/hermes-agent, x-hermes-token ou chave pmia_hermes_). */
  IS_HERMES_CALLER?: boolean;
  /** "true" reabre o `?token=` na URL — desligado por padrão, ver authorizeMcp. */
  MCP_ALLOW_URL_TOKEN?: string;
  ZERNIO_API_KEY?: string;
  /** R2 bucket that backs the media library and /media/<key> — used by upload_media to host files the agent sends as bytes. */
  PMIA_MEDIA?: R2Bucket;
  /** Workers AI binding — free image engine. Absent until it's added in the Pages dashboard. */
  AI?: WorkersAiBinding;
  /** Base URL of the standalone video-editor Worker (workers/video-editor) — a separate Cloudflare project, not a Pages Function. Absent until deployed and configured. */
  VIDEO_EDITOR_URL?: string;
  /** Shared secret authenticating this project's calls to the video-editor Worker. */
  VIDEO_EDITOR_SECRET?: string;
  VIRAL_INTELLIGENCE_ENABLED?: string;
  /**
   * OAuth do Google Search Console, da plataforma e não de cada cliente.
   *
   * Fica no ambiente, nunca no blob "api_keys": aquele é por conta, e só o dono
   * herda as chaves globais — guardá-lo lá o esconderia de todo cliente.
   *
   * E, diferente da ZERNIO_API_KEY logo abaixo, este par NÃO é trocado por
   * conta no início da chamada MCP. A chave do Zernio é credencial de uma
   * conta: usá-la publica como o dono. Este par é identidade do APLICATIVO —
   * sozinho não lê dado nenhum. Quem dá acesso é o refresh token do cliente,
   * que mora no KV escopado dele.
   */
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
}

// Read a key the app saved in Settings (Cloudflare KV "api_keys" blob).
async function getStoredKey(env: Env, name: string): Promise<string | null> {
  if (!env.PMIA_KV) return null;
  try {
    const blob = await env.PMIA_KV.get("api_keys");
    if (!blob) return null;
    const map = JSON.parse(blob) as Record<string, string>;
    return map[name] || null;
  } catch {
    return null;
  }
}

type Ctx = { request: Request; env: Env; next: () => Promise<Response> };

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "postmulti-ia", version: "2.11.0" };
const ACCESS_TOKEN_TTL = 60 * 60 * 24 * 90; // 90 days
const CODE_TTL = 600; // 10 minutes

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS, DELETE",
  "Access-Control-Allow-Headers":
    "authorization, content-type, mcp-session-id, mcp-protocol-version, x-api-key, x-hermes-token, x-consumer-api-key",
  "Access-Control-Expose-Headers": "mcp-session-id, mcp-protocol-version, www-authenticate",
};

// ==================================================================
// Crypto helpers (Web Crypto, available in the Workers runtime)
// ==================================================================

const te = new TextEncoder();
const td = new TextDecoder();

function b64urlFromBytes(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlFromStr(str: string): string {
  return b64urlFromBytes(te.encode(str));
}
function b64urlToStr(s: string): string {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return td.decode(bytes);
}

async function hmac(secret: string, msg: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    te.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, te.encode(msg));
  return new Uint8Array(sig);
}

async function sha256b64url(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", te.encode(input));
  return b64urlFromBytes(new Uint8Array(digest));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

// Signed, self-contained token: base64url(payload).base64url(hmac)
async function signPayload(secret: string, payload: Record<string, unknown>): Promise<string> {
  const p = b64urlFromStr(JSON.stringify(payload));
  const sig = b64urlFromBytes(await hmac(secret, p));
  return `${p}.${sig}`;
}
async function verifyPayload(secret: string, token: string): Promise<Record<string, unknown> | null> {
  const dot = token.indexOf(".");
  if (dot < 0) return null;
  const p = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = b64urlFromBytes(await hmac(secret, p));
  if (!timingSafeEqual(sig, expected)) return null;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(b64urlToStr(p));
  } catch {
    return null;
  }
  if (typeof payload.exp === "number" && Date.now() / 1000 > payload.exp) return null;
  return payload;
}

// ==================================================================
// Backend helpers (call the Zernio API directly)
// ==================================================================

interface ZernioAccount {
  displayName?: string;
  _id?: string;
  id?: string;
  platform?: string;
  name?: string;
  displayName?: string;
  username?: string;
  status?: string;
}

const PLATFORM_ALIASES: Record<string, string> = {
  instagram: "instagram",
  facebook: "facebook",
  tiktok: "tiktok",
  linkedin: "linkedin",
  youtube: "youtube",
  twitter: "twitter",
  x: "twitter",
  pinterest: "pinterest",
};

function zernioKey(env: Env): string {
  if (!env.ZERNIO_API_KEY) throw new Error("ZERNIO_API_KEY não configurada no Cloudflare");
  return env.ZERNIO_API_KEY;
}

async function lateProxy(env: Env, path: string, method: "GET" | "POST" = "GET", body?: unknown): Promise<unknown> {
  const { status, body: text } = await zernioProxy(
    zernioKey(env),
    path,
    method,
    body !== undefined ? JSON.stringify(body) : undefined
  );
  if (status < 200 || status >= 300) throw new Error(`Zernio (${path}) falhou: ${status} – ${text}`);
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

/**
 * Zernio accounts, narrowed to a profile. Every publish path goes through
 * here, so scoping at this one seam is what makes the profile selection apply
 * to listing AND publishing without threading it through each tool.
 */
async function fetchAccounts(env: Env, requestedProfile?: unknown): Promise<ZernioAccount[]> {
  const data = (await lateProxy(env, "accounts")) as Record<string, unknown>;
  const all = (data.accounts || data.data || (Array.isArray(data) ? data : [])) as ZernioAccount[];
  const profileId = await resolveProfileId(
    env.PMIA_KV,
    typeof requestedProfile === "string" ? requestedProfile : undefined
  );
  const assignments = await loadAssignments(env.PMIA_KV);
  return filterAccountsByProfile(all, "zernio", (a) => a._id || a.id, profileId, assignments);
}

function detectMediaType(url: string): string {
  return /\.(mp4|mov|webm|avi|m4v)(\?|$)/i.test(url) ? "video" : "image";
}

// ==================================================================
// MCP tool implementations
// ==================================================================

async function toolListAccounts(env: Env, args: Record<string, unknown> = {}): Promise<unknown> {
  const accounts = await fetchAccounts(env, args.profile_id);
  return {
    accounts: accounts.map((a) => ({
      id: a._id || a.id,
      platform: a.platform,
      name: a.name || a.username || a.platform,
      status: a.status,
    })),
  };
}

async function toolListAutomations(env: Env): Promise<unknown> {
  return { automations: await loadAutomations(env.PMIA_KV) };
}

async function toolCreateAutomation(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare");

  const name = String(args.name ?? "").trim();
  const trigger = String(args.trigger ?? "") as AutomationTrigger;
  const action = String(args.action ?? "") as AutomationAction;
  if (!name) throw new Error("O campo 'name' é obrigatório");
  if (trigger !== "post_published" && trigger !== "post_scheduled") {
    throw new Error("'trigger' deve ser 'post_published' ou 'post_scheduled'");
  }
  if (action !== "webhook" && action !== "repost") {
    throw new Error("'action' deve ser 'webhook' ou 'repost'");
  }

  const webhookUrl = args.webhook_url ? String(args.webhook_url) : undefined;
  const repostAccountIds = Array.isArray(args.repost_account_ids) ? args.repost_account_ids.map(String) : undefined;
  const isActive = args.is_active !== undefined ? Boolean(args.is_active) : true;

  if (action === "repost" && repostAccountIds && repostAccountIds.length > 0) {
    const accounts = await fetchAccounts(env, args.profile_id);
    const unknown = repostAccountIds.filter((id) => !accounts.some((a) => (a._id || a.id) === id));
    if (unknown.length > 0) {
      throw new Error(`Conta(s) não encontrada(s): ${unknown.join(", ")}. Use list_accounts para ver os IDs válidos.`);
    }
  }

  const automation = await createAutomation(env.PMIA_KV, {
    name,
    trigger,
    action,
    webhookUrl,
    repostAccountIds,
    is_active: isActive,
  });
  return { automation };
}

async function toolSetAutomationActive(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare");
  const id = String(args.id ?? "");
  if (!id) throw new Error("O campo 'id' é obrigatório");
  const automations = await setAutomationActive(env.PMIA_KV, id, Boolean(args.is_active));
  return { automations };
}

async function toolDeleteAutomation(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare");
  const id = String(args.id ?? "");
  if (!id) throw new Error("O campo 'id' é obrigatório");
  const automations = await deleteAutomation(env.PMIA_KV, id);
  return { automations };
}

interface RemixFailureRecord {
  id: string;
  content: string;
  platforms: string[];
  createdAt: string;
  error: string;
}

const REMIX_FAILURES_KEY = "remix_failures";
const MAX_REMIX_FAILURES = 50;

/**
 * remix_and_publish_video only creates a trackable Zernio post at the very
 * end of its chain (Cloudinary upload → optional burn_subtitles ffmpeg job
 * → create_post) — a failure anywhere before that point used to just throw
 * and disappear, since no post record ever existed for list_posts to show.
 * This keeps a small local log of those attempts so toolListPosts can
 * surface them with status "failed" instead.
 */
async function recordRemixFailure(kv: KVNamespace | undefined, record: RemixFailureRecord): Promise<void> {
  if (!kv) return;
  const existing = await readList<RemixFailureRecord>(kv, REMIX_FAILURES_KEY);
  await writeList(kv, REMIX_FAILURES_KEY, [record, ...existing].slice(0, MAX_REMIX_FAILURES));
}

async function toolCreatePost(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const content = String(args.content ?? "").trim();
  if (!content) throw new Error("O campo 'content' é obrigatório");

  const platformsArg = Array.isArray(args.platforms) ? args.platforms.map(String) : [];
  const accountIdsArg = Array.isArray(args.account_ids) ? args.account_ids.map(String) : [];
  const mediaUrls = Array.isArray(args.media_urls) ? args.media_urls.map(String) : [];
  const scheduledAt = args.scheduled_at ? String(args.scheduled_at) : undefined;
  const timezone = args.timezone ? String(args.timezone) : "America/Sao_Paulo";
  const postType = args.post_type ? String(args.post_type) : undefined;
  const publishNow = args.publish_now !== undefined ? Boolean(args.publish_now) : !scheduledAt;

  const accounts = await fetchAccounts(env, args.profile_id);
  let entries: {
    platform: string;
    accountId: string;
    accountName?: string;
    platformSpecificData?: { contentType: string };
  }[] = [];

  if (accountIdsArg.length > 0) {
    entries = accountIdsArg
      .map((id) => {
        const acc = accounts.find((a) => (a._id || a.id) === id);
        return acc
          ? {
              platform: acc.platform || "",
              accountId: id,
              accountName: acc.displayName || acc.username || id,
            }
          : null;
      })
      .filter((e): e is { platform: string; accountId: string; accountName: string } => !!e);

    // Se o modelo passou `platforms` junto com apenas 1 `account_id`, garante que
    // todas as contas das plataformas pedidas também entrem sem duplicar.
    if (platformsArg.length > 0) {
      const seenIds = new Set(entries.map((e) => e.accountId));
      for (const name of platformsArg) {
        const normalized = PLATFORM_ALIASES[name.toLowerCase()];
        if (!normalized) continue;
        for (const acc of accounts) {
          const id = acc._id || acc.id;
          if (acc.platform === normalized && id && !seenIds.has(id)) {
            seenIds.add(id);
            entries.push({
              platform: normalized,
              accountId: id,
              accountName: acc.displayName || acc.username || id,
            });
          }
        }
      }
    }
  } else if (platformsArg.length > 0) {
    // A platform name can match MULTIPLE connected accounts (e.g. two
    // LinkedIn or Instagram profiles) — publish to all of them, not just the first.
    const seenIds = new Set<string>();
    entries = platformsArg.flatMap((name) => {
      const normalized = PLATFORM_ALIASES[name.toLowerCase()];
      if (!normalized) return [];
      return accounts
        .filter((a) => {
          const id = a._id || a.id;
          if (!id || a.platform !== normalized || seenIds.has(id)) return false;
          seenIds.add(id);
          return true;
        })
        .map((acc) => ({
          platform: normalized,
          accountId: (acc._id || acc.id)!,
          accountName: acc.displayName || acc.username || (acc._id || acc.id)!,
        }));
    });
  } else {
    entries = accounts
      .filter((a) => a._id || a.id)
      .map((a) => ({
        platform: a.platform || "",
        accountId: (a._id || a.id)!,
        accountName: a.displayName || a.username || (a._id || a.id)!,
      }));
  }

  if (entries.length === 0) {
    throw new Error(
      "Nenhuma conta conectada encontrada para as plataformas pedidas. Use list_accounts para ver as contas disponíveis."
    );
  }

  // Zernio expects the content type (e.g. "story") per platform entry, not as
  // a top-level field — otherwise it renders as a normal feed post and, for
  // Instagram, can even reject a 9:16 image as an invalid feed aspect ratio.
  if (postType) {
    entries = entries.map((e) => ({ ...e, platformSpecificData: { contentType: postType } }));
  }

  // Quando há 2+ contas da MESMA plataforma (ex.: 2 contas do LinkedIn "Alison Jean" e "Alison jean"),
  // agrupar em lotes com no máximo 1 conta por plataforma garante que o Zernio publique em TODAS elas,
  // sem ignorar a segunda conta da mesma rede.
  const batches: (typeof entries)[] = [];
  for (const entry of entries) {
    let placed = false;
    for (const batch of batches) {
      if (!batch.some((b) => b.platform === entry.platform)) {
        batch.push(entry);
        placed = true;
        break;
      }
    }
    if (!placed) {
      batches.push([entry]);
    }
  }

  const batchResults = await Promise.all(
    batches.map((batch) => {
      const cleanBatch = batch.map(({ platform, accountId, platformSpecificData }) => ({
        platform,
        accountId,
        ...(platformSpecificData ? { platformSpecificData } : {}),
      }));
      const body: Record<string, unknown> = { content, platforms: cleanBatch };
      if (mediaUrls.length > 0) body.mediaItems = mediaUrls.map((url) => ({ url, type: detectMediaType(url) }));
      if (postType) body.postType = postType;
      if (scheduledAt) {
        body.scheduledFor = scheduledAt;
        body.timezone = timezone;
      } else if (publishNow) {
        body.publishNow = true;
      }
      return lateProxy(env, "posts", "POST", body);
    }),
  );

  const result = batchResults.length === 1 ? batchResults[0] : batchResults;

  try {
    await triggerAutomations(env.PMIA_KV, zernioKey(env), scheduledAt ? "post_scheduled" : "post_published", {
      content,
      platforms: entries.map((e) => e.platform),
      sourceAccountIds: entries.map((e) => e.accountId),
      mediaUrls,
      scheduledFor: scheduledAt,
    });
  } catch (err) {
    console.warn("[MCP create_post] Falha ao disparar automações:", err);
  }

  return {
    status: scheduledAt ? "agendado" : publishNow ? "publicado" : "rascunho criado",
    platforms: entries.map((e) => e.platform),
    accounts_published: entries.map((e) => ({
      accountId: e.accountId,
      platform: e.platform,
      name: e.accountName,
    })),
    scheduled_for: scheduledAt ?? null,
    result,
  };
}

interface ZernioPlatformEntry {
  platform?: string;
  accountId?: { displayName?: string; username?: string };
  status?: string;
  platformPostUrl?: string;
  publishedAt?: string;
  scheduledFor?: string;
  error?: string;
  errorMessage?: string;
  failureReason?: string;
}

interface PostRow {
  id: string;
  content: string;
  platform: string;
  account: string;
  status: string;
  published_at: string | null;
  url: string | null;
  error: string | null;
}

async function toolListPosts(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const query = args.query ? String(args.query).toLowerCase() : "";
  const status = args.status ? String(args.status).toLowerCase() : "";
  const limit = Math.min(Number(args.limit) || 20, 100);

  const params = new URLSearchParams({ limit: "200", sortBy: "date", order: "desc" });
  if (args.from_date) params.set("fromDate", String(args.from_date));
  if (args.to_date) params.set("toDate", String(args.to_date));

  const data = (await lateProxy(env, `posts?${params.toString()}`)) as Record<string, unknown>;
  const rawPosts = (Array.isArray(data) ? data : data.posts || data.data || []) as Record<string, unknown>[];

  // Each post can span several networks (e.g. a carousel published to Facebook
  // + Instagram + LinkedIn at once); Zernio nests that per-network detail —
  // status (published/processing/failed), the live URL, the error — under a
  // "platforms" array. Flatten to one row per network so a caller can actually
  // tell whether, say, the Instagram leg of a post finished processing.
  const rows: PostRow[] = [];
  for (const p of rawPosts) {
    const id = String(p._id || p.id || "");
    const content = String(p.content || p.caption || p.message || "");
    const platformEntries = Array.isArray(p.platforms) ? (p.platforms as ZernioPlatformEntry[]) : [];

    if (platformEntries.length === 0) {
      rows.push({
        id,
        content,
        platform: String(p.platform || ""),
        account: "",
        status: String(p.status || ""),
        published_at: (p.publishedAt || p.scheduledFor || p.created_time || null) as string | null,
        url: null,
        error: null,
      });
      continue;
    }

    for (const entry of platformEntries) {
      rows.push({
        id,
        content,
        platform: String(entry.platform || ""),
        account: entry.accountId?.displayName || entry.accountId?.username || "",
        status: String(entry.status || ""),
        published_at: (entry.publishedAt || entry.scheduledFor || null) as string | null,
        url: entry.platformPostUrl || null,
        error: entry.error || entry.errorMessage || entry.failureReason || null,
      });
    }
  }

  // remix_and_publish_video attempts that failed before a Zernio post ever
  // got created (see recordRemixFailure) — Zernio has no record of these, so
  // they'd otherwise never appear here even as "failed".
  const failures = await readList<RemixFailureRecord>(env.PMIA_KV, REMIX_FAILURES_KEY);
  for (const f of failures) {
    for (const platform of f.platforms.length > 0 ? f.platforms : [""]) {
      rows.push({
        id: f.id,
        content: f.content,
        platform,
        account: "",
        status: "failed",
        published_at: f.createdAt,
        url: null,
        error: f.error,
      });
    }
  }

  const parseTime = (s: string | null) => {
    if (!s) return 0;
    const t = new Date(s).getTime();
    return Number.isNaN(t) ? 0 : t;
  };

  const posts = rows
    .filter((r) => !query || r.content.toLowerCase().includes(query))
    .filter((r) => !status || r.status.toLowerCase() === status)
    .sort((a, b) => parseTime(b.published_at) - parseTime(a.published_at))
    .slice(0, limit);

  return { total: posts.length, posts };
}

/**
 * Zernio splits "remove a post" into two different operations depending on
 * its state: DELETE /posts/{id} only cancels a scheduled/draft post that
 * hasn't gone live yet, while POST /posts/{id}/unpublish is what actually
 * takes an already-published post down from the platform(s) it reached. We
 * don't ask the caller to know which one applies — try unpublish first
 * (the common case: removing something that's already live), then fall back
 * to delete for posts that were only scheduled.
 */
async function toolDeletePost(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const postId = String(args.post_id ?? "").trim();
  if (!postId) throw new Error("O campo 'post_id' é obrigatório");

  const key = zernioKey(env);
  try {
    await unpublishPostRaw(key, postId);
    return { status: "despublicado", post_id: postId, method: "unpublish" };
  } catch (unpublishErr) {
    try {
      await deletePostRaw(key, postId);
      return { status: "excluído", post_id: postId, method: "delete" };
    } catch (deleteErr) {
      const unpublishMsg = unpublishErr instanceof Error ? unpublishErr.message : String(unpublishErr);
      const deleteMsg = deleteErr instanceof Error ? deleteErr.message : String(deleteErr);
      throw new Error(`Não foi possível remover o post ${postId}. Unpublish: ${unpublishMsg} | Delete: ${deleteMsg}`);
    }
  }
}

async function toolGetAnalytics(env: Env): Promise<unknown> {
  // Same active profile the app uses, so an AI reading the numbers sees the
  // brand the user is currently working on — not all of them at once.
  const { accountIds } = await accountsForProfile(env.PMIA_KV);
  return fetchAnalytics(zernioKey(env), { accountIds });
}


/**
 * Reads each network's own API instead of Zernio. Exists because Zernio's
 * /analytics answers HTTP 402 on this account, so the numbers have to come
 * from the direct backends — which already hold their own tokens.
 */
async function toolGetDirectAnalytics(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("KV não configurado — não há contas diretas para consultar.");
  const days = Math.min(Math.max(Number(args.days) || 30, 1), 90);
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

  const { profileId } = await accountsForProfile(env.PMIA_KV);
  const assignments = profileId === ALL_PROFILES ? {} : await loadAssignments(env.PMIA_KV);
  const inProfile = (source: "meta" | "youtube" | "linkedin", id: string) =>
    profileId === ALL_PROFILES || assignments[accountRef(source, id)] === profileId;

  const [meta, youtube, linkedin] = await Promise.all([
    readList<StoredMetaAccount>(env.PMIA_KV, "meta_accounts"),
    readList<StoredYouTubeAccount>(env.PMIA_KV, "youtube_accounts"),
    readList<StoredLinkedInAccount>(env.PMIA_KV, "linkedin_accounts"),
  ]);

  const jobs: Promise<DirectAccountAnalytics>[] = [];
  for (const acc of meta) {
    if (!inProfile("meta", acc.id)) continue;
    if (acc.pageId) jobs.push(fetchFacebookAnalytics(acc, sinceIso));
    if (acc.igUserId) jobs.push(fetchInstagramAnalytics({ ...acc, igUserId: acc.igUserId }, sinceIso));
  }
  for (const acc of youtube) if (inProfile("youtube", acc.id)) jobs.push(fetchYouTubeAnalytics(acc, sinceIso));
  for (const acc of linkedin) if (inProfile("linkedin", acc.id)) jobs.push(fetchLinkedInAnalytics(acc));

  const settled = await Promise.allSettled(jobs);
  const accounts = settled
    .filter((r): r is PromiseFulfilledResult<DirectAccountAnalytics> => r.status === "fulfilled")
    .map((r) => r.value);

  return {
    days,
    profileId,
    totals: aggregateDirect(accounts),
    accounts,
    note: accounts.some((a) => a.error)
      ? "Algumas contas trouxeram 'error' — normalmente é permissão faltando, e a mensagem diz o que reautorizar."
      : undefined,
  };
}

// ---- Cloudinary remix + republish ----

function buildRemixTransform(o: { mirror: boolean; zoom: boolean; speed: boolean; color: boolean }): string {
  const geo: string[] = [];
  if (o.mirror) geo.push("a_hflip");
  if (o.zoom) geo.push("c_crop,w_0.92,h_0.92,g_center");
  const chain: string[] = [];
  if (geo.length) chain.push(geo.join(","));
  if (o.speed) chain.push("e_accelerate:8");
  if (o.color) chain.push("e_brightness:6,e_saturation:12");
  chain.push("q_auto");
  return chain.join("/");
}

function toDirectUrl(url: string): string {
  const m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([\w-]+)/) || url.match(/[?&]id=([\w-]+)/);
  if (m && url.includes("drive.google.com")) return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  return url;
}

async function toolRemixPublish(env: Env, args: Record<string, unknown>, origin: string): Promise<unknown> {
  const videoUrl = String(args.video_url ?? "").trim();
  if (!videoUrl) throw new Error("O campo 'video_url' é obrigatório (link do vídeo).");

  // create_post (below) is the only thing that makes a post trackable via
  // list_posts, and it only runs at the very end of this chain — so a
  // failure anywhere before it (Cloudinary upload, the burn_subtitles ffmpeg
  // job) used to just throw and vanish: no post record ever existed, so
  // nothing showed up in list_posts, not even as "failed". Recording the
  // attempt here means toolListPosts can surface it instead.
  try {
    const cloud = await getStoredKey(env, "cloudinary_cloud");
    const preset = await getStoredKey(env, "cloudinary_preset");
    if (!cloud || !preset) {
      throw new Error("Cloudinary não configurado. Defina Cloud name + Upload preset em Configurações no app.");
    }

    const opts = {
      mirror: args.mirror !== undefined ? Boolean(args.mirror) : true,
      zoom: args.zoom !== undefined ? Boolean(args.zoom) : true,
      speed: args.speed !== undefined ? Boolean(args.speed) : true,
      color: args.color !== undefined ? Boolean(args.color) : true,
    };

    // Upload the source video to Cloudinary (unsigned).
    const form = new FormData();
    form.append("file", toDirectUrl(videoUrl));
    form.append("upload_preset", preset);
    const upRes = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/video/upload`, { method: "POST", body: form });
    const upData = await upRes.json();
    if (!upRes.ok) throw new Error(`Cloudinary: ${upData.error?.message || upRes.status}`);
    const publicId = upData.public_id as string;

    const remixUrl = `https://res.cloudinary.com/${cloud}/video/upload/${buildRemixTransform(opts)}/${publicId}.mp4`;
    // Warm the derived asset so it's ready before publishing (or before the
    // video editor fetches it as the source for burned-in captions, below).
    await fetch(remixUrl).catch(() => {});

    // Optional burned-in subtitles — via the real ffmpeg editor (real karaoke
    // timing, see workers/video-editor), applied ON TOP of the cosmetic remix:
    // its URL is just another video source, so mirror/zoom/speed/color still
    // land in the final asset, captions burned in after.
    let subtitleInfo: { language: string; segments: number } | undefined;
    let finalUrl = remixUrl;
    if (args.burn_subtitles === true) {
      if (!env.PMIA_KV) throw new Error("KV não configurado neste servidor.");
      const openaiKey = await getStoredKey(env, "openai");
      const style = {
        fontSize: args.subtitle_font_size !== undefined ? Number(args.subtitle_font_size) : undefined,
        highlightColor: typeof args.subtitle_color === "string" ? args.subtitle_color : undefined,
        maxWords: args.subtitle_words_per_burst !== undefined ? Number(args.subtitle_words_per_burst) : undefined,
      };
      const editResult = await runVideoEditJobAndWait(
        { videoEditorUrl: env.VIDEO_EDITOR_URL || "", videoEditorSecret: env.VIDEO_EDITOR_SECRET || "", tenantId: env.PMIA_ACCOUNT_SCOPE, cloudinaryCloud: cloud, cloudinaryPreset: preset, openaiKey },
        env.PMIA_KV,
        origin,
        remixUrl,
        [{ type: "burn_captions", style }]
      );
      finalUrl = editResult.videoUrl;
      if (editResult.transcription) {
        subtitleInfo = { language: editResult.transcription.language, segments: editResult.transcription.segmentCount };
      }
    }

    // Publish via the existing create_post path (media_urls → video).
    const result = await toolCreatePost(env, {
      content: args.caption ?? "",
      platforms: args.platforms,
      account_ids: args.account_ids,
      media_urls: [finalUrl],
      scheduled_at: args.scheduled_at,
      timezone: args.timezone,
      publish_now: args.publish_now,
    });

    return { remixed_video_url: finalUrl, ...(subtitleInfo ? { subtitles: subtitleInfo } : {}), publish: result };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await recordRemixFailure(env.PMIA_KV, {
      id: crypto.randomUUID(),
      content: String(args.caption ?? ""),
      platforms: Array.isArray(args.platforms) ? args.platforms.map(String) : [],
      createdAt: new Date().toISOString(),
      error: message,
    }).catch(() => {});
    throw err;
  }
}

// ---- Direct Meta (Facebook/Instagram) Business Manager — separate from Zernio ----

function maskToken(token: string): string {
  if (!token || token.length <= 6) return "••••";
  return "••••••••" + token.slice(-4);
}

async function getMetaAccounts(env: Env): Promise<StoredMetaAccount[]> {
  return readList<StoredMetaAccount>(env.PMIA_KV, "meta_accounts");
}

async function toolListMetaAccounts(env: Env): Promise<unknown> {
  const allAccounts = await getMetaAccounts(env);
  const profileId = await resolveProfileId(env.PMIA_KV);
  const assignments = await loadAssignments(env.PMIA_KV);
  const accounts = filterAccountsByProfile(allAccounts, "meta", (a) => a.id, profileId, assignments);
  return {
    total: accounts.length,
    accounts: accounts.map((a) => ({
      id: a.id,
      label: a.label,
      pageId: a.pageId,
      igUserId: a.igUserId || null,
      pageAccessToken: maskToken(a.pageAccessToken),
    })),
  };
}

async function toolPublishMeta(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const accountId = String(args.account_id ?? "").trim();
  if (!accountId) throw new Error("O campo 'account_id' é obrigatório (use list_meta_accounts para ver as contas).");

  const accounts = await getMetaAccounts(env);
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta Meta não encontrada. Use list_meta_accounts para ver as contas disponíveis.");

  const targetsArg = Array.isArray(args.targets) ? args.targets.map(String) : ["facebook"];
  const targets = targetsArg.filter((t): t is "facebook" | "instagram" => t === "facebook" || t === "instagram");
  if (targets.length === 0) throw new Error("O campo 'targets' deve conter 'facebook' e/ou 'instagram'.");

  const mediaUrl = args.media_url ? String(args.media_url) : undefined;
  const mediaType = mediaUrl ? (detectMediaType(mediaUrl) as "image" | "video") : undefined;
  // Várias mídias: carrossel no feed, um card por mídia no Story.
  const mediaUrls = Array.isArray(args.media_urls)
    ? args.media_urls.map((u) => ({ url: String(u), type: detectMediaType(String(u)) as "image" | "video" }))
    : undefined;

  const postTypeArg = args.post_type ? String(args.post_type) : "feed";
  if (!["feed", "reel", "story"].includes(postTypeArg)) {
    throw new Error("O campo 'post_type' aceita 'feed', 'reel' ou 'story'.");
  }
  const postType = postTypeArg as MetaPostType;

  const { results, errors } = await publishToMetaTargets(
    {
      pageId: account.pageId,
      pageAccessToken: account.pageAccessToken,
      igUserId: account.igUserId,
      // Sem isto, uma conta cujo token do Instagram difere do da Página
      // falhava com "Invalid OAuth 2.0 Access Token" só pelo MCP — a UI já
      // mandava o campo, a ferramenta MCP é que o estava perdendo.
      igAccessToken: account.igAccessToken,
      message: args.message ? String(args.message) : undefined,
      mediaUrl,
      mediaType,
      mediaUrls,
      postType,
      scheduledAt: args.scheduled_at ? String(args.scheduled_at) : undefined,
      label: account.label,
    },
    targets
  );

  return { account: account.label, postType, results, errors: Object.keys(errors).length > 0 ? errors : undefined };
}

// ---- Direct YouTube — separate from Zernio ----

async function getYouTubeAccounts(env: Env): Promise<StoredYouTubeAccount[]> {
  return readList<StoredYouTubeAccount>(env.PMIA_KV, "youtube_accounts");
}

async function toolListYouTubeAccounts(env: Env): Promise<unknown> {
  const allAccounts = await getYouTubeAccounts(env);
  const profileId = await resolveProfileId(env.PMIA_KV);
  const assignments = await loadAssignments(env.PMIA_KV);
  const accounts = filterAccountsByProfile(allAccounts, "youtube", (a) => a.id, profileId, assignments);
  return {
    total: accounts.length,
    accounts: accounts.map((a) => ({ id: a.id, label: a.label, clientId: a.clientId })),
  };
}

async function toolPublishYouTube(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const accountId = String(args.account_id ?? "").trim();
  if (!accountId) throw new Error("O campo 'account_id' é obrigatório (use list_youtube_accounts para ver as contas).");
  const videoUrl = String(args.video_url ?? "").trim();
  if (!videoUrl) throw new Error("O campo 'video_url' é obrigatório.");
  const title = String(args.title ?? "").trim();
  if (!title) throw new Error("O campo 'title' é obrigatório.");

  const accounts = await getYouTubeAccounts(env);
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta do YouTube não encontrada. Use list_youtube_accounts para ver as contas disponíveis.");

  const apiAccount: YouTubeApiAccount = { clientId: account.clientId, clientSecret: account.clientSecret, refreshToken: account.refreshToken };
  const result = await publishToYouTube(apiAccount, {
    videoUrl,
    title,
    description: args.description ? String(args.description) : undefined,
    tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
    privacyStatus: args.privacy_status === "unlisted" || args.privacy_status === "private" ? args.privacy_status : "public",
    scheduledAt: args.scheduled_at ? String(args.scheduled_at) : undefined,
  });

  return { account: account.label, videoId: result.videoId, url: result.url };
}

async function toolDeleteYouTubeVideo(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const accountId = String(args.account_id ?? "").trim();
  if (!accountId) throw new Error("O campo 'account_id' é obrigatório (use list_youtube_accounts para ver as contas).");
  const videoId = String(args.video_id ?? "").trim();
  if (!videoId) throw new Error("O campo 'video_id' é obrigatório (o id do vídeo, não a URL — ex.: em .../watch?v=ABC123, o id é ABC123).");

  const accounts = await getYouTubeAccounts(env);
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta do YouTube não encontrada. Use list_youtube_accounts para ver as contas disponíveis.");

  const apiAccount: YouTubeApiAccount = { clientId: account.clientId, clientSecret: account.clientSecret, refreshToken: account.refreshToken };
  await deleteYouTubeVideo(apiAccount, videoId);
  return { account: account.label, videoId, deleted: true };
}

async function toolCommentYouTubeVideo(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const accountId = String(args.account_id ?? "").trim();
  if (!accountId) throw new Error("O campo 'account_id' é obrigatório (use list_youtube_accounts para ver as contas).");
  const videoId = String(args.video_id ?? "").trim();
  if (!videoId) throw new Error("O campo 'video_id' é obrigatório (o id do vídeo, não a URL).");
  const text = String(args.text ?? "").trim();
  if (!text) throw new Error("O campo 'text' é obrigatório.");

  const accounts = await getYouTubeAccounts(env);
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta do YouTube não encontrada. Use list_youtube_accounts para ver as contas disponíveis.");

  const apiAccount: YouTubeApiAccount = { clientId: account.clientId, clientSecret: account.clientSecret, refreshToken: account.refreshToken };
  const result = await commentOnYouTubeVideo(apiAccount, videoId, text);
  return {
    account: account.label,
    videoId,
    commentId: result.commentId,
    aviso: "Comentário publicado. Fixar (pin) não é possível pela API do YouTube — se quiser fixado, faça manualmente no YouTube Studio (Comentários → ⋮ → Fixar comentário).",
  };
}

async function toolGetYouTubeChannelInfo(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const accountId = String(args.account_id ?? "").trim();
  if (!accountId) throw new Error("O campo 'account_id' é obrigatório (use list_youtube_accounts para ver as contas).");

  const accounts = await getYouTubeAccounts(env);
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta do YouTube não encontrada. Use list_youtube_accounts para ver as contas disponíveis.");

  const apiAccount: YouTubeApiAccount = { clientId: account.clientId, clientSecret: account.clientSecret, refreshToken: account.refreshToken };
  const info = await getYouTubeChannelInfo(apiAccount);
  return { account: account.label, ...info };
}

async function toolUpdateYouTubeChannelBranding(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const accountId = String(args.account_id ?? "").trim();
  if (!accountId) throw new Error("O campo 'account_id' é obrigatório (use list_youtube_accounts para ver as contas).");

  const accounts = await getYouTubeAccounts(env);
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta do YouTube não encontrada. Use list_youtube_accounts para ver as contas disponíveis.");

  const apiAccount: YouTubeApiAccount = { clientId: account.clientId, clientSecret: account.clientSecret, refreshToken: account.refreshToken };
  const info = await updateYouTubeChannelBranding(apiAccount, {
    title: args.title !== undefined ? String(args.title) : undefined,
    description: args.description !== undefined ? String(args.description) : undefined,
    keywords: Array.isArray(args.keywords) ? args.keywords.map(String) : undefined,
  });
  return { account: account.label, updated: true, ...info };
}

// ---- Content Studio — artigos de review e artigos comuns nos sites do usuário ----
//
// As quatro ferramentas cobrem o ciclo inteiro sem passar pela tela: achar o
// produto, escrever, conferir e publicar. A separação entre create_article e
// publish_article é deliberada e não é burocracia — é a regra do §13 de que
// publicação só acontece por ação explícita. Um agente que escreve e publica
// no mesmo passo tira do dono a única chance de ler antes de o texto ir ao ar.

async function getWordPressSites(env: Env): Promise<WordPressSite[]> {
  return readList<WordPressSite>(env.PMIA_KV, "wordpress_sites");
}

async function toolListSites(env: Env): Promise<unknown> {
  const all = await getWordPressSites(env);
  const profileId = await resolveProfileId(env.PMIA_KV);
  const assignments = await loadAssignments(env.PMIA_KV);
  const sites = filterAccountsByProfile(all, "wordpress", (s) => s.id, profileId, assignments);
  // Nunca a senha, nem mascarada: credencial não sai em resposta de MCP.
  return {
    total: sites.length,
    sites: sites.map((s) => ({ id: s.id, label: s.label, url: s.baseUrl })),
  };
}

async function toolSearchProducts(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const query = String(args.query ?? "").trim();
  if (!query) throw new Error("O campo 'query' é obrigatório (o que procurar, ex.: 'fone bluetooth até 200 reais').");

  const key = await getStoredKey(env, "rapidapi");
  if (!key) {
    throw new Error(
      "Nenhuma chave de busca de produto configurada. Cadastre a chave do RapidAPI em Configurações — ou passe direto a URL do produto para create_article, que funciona sem chave.",
    );
  }
  const host = (await getStoredKey(env, "rapidapi_host")) || undefined;
  const { url, headers } = searchRequest({ key, host, country: "BR" }, query);
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`O provedor de dados respondeu ${res.status}.`);
  const products = parseSearchResults(await res.json());

  return {
    total: products.length,
    // priceLabel vem junto para escolher o produto, e o aviso existe para o
    // agente não copiá-lo para dentro do artigo.
    aviso: "Preço e imagem são referência do momento da consulta — NÃO devem ser escritos no artigo.",
    products: products.slice(0, 10).map((p) => ({
      asin: p.externalId,
      title: p.title,
      brand: p.brand,
      url: p.url,
      price_reference: p.priceLabel,
      rating: p.rating,
    })),
  };
}

/** A busca da Amazon como função — é ela que o resolvedor injeta. */
async function amazonSearchFor(env: Env): Promise<((query: string) => Promise<AmazonSearchHit[]>) | undefined> {
  const key = await getStoredKey(env, "rapidapi");
  if (!key) return undefined;
  const host = (await getStoredKey(env, "rapidapi_host")) || undefined;
  return async (query: string) => {
    const { url, headers } = searchRequest({ key, host, country: "BR" }, query);
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`O provedor de dados respondeu ${res.status}.`);
    return parseSearchResults(await res.json()).map((p) => ({
      title: p.title,
      url: p.url,
      brand: p.brand,
      imageUrl: p.imageUrl,
    }));
  };
}

/** A configuração de afiliado, montada das chaves guardadas. */
async function affiliateConfigFrom(env: Env): Promise<AffiliateConfig> {
  return {
    amazonTag: (await getStoredKey(env, "amazon_associate_tag")) || undefined,
    mlMattWord: (await getStoredKey(env, "ml_matt_word")) || undefined,
    mlMattTool: (await getStoredKey(env, "ml_matt_tool")) || undefined,
    mlAutoLink: (await getStoredKey(env, "ml_auto_link")) === "1",
    disclosure: (await getStoredKey(env, "affiliate_disclosure")) || undefined,
  };
}

async function tiktokAccountsFor(env: Env): Promise<TikTokAccount[]> {
  const all = await readList<TikTokAccount>(env.PMIA_KV, TIKTOK_KV_KEY);
  const profileId = await resolveProfileId(env.PMIA_KV);
  const assignments = await loadAssignments(env.PMIA_KV);
  return filterAccountsByProfile(all, "tiktok", (a) => a.id, profileId, assignments);
}

async function toolListTikTokAccounts(env: Env): Promise<unknown> {
  const accounts = await tiktokAccountsFor(env);
  // Nunca a chave nem o token: credencial não sai em resposta de MCP.
  return {
    total: accounts.length,
    accounts: accounts.map((a) => ({ id: a.id, name: a.displayName || a.label, open_id: a.openId })),
    aviso: TIKTOK_AUDIT_NOTICE,
  };
}

async function toolPublishTikTok(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare.");
  const accounts = await tiktokAccountsFor(env);
  const accountId = String(args.account_id ?? "").trim();
  const account = accountId ? accounts.find((a) => a.id === accountId) : accounts[0];
  if (!account) {
    throw new Error(
      "Nenhuma conta do TikTok conectada neste perfil. Conecte em TikTok Direto no app (list_tiktok_accounts mostra as disponíveis).",
    );
  }

  const videoUrl = String(args.video_url ?? "").trim();
  if (!videoUrl) throw new Error("O campo 'video_url' é obrigatório.");
  const title = String(args.title ?? "").trim();
  if (!title) throw new Error("O campo 'title' (a legenda) é obrigatório.");

  const accessToken = await tiktokAccessToken(env.PMIA_KV, account);

  let privacyOptions: TikTokPrivacy[] = [];
  try {
    privacyOptions = (await tiktokCreatorInfo(accessToken)).privacyOptions;
  } catch {
    // Sem a lista, buildPostInfo respeita a escolha e um erro do TikTok chega inteiro.
  }

  const { publishId, warnings } = await tiktokPublishVideo(
    accessToken,
    videoUrl,
    {
      title,
      privacy: typeof args.privacy === "string" ? (args.privacy as TikTokPrivacy) : undefined,
      disableComment: args.disable_comment === true,
      disableDuet: args.disable_duet === true,
      disableStitch: args.disable_stitch === true,
    },
    privacyOptions,
  );

  return {
    publish_id: publishId,
    account: account.displayName || account.label,
    avisos: warnings,
    aviso: TIKTOK_AUDIT_NOTICE,
    note: "O TikTok processa o vídeo depois do envio — use get_tiktok_publish_status para confirmar que entrou no ar.",
  };
}

async function toolTikTokPublishStatus(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare.");
  const publishId = String(args.publish_id ?? "").trim();
  if (!publishId) throw new Error("O campo 'publish_id' é obrigatório.");

  const accounts = await tiktokAccountsFor(env);
  const accountId = String(args.account_id ?? "").trim();
  const account = accountId ? accounts.find((a) => a.id === accountId) : accounts[0];
  if (!account) throw new Error("Nenhuma conta do TikTok conectada neste perfil.");

  const accessToken = await tiktokAccessToken(env.PMIA_KV, account);
  return tiktokPublishStatus(accessToken, publishId);
}

async function toolListAffiliateLinks(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const links = await loadAffiliateLinks(env.PMIA_KV, args.profile_id ? String(args.profile_id) : null);
  const query = String(args.query ?? "").trim();

  if (query) {
    const achado = findInCatalog(links, query);
    return {
      query,
      match: achado ? { ...achado.entry, affiliate_url: achado.entry.affiliateUrl } : null,
      // Sem os candidatos, "não encontrei" faria o agente cadastrar de novo um
      // produto que já existe com outro nome.
      candidates: achado ? [] : ambiguousMatches(links, query).map((c) => ({ id: c.id, name: c.name })),
      total: links.length,
    };
  }

  return {
    total: links.length,
    links: links.map((l) => ({
      id: l.id,
      name: l.name,
      aliases: l.aliases,
      marketplace: l.marketplace,
      product_url: l.productUrl,
      has_affiliate_url: !!l.affiliateUrl,
    })),
  };
}

async function toolSaveAffiliateLink(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare.");
  const link = await saveAffiliateLink(env.PMIA_KV, {
    id: args.id ? String(args.id) : undefined,
    name: String(args.name ?? ""),
    aliases: Array.isArray(args.aliases) ? args.aliases.map(String) : undefined,
    productUrl: String(args.product_url ?? ""),
    affiliateUrl: args.affiliate_url ? String(args.affiliate_url) : undefined,
    notes: args.notes ? String(args.notes) : undefined,
  });

  const aviso =
    link.marketplace === "mercadolivre" && !link.affiliateUrl
      ? `Cadastrado, mas SEM link de afiliado. O Mercado Livre não permite montar o link a partir da URL — gere-o na Central (${ML_PANEL_URL}) e salve de novo com affiliate_url, senão o review sai sem rastrear comissão.`
      : undefined;

  return { ok: true, id: link.id, name: link.name, marketplace: link.marketplace, aviso };
}

async function toolCreateArticle(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const mode: ContentMode =
    args.mode === "article" ? "article" : args.mode === "comparativo" ? "comparativo" : "review";
  const topic = String(args.topic ?? "").trim();
  if (!topic) throw new Error("O campo 'topic' é obrigatório (o produto, no modo review; o tema, no modo article/comparativo).");

  const comparedNames =
    mode === "comparativo"
      ? (Array.isArray(args.products) ? args.products.map(String).map((n) => n.trim()).filter(Boolean) : []).slice(0, 6)
      : [];
  if (mode === "comparativo" && comparedNames.length < 2) {
    throw new Error("O modo comparativo precisa de 'products' com pelo menos 2 nomes de produto.");
  }

  const experience: ExperienceType = args.experience === "hands_on" ? "hands_on" : "research";
  // O modelo do servidor sai das configurações do dono, com padrão barato: o
  // MCP não escolhe modelo caro sozinho (ver cf-shared/aiModels.ts).
  const modelo = resolveServerModel(await getStoredKey(env, "modelo_servidor"));
  const chaves = {
    openrouter: await getStoredKey(env, "openrouter"),
    openai: await getStoredKey(env, "openai"),
    model: modelo.model,
  };
  const avisos: string[] = [];
  // Modelo caro escolhido pelo dono: declarado na resposta, para o gasto extra
  // nunca ser silencioso.
  if (modelo.notice) avisos.push(modelo.notice);

  const sourceMaterial = args.source_material ? String(args.source_material) : undefined;

  // ── O link do produto, sem ninguém precisar abrir a Amazon nem o ML.
  //
  // Antes, review sem `product_url` saía sem CTA de afiliado. Com automação
  // rodando sozinha em vários sites não há quem abra painel e copie link, então
  // era o gargalo inteiro: ou passava a URL na mão, ou o artigo não monetizava.
  const monetizado = mode === "review" || mode === "comparativo";
  const affiliateConfig = monetizado ? await affiliateConfigFrom(env) : {};
  const resolvido =
    mode === "review"
      ? await resolveProductForReview({
          productName: topic,
          productUrl: String(args.product_url ?? "").trim() || undefined,
          affiliateUrl: args.affiliate_url ? String(args.affiliate_url) : undefined,
          catalog: await loadAffiliateLinks(env.PMIA_KV, args.profile_id ? String(args.profile_id) : null),
          config: affiliateConfig,
          searchAmazon: await amazonSearchFor(env),
        })
      : null;

  const productUrl = resolvido?.productUrl || "";
  if (resolvido?.problem) avisos.push(resolvido.problem);
  if (resolvido?.warning) avisos.push(resolvido.warning);

  // A ficha guardada no catálogo é fato verificado pelo próprio usuário — vale
  // mais do que o que o modelo lembra do produto.
  const fatosDoCatalogo = resolvido?.notes;

  // Cada produto do comparativo passa pela MESMA descoberta de link do review
  // individual: catálogo primeiro, busca depois. É o que faz cada linha da
  // tabela sair com o link certo em vez de mandar todo mundo para o mesmo item.
  const comparedLinks: Record<string, { ctaUrl?: string; ctaLabel?: string; imageUrl?: string }> = {};
  const comparedFacts: { name: string; notes?: string }[] = [];
  if (mode === "comparativo") {
    const catalogo = await loadAffiliateLinks(env.PMIA_KV, args.profile_id ? String(args.profile_id) : null);
    const buscar = await amazonSearchFor(env);
    const permiteFotoAmazon = (await getStoredKey(env, "amazon_scraped_images")) === "1";

    for (const nome of comparedNames) {
      const r = await resolveProductForReview({
        productName: nome,
        catalog: catalogo,
        config: affiliateConfig,
        searchAmazon: buscar,
      });
      comparedFacts.push({ name: nome, notes: r.notes });

      if (r.problem) {
        avisos.push(`"${nome}": ${r.problem}`);
      }
      const foto = decideProductImage(r.imageUrl, r.resolution?.marketplace ?? "outro", {
        allowScrapedAmazonImages: permiteFotoAmazon,
        imageFromOfficialSource: r.imageFromOfficialSource,
      });
      if (foto.warning) avisos.push(`"${nome}": ${foto.warning}`);

      comparedLinks[nome] = {
        // Link sem rastreio não vira botão: mandaria o leitor à loja sem pagar
        // comissão, que é o pior resultado possível num artigo monetizado.
        ctaUrl: r.resolution && !r.resolution.problem ? r.resolution.url : undefined,
        ctaLabel: r.resolution?.marketplace === "amazon" ? "Ver na Amazon" : "Ver preço",
        imageUrl: foto.url,
      };
    }
  }

  const brief = {
    mode,
    topic,
    keyword: args.keyword ? String(args.keyword) : undefined,
    audience: args.audience ? String(args.audience) : undefined,
    experience,
    sourceMaterial,
    product:
      mode === "review"
        ? {
            name: topic,
            // A ficha passada na chamada vence a do catálogo: quem passou está
            // dizendo algo específico para ESTE artigo.
            notes: args.product_facts ? String(args.product_facts) : fatosDoCatalogo,
            productUrl: productUrl || undefined,
          }
        : undefined,
    products: mode === "comparativo" ? comparedFacts.map((p) => ({ name: p.name, notes: p.notes })) : undefined,
  };

  const length = normalizeLength(args.length);
  const alvo = LENGTH_TARGETS[length];
  let content;

  if (length === "curto") {
    // Curto cabe numa chamada só — e uma chamada é mais rápida e mais barata.
    content = parseGeneratedContent(
      await generateServerText(chaves, buildContentPrompt(brief), maxTokensForWords(alvo)),
    );
  } else {
    // Roteiro primeiro, seções depois: é o que impede o corte no meio da frase
    // e a repetição entre seções.
    const budget = planSectionBudget(alvo);
    // Cada chamada recebe o orçamento do texto que ela escreve. O valor fixo
    // de 4.000 era o desperdício central: a folga não sobra, vira raciocínio
    // invisível cobrado como saída.
    const plan = parseOutline(
      await generateServerText(chaves, buildOutlinePrompt(brief, alvo, budget.count), OUTLINE_MAX_TOKENS),
      budget.wordsEach,
    );

    const partes = await writeSections(
      plan,
      async (i) =>
        cleanSectionHtml(
          await generateServerText(
            chaves,
            buildSectionPrompt(brief, plan, i),
            maxTokensForWords(plan.sections[i].targetWords),
          ),
        ),
      (heading, motivo) => avisos.push(`Seção "${heading}" não foi escrita: ${motivo}`),
    );
    if (partes.length === 0) throw new Error("Nenhuma seção foi escrita. Tente de novo ou troque o modelo.");

    content = {
      title: plan.title,
      metaTitle: plan.metaTitle,
      metaDescription: plan.metaDescription,
      slug: plan.slug || slugify(plan.title),
      quickAnswer: plan.quickAnswer,
      bodyHtml: partes.join("\n\n"),
      faq: plan.faq,
      tags: plan.tags,
      focusKeyword: plan.focusKeyword,
      keyTakeaways: plan.keyTakeaways,
      imagePrompt: plan.imagePrompt,
      imageAlt: plan.imageAlt,
      review: plan.review,
      comparison: plan.comparison,
    };
  }

  // Já resolvido lá em cima, junto com a descoberta do produto — resolver de
  // novo aqui reconsultaria o catálogo e poderia divergir do que foi usado.
  const disclosure = affiliateConfig.disclosure;
  const affiliate = resolvido?.resolution ?? null;

  // Vídeo: só link colado ou marcação de pendente. Geração automática não
  // acontece aqui de propósito — custa dinheiro por artigo e não pode ser
  // efeito colateral de pedir um texto.
  const videoUrl = String(args.video_url ?? "").trim();
  const videoEmbed = videoUrl ? buildVideoEmbed(videoUrl) : null;
  if (videoUrl && !videoEmbed) {
    throw new Error(`${VIDEO_URL_HELP} Recebi: ${videoUrl}`);
  }

  // ── Artigos relacionados: só existem se o site for conhecido agora.
  const siteId = String(args.site_id ?? "").trim();
  const site = siteId ? (await getWordPressSites(env)).find((s) => s.id === siteId) : undefined;

  let relatedHtml = "";
  let internos: { anchor: string; url: string }[] = [];
  if (site) {
    try {
      const candidatos = await searchPosts(site, content.focusKeyword || topic, 20);
      const relacionados = scoreRelated(
        candidatos.map((p) => ({ title: p.title, url: p.url })),
        { title: content.title, keyword: content.focusKeyword, tags: content.tags },
      ).slice(0, 4);
      relatedHtml = buildRelatedBlock(relacionados);
      // O link dentro do texto vale mais que o da lista no fim: ele tem
      // contexto em volta. A âncora é o título do outro artigo quando ele
      // aparece no corpo — nunca uma frase inventada.
      internos = relacionados.map((r) => ({ anchor: r.title, url: r.url }));
    } catch (e) {
      avisos.push(`Não consegui buscar artigos relacionados: ${e instanceof Error ? e.message : "erro"}`);
    }
  } else {
    avisos.push("Passe site_id para o artigo já sair com links internos e artigos relacionados do seu site.");
  }

  // ── Capa: gerada de graça pela Cloudflare quando há Cloudinary configurado.
  let featuredImageUrl = String(args.featured_image_url ?? "").trim();
  if (!featuredImageUrl && args.generate_image !== false && content.imagePrompt) {
    try {
      const cloud = await getStoredKey(env, "cloudinary_cloud");
      const preset = await getStoredKey(env, "cloudinary_preset");
      featuredImageUrl = await generateFreeImage(
        env.AI,
        { cloud: cloud || "", preset: preset || "" },
        { prompt: content.imagePrompt, aspectRatio: "16:9" },
      );
    } catch (e) {
      // Capa é melhoria: sem ela o artigo ainda vale. Mas o motivo precisa
      // aparecer, senão "saiu sem imagem" vira mistério de novo.
      avisos.push(`Capa não gerada: ${e instanceof Error ? e.message : "erro"}`);
    }
  }

  const bodyComLinks = internos.length > 0 ? injectContextualLinks(content.bodyHtml, internos) : content.bodyHtml;

  // Foto do produto: a política decide por loja. Imagem da Amazon vinda de
  // raspador é risco para a conta de Associado, então só passa quando o dono
  // ligou explicitamente — e mesmo assim o aviso vai junto na resposta.
  const fotoDecidida =
    mode === "review"
      ? decideProductImage(resolvido?.imageUrl, affiliate?.marketplace ?? "outro", {
          allowScrapedAmazonImages: (await getStoredKey(env, "amazon_scraped_images")) === "1",
          imageFromOfficialSource: resolvido?.imageFromOfficialSource,
        })
      : {};
  if (fotoDecidida.warning) avisos.push(fotoDecidida.warning);

  const assembled = assembleArticleHtml(
    { ...content, bodyHtml: bodyComLinks },
    {
      ctaUrl: affiliate?.url,
      ctaLabel: affiliate?.marketplace === "amazon" ? "Ver preço atual na Amazon" : "Ver no Mercado Livre",
      ctaProblem: affiliate?.problem,
      videoHtml: videoEmbed?.html,
      videoPending: args.video_pending === true,
      relatedHtml,
      jsonLd: buildArticleJsonLd({
        headline: content.title,
        description: content.metaDescription,
        imageUrl: featuredImageUrl || undefined,
        datePublished: new Date().toISOString(),
        siteName: site?.label,
        siteUrl: site?.baseUrl,
        keywords: content.tags,
        faq: content.faq,
        wordCount: countWords(content.bodyHtml),
      }),
      // Só no review: é o que habilita os dados estruturados de Review (a
      // estrela no resultado de busca). Num artigo comum não há produto nem
      // nota, e o schema não sai.
      productName: mode === "review" ? topic : undefined,
      productImageUrl: fotoDecidida.url,
      comparedLinks: mode === "comparativo" ? comparedLinks : undefined,
      publisher: site?.label,
    },
  );

  const comDisclosure = monetizado ? ensureDisclosure(assembled, disclosure) : assembled;

  // ── Política de link externo: sobrevive só o domínio que veio do material
  // de pesquisa, do produto ou do próprio site. URL que o modelo inventou
  // perde a âncora aqui, antes de virar uma fonte falsa publicada.
  const permitidos = hostsFromSources(
    args.source_material ? String(args.source_material) : undefined,
    productUrl,
    affiliate?.url,
  );
  const politica = applyLinkPolicy(comDisclosure, permitidos, site ? hostOf(site.baseUrl) : undefined);
  const html = politica.html;
  if (politica.removed.length > 0) {
    avisos.push(
      `Removi link para ${politica.removed.join(", ")}: domínio não estava no material fornecido, e link inventado é pior do que nenhum.`,
    );
  }

  const issues = runPreflight({
    mode,
    experience,
    title: content.title,
    html,
    // Sem site escolhido ainda: o bloqueio de site é do publish, não daqui.
    siteId: "pendente",
    affiliateProblem: affiliate?.problem,
    monetized: monetizado,
    metaDescription: content.metaDescription,
  });
  const quality = evaluateContentQuality({
    mode,
    experience,
    title: content.title,
    metaTitle: content.metaTitle,
    metaDescription: content.metaDescription,
    focusKeyword: content.focusKeyword,
    quickAnswer: content.quickAnswer,
    keyTakeaways: content.keyTakeaways,
    faq: content.faq,
    bodyHtml: content.bodyHtml,
    finalHtml: html,
    featuredImageUrl,
    imageAlt: content.imageAlt,
    sourceMaterial,
  });
  const qualityIssues = qualityAsPreflightIssues(quality);

  return {
    title: content.title,
    meta_title: content.metaTitle,
    meta_description: content.metaDescription,
    focus_keyword: content.focusKeyword,
    slug: content.slug,
    tags: content.tags,
    quick_answer: content.quickAnswer,
    key_takeaways: content.keyTakeaways,
    featured_image_url: featuredImageUrl || undefined,
    featured_image_alt: content.imageAlt || undefined,
    links_internos: internos.length,
    palavras: countWords(content.bodyHtml),
    tamanho: length,
    // O custo fica visível a cada artigo, em vez de só na fatura.
    custo: {
      modelo: modelo.model,
      chamadas_de_ia: length === "curto" ? 1 : 1 + planSectionBudget(alvo).count,
    },
    html,
    affiliate_url: affiliate?.url,
    affiliate_problem: affiliate?.problem,
    avisos,
    preflight: [...issues, ...qualityIssues],
    quality,
    // O agente precisa saber que ainda não publicou nada.
    proximo_passo:
      [...issues, ...qualityIssues].some((i) => i.level === "block")
        ? "Há bloqueios no preflight — corrija o html e chame publish_article com o texto corrigido."
        : "Revise o html e chame publish_article para enviar ao site (como rascunho por padrão).",
  };
}

async function toolPublishArticle(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const siteId = String(args.site_id ?? "").trim();
  if (!siteId) throw new Error("O campo 'site_id' é obrigatório (use list_sites para ver os sites).");
  const title = String(args.title ?? "").trim();
  if (!title) throw new Error("O campo 'title' é obrigatório.");
  const html = String(args.html ?? "").trim();
  if (!html) throw new Error("O campo 'html' é obrigatório (use o html devolvido por create_article).");

  const sites = await getWordPressSites(env);
  const site = sites.find((s) => s.id === siteId);
  if (!site) throw new Error("Site não encontrado. Use list_sites para ver os sites disponíveis.");

  const monetized = args.affiliate === true;
  const disclosure = (await getStoredKey(env, "affiliate_disclosure")) || undefined;
  const content = monetized ? ensureDisclosure(html, disclosure) : html;

  // O preflight roda de novo aqui, e não só no create_article: um agente pode
  // ter editado o html no meio do caminho, e as regras que ele protege
  // (divulgação, afirmação de teste) valem para o texto que vai ao ar.
  const quality = evaluateContentQuality({
    mode: monetized ? "review" : "article",
    experience: args.experience === "hands_on" ? "hands_on" : "research",
    title,
    metaTitle: args.meta_title ? String(args.meta_title) : undefined,
    metaDescription: args.excerpt ? String(args.excerpt) : undefined,
    focusKeyword: args.focus_keyword ? String(args.focus_keyword) : undefined,
    bodyHtml: content,
    finalHtml: content,
    featuredImageUrl: args.featured_image_url ? String(args.featured_image_url) : undefined,
  });
  const qualityIssues = qualityAsPreflightIssues(quality);
  const issues = [
    ...runPreflight({
    mode: monetized ? "review" : "article",
    experience: args.experience === "hands_on" ? "hands_on" : "research",
    title,
    html: content,
    siteId,
    monetized,
    metaDescription: args.excerpt ? String(args.excerpt) : undefined,
  }),
    ...qualityIssues,
  ];
  const blockers = issues.filter((i) => i.level === "block");
  if (blockers.length > 0) {
    throw new Error(`Publicação bloqueada pelo preflight:\n${blockers.map((b) => `• ${b.message}`).join("\n")}`);
  }

  // Rascunho é o padrão, e publicar direto exige pedir: artigo escrito por IA
  // precisa de uma leitura humana antes de virar a cara do site.
  const agendadoPara = String(args.scheduled_at ?? "").trim();
  let status: WpPostStatus = args.status === "publish" ? "publish" : args.status === "future" ? "future" : "draft";
  let dateGmt: string | undefined;

  if (agendadoPara || status === "future") {
    if (!agendadoPara) throw new Error("Para agendar, informe scheduled_at (data e hora em ISO 8601).");
    const quando = new Date(agendadoPara);
    if (Number.isNaN(quando.getTime())) throw new Error(`Data de agendamento inválida: ${agendadoPara}`);
    // Um minuto de folga: agendar para "daqui a 3 segundos" vira publicação
    // imediata no WordPress e a pessoa perde a revisão que queria.
    if (quando.getTime() < Date.now() + 60_000) {
      throw new Error("Agende com pelo menos um minuto de antecedência — antes disso o WordPress publica na hora.");
    }
    status = "future";
    // O WordPress espera a data em UTC e SEM o sufixo de milissegundos.
    dateGmt = quando.toISOString().replace(/\.\d{3}Z$/, "");
  }

  let categoryIds: number[] | undefined;
  let tagIds: number[] | undefined;
  const warnings: string[] = [];
  try {
    if (Array.isArray(args.categories) && args.categories.length > 0) {
      categoryIds = await resolveTermIds(site, "categories", args.categories.map(String));
    }
    if (Array.isArray(args.tags) && args.tags.length > 0) {
      tagIds = await resolveTermIds(site, "tags", args.tags.map(String));
    }
  } catch (e) {
    warnings.push(`Categorias/tags não aplicadas: ${e instanceof Error ? e.message : "erro"}`);
  }

  // Imagem destacada: é a miniatura no Google Discover, no compartilhamento e
  // na página inicial do site. Sem ela o artigo sai com um espaço cinza.
  let featuredMediaId: number | undefined;
  const featuredImageUrl = String(args.featured_image_url ?? "").trim();
  if (featuredImageUrl) {
    try {
      featuredMediaId = await uploadFeaturedImage(site, featuredImageUrl, `${args.slug || "capa"}.jpg`);
    } catch (e) {
      warnings.push(`Capa não enviada: ${e instanceof Error ? e.message : "erro"}`);
    }
  } else {
    warnings.push("Publicado SEM imagem destacada — passe featured_image_url (o create_article devolve uma).");
  }

  const seoMeta = buildSeoMeta({
    metaTitle: args.meta_title ? String(args.meta_title) : undefined,
    metaDescription: args.excerpt ? String(args.excerpt) : undefined,
    focusKeyword: args.focus_keyword ? String(args.focus_keyword) : undefined,
  });

  const post = await createPost(site, {
    title,
    content,
    status,
    excerpt: args.excerpt ? String(args.excerpt) : undefined,
    slug: args.slug ? String(args.slug) : undefined,
    categoryIds,
    tagIds,
    featuredMediaId,
    meta: seoMeta,
    dateGmt,
  });

  // Conferir em vez de supor: as duas perdas silenciosas desta integração são
  // meta descartada por não estar registrada no REST e <script> apagado pelo
  // kses. As duas devolvem 201 como se tivesse dado certo.
  let rankMathSnippet: string | undefined;
  const faltando = rankMathMetaMissing(seoMeta, post.meta);
  if (faltando.length > 0) {
    warnings.push(`${REGISTER_META_HELP} Campos perdidos: ${faltando.join(", ")}.`);
    rankMathSnippet = REGISTER_META_SNIPPET;
  }
  if (hasJsonLd(content) && post.contentRaw && !hasJsonLd(post.contentRaw)) {
    warnings.push(JSONLD_STRIPPED_HELP);
  }

  // IndexNow avisa Bing/Yandex na hora — só faz sentido para o que já está no
  // ar, e nunca deve derrubar a publicação: se o conector não estiver
  // instalado ou o IndexNow estiver fora do ar, isso vira aviso, não erro.
  let indexnow: string | undefined;
  if (status === "publish") {
    try {
      const result = await pingIndexNow(site, [post.link]);
      indexnow = result.submitted ? "enviado" : `resposta ${result.status}`;
    } catch (e) {
      indexnow = "não enviado";
      warnings.push(`IndexNow não enviado: ${e instanceof Error ? e.message : "erro"}`);
    }
  }

  // Vai para o mesmo histórico da tela do Content Studio: sem isto, o artigo
  // publicado pelo MCP (as rotinas diárias) não aparecia em lugar nenhum do
  // app para ser divulgado depois.
  await recordHistory(env.PMIA_KV, "wordpress_post_history", {
    id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    siteId: site.id,
    siteLabel: site.label,
    title,
    postId: post.id,
    url: post.link,
    status: post.status,
    excerpt: args.excerpt ? String(args.excerpt).slice(0, 400) : undefined,
    imageUrl: featuredImageUrl || undefined,
    origem: "mcp",
    createdAt: new Date().toISOString(),
  });

  return {
    site: site.label,
    post_id: post.id,
    url: post.link,
    status: post.status,
    agendado_para: dateGmt ? `${dateGmt}Z` : undefined,
    imagem_destacada: featuredMediaId ? "aplicada" : "ausente",
    seo_aplicado: Object.keys(seoMeta).length > 0 && faltando.length === 0,
    dados_estruturados: hasJsonLd(post.contentRaw || content),
    rank_math_snippet: rankMathSnippet,
    indexnow,
    warnings,
    avisos_preflight: issues.filter((i) => i.level === "warn").map((i) => i.message),
    quality,
  };
}

// ---- Gestão de site WordPress já publicado — editar post, plugins, SEO, robots.txt ----
//
// create_article/publish_article cobrem só a criação (rascunho por padrão,
// §13). Isto é o que faltava para "acesso total": mexer no que já está no ar.
// Diferente da separação create/publish, aqui não há um passo de rascunho —
// quem chama update_wordpress_post está pedindo a edição direta de um post
// já publicado, e o pedido explícito É a revisão humana.

async function resolveWordPressSite(env: Env, siteId: string): Promise<WordPressSite> {
  const trimmed = siteId.trim();
  if (!trimmed) throw new Error("O campo 'site_id' é obrigatório (use list_sites para ver os sites).");
  const sites = await getWordPressSites(env);
  const site = sites.find((s) => s.id === trimmed);
  if (!site) throw new Error("Site não encontrado. Use list_sites para ver os sites disponíveis.");
  return site;
}

async function toolListWordPressPosts(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const posts = await listPosts(site, {
    search: args.search ? String(args.search) : undefined,
    status: args.status ? String(args.status) : undefined,
    perPage: args.per_page ? Number(args.per_page) : undefined,
    page: args.page ? Number(args.page) : undefined,
  });
  return { site: site.label, total: posts.length, posts };
}

async function toolGetWordPressPost(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const postId = Number(args.post_id ?? 0);
  if (!postId) throw new Error("O campo 'post_id' é obrigatório (use list_wordpress_posts para ver os IDs).");
  const post = await getPost(site, postId);
  return { site: site.label, ...post };
}

async function toolUpdateWordPressPost(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const postId = Number(args.post_id ?? 0);
  if (!postId) throw new Error("O campo 'post_id' é obrigatório (use list_wordpress_posts para ver os IDs).");

  let categoryIds: number[] | undefined;
  if (Array.isArray(args.categories) && args.categories.length > 0) {
    categoryIds = await resolveTermIds(site, "categories", args.categories.map(String));
  }
  let tagIds: number[] | undefined;
  if (Array.isArray(args.tags) && args.tags.length > 0) {
    tagIds = await resolveTermIds(site, "tags", args.tags.map(String));
  }

  const status = args.status ? String(args.status) : undefined;
  const validStatus: WpPostStatus[] = ["publish", "draft", "future", "pending", "private"];
  if (status && !validStatus.includes(status as WpPostStatus)) {
    throw new Error(`status inválido. Use um de: ${validStatus.join(", ")}.`);
  }
  if (status === "future" && !args.scheduled_at) {
    throw new Error("Para reagendar (status='future'), informe scheduled_at.");
  }

  const updated = await updatePost(site, postId, {
    title: args.title ? String(args.title) : undefined,
    content: args.content ? String(args.content) : undefined,
    excerpt: args.excerpt ? String(args.excerpt) : undefined,
    slug: args.slug ? String(args.slug) : undefined,
    status: status as WpPostStatus | undefined,
    dateGmt: args.scheduled_at ? new Date(String(args.scheduled_at)).toISOString().replace(/\.\d{3}Z$/, "") : undefined,
    categoryIds,
    tagIds,
  });

  return { site: site.label, id: updated.id, status: updated.status, url: updated.link };
}

async function toolDeleteWordPressPost(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const postId = Number(args.post_id ?? 0);
  if (!postId) throw new Error("O campo 'post_id' é obrigatório (use list_wordpress_posts para ver os IDs).");
  const result = await deletePost(site, postId, Boolean(args.force));
  return { site: site.label, id: postId, deleted: result.deleted };
}

async function toolListWordPressPlugins(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const plugins = await listPlugins(site);
  return { site: site.label, total: plugins.length, plugins };
}

async function toolInstallWordPressPlugin(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const slug = String(args.slug ?? "").trim();
  if (!slug) throw new Error("O campo 'slug' é obrigatório.");
  const plugin = await installPlugin(site, slug);
  return { site: site.label, ...plugin };
}

async function toolSetWordPressPluginStatus(env: Env, args: Record<string, unknown>, status: "active" | "inactive"): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const pluginFile = String(args.plugin ?? "").trim();
  if (!pluginFile) throw new Error("O campo 'plugin' é obrigatório (formato pasta/arquivo.php, via list_wordpress_plugins).");
  const plugin = await setPluginStatus(site, pluginFile, status);
  return { site: site.label, ...plugin };
}

async function toolUpdateWordPressSeo(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const postId = Number(args.post_id ?? 0);
  if (!postId) throw new Error("O campo 'post_id' é obrigatório.");

  const seoMeta = buildSeoMeta({
    metaTitle: args.title ? String(args.title) : undefined,
    metaDescription: args.description ? String(args.description) : undefined,
    focusKeyword: args.focus_keyword ? String(args.focus_keyword) : undefined,
    canonicalUrl: args.canonical_url ? String(args.canonical_url) : undefined,
  });
  if (Object.keys(seoMeta).length === 0) throw new Error("Informe ao menos um campo de SEO para atualizar.");

  const updated = await updatePost(site, postId, { meta: seoMeta });

  const faltando = rankMathMetaMissing(seoMeta, updated.meta);
  const warnings: string[] = [];
  let rankMathSnippet: string | undefined;
  if (faltando.length > 0) {
    warnings.push(`${REGISTER_META_HELP} Campos perdidos: ${faltando.join(", ")}.`);
    rankMathSnippet = REGISTER_META_SNIPPET;
  }

  return {
    site: site.label,
    id: updated.id,
    url: updated.link,
    seo_aplicado: Object.values(RANK_MATH_KEYS).some((k) => Boolean(seoMeta[k])) && faltando.length === 0,
    warnings,
    rank_math_snippet: rankMathSnippet,
  };
}

async function toolGetWordPressRobotsTxt(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const result = await getRobotsTxt(site);
  return { site: site.label, ...result };
}

async function toolUpdateWordPressRobotsTxt(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const content = String(args.content ?? "");
  if (!content.trim()) throw new Error("O campo 'content' é obrigatório.");
  const result = await updateRobotsTxt(site, content);
  return { site: site.label, ...result };
}

async function toolGetWordPressRankMathOptions(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const result = await getRankMathOptions(site);
  return { site: site.label, ...result };
}

async function toolUpdateWordPressRankMathOptions(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const titles = args.titles && typeof args.titles === "object" ? (args.titles as Record<string, unknown>) : undefined;
  const general = args.general && typeof args.general === "object" ? (args.general as Record<string, unknown>) : undefined;
  const sitemap = args.sitemap && typeof args.sitemap === "object" ? (args.sitemap as Record<string, unknown>) : undefined;
  if (!titles && !general && !sitemap) throw new Error("Informe 'titles', 'general' e/ou 'sitemap' com os campos a gravar.");
  const result = await updateRankMathOptions(site, { titles, general, sitemap });
  return { site: site.label, ...result };
}

async function toolGetWordPressPluginOptions(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const names = Array.isArray(args.names) ? args.names.map(String).filter(Boolean) : [];
  if (names.length === 0) throw new Error("Informe 'names' com o(s) nome(s) exato(s) da option a ler (ex.: nome salvo pelo plugin no wp_options).");
  const result = await getPluginOptions(site, names);
  return { site: site.label, options: result };
}

async function toolUpdateWordPressPluginOptions(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const options = args.options && typeof args.options === "object" ? (args.options as Record<string, unknown>) : undefined;
  if (!options || Object.keys(options).length === 0) throw new Error("Informe 'options' como um objeto { nome_da_option: valor }.");
  const merge = args.merge === undefined ? true : Boolean(args.merge);
  const result = await updatePluginOptions(site, options, merge);
  return { site: site.label, options: result };
}

async function toolPingIndexNow(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const urls = Array.isArray(args.urls) ? args.urls.map(String).filter(Boolean) : [];
  if (urls.length === 0) throw new Error("Informe 'urls' com pelo menos um endereço já publicado no site.");
  const result = await pingIndexNow(site, urls);
  return { site: site.label, urls_enviadas: urls.length, ...result };
}

async function toolListWordPressPages(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const pages = await listPages(site, String(args.search ?? ""));
  return { site: site.label, total: pages.length, pages };
}

async function toolCreateWordPressPage(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const title = String(args.title ?? "").trim();
  if (!title) throw new Error("O campo 'title' é obrigatório.");
  const content = String(args.html ?? "").trim();
  if (!content) throw new Error("O campo 'html' é obrigatório.");
  const status: WpPostStatus = args.status === "publish" ? "publish" : "draft";
  const page = await createPage(site, { title, content, status, slug: args.slug ? String(args.slug) : undefined });
  return { site: site.label, page_id: page.id, url: page.link, status: page.status };
}

async function toolGetWordPressPage(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const id = Number(args.page_id);
  if (!id) throw new Error("O campo 'page_id' é obrigatório (use list_wordpress_pages).");
  const page = await getPage(site, id);
  return { site: site.label, ...page };
}

async function toolUpdateWordPressPage(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const id = Number(args.page_id);
  if (!id) throw new Error("O campo 'page_id' é obrigatório (use list_wordpress_pages).");
  const page = await updatePage(site, id, {
    title: args.title !== undefined ? String(args.title) : undefined,
    content: args.html !== undefined ? String(args.html) : undefined,
    slug: args.slug !== undefined ? String(args.slug) : undefined,
    status: args.status === "publish" ? "publish" : args.status === "draft" ? "draft" : undefined,
  });
  return { site: site.label, page_id: page.id, url: page.link, status: page.status };
}

async function toolDeleteWordPressPage(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const id = Number(args.page_id);
  if (!id) throw new Error("O campo 'page_id' é obrigatório (use list_wordpress_pages).");
  const force = args.force === true;
  const result = await deletePage(site, id, force);
  return { site: site.label, ...result };
}

// ---- Identidade visual, categorias, menus e rodapé — a parte de "configurar
// o tema" que faltava além de posts/páginas/SEO. Favicon e categorias usam
// só a REST core do WordPress; menu/localização/widget de rodapé passam
// pelo conector (theme_mods e plugin-options) quando o core não tem
// endpoint de escrita nativo.

async function toolSetWordPressFavicon(env: Env, args: Record<string, unknown>, origin: string): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const imageUrl = String(args.image_url ?? "").trim();
  if (!imageUrl) throw new Error("O campo 'image_url' é obrigatório — gere/hospede a imagem antes (generate_image ou upload_media) e passe a URL aqui.");
  const mediaId = await uploadFeaturedImage(site, imageUrl, "favicon.png");
  const result = await setSiteIcon(site, mediaId);
  return { site: site.label, media_id: mediaId, site_icon: result.siteIcon, aviso: "O favicon do navegador costuma ficar em cache — force um refresh (Ctrl+Shift+R) para ver a troca." };
}

async function toolListWordPressCategories(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const categories = await listCategories(site, String(args.search ?? ""));
  return { site: site.label, total: categories.length, categories };
}

async function toolCreateWordPressCategory(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const category = await createCategory(site, {
    name: String(args.name ?? ""),
    slug: args.slug ? String(args.slug) : undefined,
    parentId: args.parent_id ? Number(args.parent_id) : undefined,
    description: args.description ? String(args.description) : undefined,
  });
  return { site: site.label, ...category };
}

async function toolListWordPressMenus(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const menus = await listMenus(site);
  return { site: site.label, total: menus.length, menus };
}

async function toolCreateWordPressMenu(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const menu = await createMenu(site, String(args.name ?? ""));
  return { site: site.label, ...menu };
}

async function toolListWordPressMenuItems(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const menuId = Number(args.menu_id ?? 0);
  if (!menuId) throw new Error("O campo 'menu_id' é obrigatório (use list_wordpress_menus).");
  const items = await listMenuItems(site, menuId);
  return { site: site.label, menu_id: menuId, total: items.length, items };
}

const MENU_ITEM_TYPES = ["custom", "post_type", "taxonomy"] as const;

async function toolAddWordPressMenuItem(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const menuId = Number(args.menu_id ?? 0);
  if (!menuId) throw new Error("O campo 'menu_id' é obrigatório (use list_wordpress_menus).");
  const type = args.type ? String(args.type) : "custom";
  if (!MENU_ITEM_TYPES.includes(type as (typeof MENU_ITEM_TYPES)[number])) {
    throw new Error(`type inválido. Use um de: ${MENU_ITEM_TYPES.join(", ")}.`);
  }

  const input: MenuItemInput = {
    menuId,
    title: String(args.title ?? ""),
    type: type as MenuItemInput["type"],
    url: args.url ? String(args.url) : undefined,
    object: args.object ? String(args.object) : undefined,
    objectId: args.object_id ? Number(args.object_id) : undefined,
    parentId: args.parent_id ? Number(args.parent_id) : undefined,
    order: args.order !== undefined ? Number(args.order) : undefined,
  };
  const item = await createMenuItem(site, input);
  return { site: site.label, ...item };
}

async function toolListWordPressMenuLocations(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const locations = await listMenuLocations(site);
  return { site: site.label, locations };
}

async function toolSetWordPressMenuLocation(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const menuId = Number(args.menu_id ?? 0);
  if (!menuId) throw new Error("O campo 'menu_id' é obrigatório (use list_wordpress_menus).");
  const location = String(args.location ?? "").trim();
  if (!location) throw new Error("O campo 'location' é obrigatório (use list_wordpress_menu_locations para ver os nomes aceitos pelo tema).");
  const result = await setMenuLocation(site, location, menuId);
  return { site: site.label, ...result };
}

async function toolListWordPressSidebars(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const sidebars = await listSidebars(site);
  return {
    site: site.label,
    total: sidebars.length,
    sidebars,
    aviso: sidebars.length === 0 ? "Este tema não tem sidebar/área de widgets clássica registrada (comum em temas de bloco/FSE) — o rodapé dele fica num template part, fora do que esta ferramenta cobre." : undefined,
  };
}

async function toolAddWordPressFooterWidget(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const sidebarId = String(args.sidebar_id ?? "").trim();
  if (!sidebarId) throw new Error("O campo 'sidebar_id' é obrigatório (use list_wordpress_sidebars).");
  const html = String(args.html ?? "");
  const result = await addBlockWidget(site, sidebarId, html);
  return { site: site.label, ...result };
}

async function toolListThemeFiles(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const types = Array.isArray(args.types) ? args.types.map(String).filter(Boolean) : undefined;
  const files = await listThemeFiles(site, types);
  return { site: site.label, total: files.length, files };
}

async function toolGetThemeFile(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const path = String(args.path ?? "").trim();
  if (!path) throw new Error("O campo 'path' é obrigatório (use list_theme_files para ver os caminhos).");
  const file = await getThemeFile(site, path);
  return { site: site.label, ...file };
}

async function toolUpdateThemeFile(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const site = await resolveWordPressSite(env, String(args.site_id ?? ""));
  const path = String(args.path ?? "").trim();
  if (!path) throw new Error("O campo 'path' é obrigatório (use list_theme_files para ver os caminhos).");
  const content = args.content !== undefined ? String(args.content) : undefined;
  if (content === undefined) throw new Error("O campo 'content' é obrigatório — o conteúdo NOVO e COMPLETO do arquivo (não é um diff).");
  const result = await updateThemeFile(site, path, content);
  const isPhp = path.toLowerCase().endsWith(".php");
  return {
    site: site.label,
    ...result,
    aviso:
      isPhp && !result.syntaxChecked
        ? "Não foi possível checar a sintaxe PHP antes de gravar nesta hospedagem (shell_exec desativado) — confira o site depois de salvar."
        : undefined,
  };
}

// ---- Direct LinkedIn — separate from Zernio ----

async function getLinkedInAccounts(env: Env): Promise<StoredLinkedInAccount[]> {
  return readList<StoredLinkedInAccount>(env.PMIA_KV, "linkedin_accounts");
}

async function toolListLinkedInAccounts(env: Env): Promise<unknown> {
  const allAccounts = await getLinkedInAccounts(env);
  const profileId = await resolveProfileId(env.PMIA_KV);
  const assignments = await loadAssignments(env.PMIA_KV);
  const accounts = filterAccountsByProfile(allAccounts, "linkedin", (a) => a.id, profileId, assignments);
  return {
    total: accounts.length,
    accounts: accounts.map((a) => ({ id: a.id, label: a.label, authorUrn: a.authorUrn })),
  };
}

async function toolPublishLinkedIn(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const accountId = String(args.account_id ?? "").trim();
  if (!accountId) throw new Error("O campo 'account_id' é obrigatório (use list_linkedin_accounts para ver as contas).");

  const accounts = await getLinkedInAccounts(env);
  const account = accounts.find((a) => a.id === accountId);
  if (!account) throw new Error("Conta do LinkedIn não encontrada. Use list_linkedin_accounts para ver as contas disponíveis.");

  const mediaUrl = args.media_url ? String(args.media_url) : undefined;
  const result = await publishToLinkedIn({
    accessToken: account.accessToken,
    authorUrn: account.authorUrn,
    message: args.message ? String(args.message) : "",
    mediaUrl,
    mediaType: mediaUrl ? "image" : undefined,
  });

  return { account: account.label, postId: result.id };
}

// ---- Carousel generation (MarkupGo) — same template system as the app's Criar Post page ----

interface CarouselSlideArg {
  title?: unknown;
  body?: unknown;
  type?: unknown;
  image_url?: unknown;
}

async function toolGenerateCarousel(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const markupgoKey = await getStoredKey(env, "markupgo");
  if (!markupgoKey) throw new Error("MarkupGo não configurado. Defina a chave em Configurações no app.");

  const rawSlides = Array.isArray(args.slides) ? (args.slides as CarouselSlideArg[]) : [];
  if (rawSlides.length === 0) throw new Error("O campo 'slides' é obrigatório: uma lista de { title, body? } (mínimo 1 item).");

  const templateId = typeof args.template === "string" ? args.template : DESIGN_ENGINE_ID;
  const useDesignSystem = templateId === DESIGN_ENGINE_ID;
  const useHighlight = templateId === HIGHLIGHT_ENGINE_ID;
  const useHostedTemplates = templateId === MARKUPGO_ENGINE_ID;
  const template =
    useDesignSystem || useHighlight || useHostedTemplates ? undefined : getCarouselTemplate(templateId);
  if (!useDesignSystem && !useHighlight && !useHostedTemplates && !template) {
    throw new Error(
      `Template desconhecido: "${templateId}". Opções: ${[DESIGN_ENGINE_ID, HIGHLIGHT_ENGINE_ID, ...CAROUSEL_TEMPLATES.map((t) => t.id), MARKUPGO_ENGINE_ID].join(", ")}`,
    );
  }
  const themeArg = typeof args.theme === "string" ? args.theme : undefined;
  const designThemeId = useDesignSystem ? themeArg : undefined;
  const highlightThemeId = useHighlight ? themeArg : undefined;
  if (useDesignSystem && themeArg && !DESIGN_THEMES.some((t) => t.id === themeArg)) {
    throw new Error(`Tema desconhecido: "${themeArg}". Opções: ${DESIGN_THEMES.map((t) => t.id).join(", ")}`);
  }
  if (useHighlight && themeArg && !HIGHLIGHT_THEMES.some((t) => t.id === themeArg)) {
    throw new Error(`Tema desconhecido: "${themeArg}". Opções: ${HIGHLIGHT_THEMES.map((t) => t.id).join(", ")}`);
  }
  const brand = typeof args.brand === "string" ? args.brand : undefined;

  // Templates hospedados: o que estiver salvo em Configurações vence os padrões.
  const hostedIds = useHostedTemplates
    ? resolveTemplateIds({
        cover: await getStoredKey(env, MARKUPGO_TEMPLATE_KEY_NAMES.cover),
        content: await getStoredKey(env, MARKUPGO_TEMPLATE_KEY_NAMES.content),
        cta: await getStoredKey(env, MARKUPGO_TEMPLATE_KEY_NAMES.cta),
      })
    : null;
  const contextExtra =
    args.context && typeof args.context === "object" && !Array.isArray(args.context)
      ? (args.context as Record<string, unknown>)
      : undefined;
  const sharedImages = Array.isArray(args.image_urls)
    ? (args.image_urls as unknown[]).filter((u): u is string => typeof u === "string" && !!u.trim())
    : [];

  const accentColor = typeof args.accent_color === "string" ? args.accent_color : "#00c8ff";
  const logoUrl = typeof args.logo_url === "string" ? args.logo_url : undefined;
  const ctaText = typeof args.cta_text === "string" ? args.cta_text : undefined;
  const width = Number(args.width) || 1080;
  const height = Number(args.height) || 1080;
  const total = rawSlides.length;

  const slideUrls: string[] = [];
  for (let i = 0; i < rawSlides.length; i++) {
    const raw = rawSlides[i];
    const title = String(raw?.title ?? "").trim();
    if (!title) throw new Error(`O slide ${i + 1} precisa de um 'title'.`);
    const body = raw?.body ? String(raw.body) : undefined;
    const explicitType = raw?.type === "cover" || raw?.type === "cta" || raw?.type === "content" ? raw.type : undefined;
    const type = explicitType || inferSlideKind(i, total);

    const options: SlideRenderOptions = {
      type,
      title,
      body,
      slideNumber: i + 1,
      totalSlides: total,
      accentColor,
      logoUrl,
      ctaText,
    };

    const slideImage =
      (typeof raw?.image_url === "string" && raw.image_url) ||
      (sharedImages.length > 0 ? sharedImages[i % sharedImages.length] : undefined);

    if (useHighlight) {
      // 4:5 é o formato da família didática; width/height do argumento não se
      // aplicam porque a arte é desenhada para essa proporção.
      const split = type === "content" ? splitTakeaway(body) : { body };
      const html = buildHighlightSlide({
        type,
        title,
        body: split.body,
        slideNumber: i + 1,
        totalSlides: total,
        imageUrl: slideImage || undefined,
        ctaText: type === "cta" ? ctaText : split.takeaway,
        brand,
        themeId: highlightThemeId,
      });
      slideUrls.push(await renderMarkupGoImage(markupgoKey, html, 1080, 1350));
    } else if (useDesignSystem) {
      const html = buildDesignSlide({
        type,
        title,
        body,
        slideNumber: i + 1,
        totalSlides: total,
        imageUrl: slideImage || undefined,
        ctaText,
        brand,
        themeId: designThemeId,
      });
      slideUrls.push(await renderMarkupGoImage(markupgoKey, html, width, height));
    } else if (hostedIds) {
      // Sem width/height: o tamanho é o do template desenhado no MarkupGo.
      //
      // A imagem do slide vem de image_url, ou da lista image_urls pela
      // posição (ciclando). Sem nenhuma delas o template renderiza a foto de
      // exemplo do desenho, que não tem relação com o post.
      const url = await renderMarkupGoTemplate(
        markupgoKey,
        hostedIds[type],
        buildTemplateContext({ ...options, imageUrl: slideImage || undefined, extra: contextExtra }),
      );
      slideUrls.push(url);
    } else {
      const html = template!.buildSlideHtml(options);
      const url = await renderMarkupGoImage(markupgoKey, html, width, height);
      slideUrls.push(url);
    }
  }

  return {
    template: useDesignSystem
      ? DESIGN_ENGINE_ID
      : useHighlight
        ? HIGHLIGHT_ENGINE_ID
        : useHostedTemplates
          ? MARKUPGO_ENGINE_ID
          : template!.id,
    ...(useDesignSystem ? { theme: designThemeId || DESIGN_THEMES[0].id } : {}),
    ...(useHighlight ? { theme: highlightThemeId || HIGHLIGHT_THEMES[0].id, size: "1080x1350" } : {}),
    ...(hostedIds ? { templateIds: hostedIds } : {}),
    totalSlides: slideUrls.length,
    slideUrls,
    note: "Use create_post com media_urls=slideUrls para publicar como carrossel (Instagram/Facebook).",
  };
}

async function toolGenerateSocialCard(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const markupgoKey = await getStoredKey(env, "markupgo");
  if (!markupgoKey) throw new Error("MarkupGo não configurado. Defina a chave em Configurações no app.");

  const title = String(args.title ?? "").trim();
  if (!title) throw new Error("O campo 'title' é obrigatório.");

  const themeId = typeof args.theme === "string" ? args.theme : undefined;
  if (themeId && !CARD_THEMES.some((t) => t.id === themeId)) {
    throw new Error(`Tema desconhecido: "${themeId}". Opções: ${CARD_THEMES.map((t) => t.id).join(", ")}`);
  }

  // Sem 'formats', gera todos: é o caso comum — a mesma peça publicada no feed,
  // no story e como prévia de link, sem três chamadas.
  const requested = Array.isArray(args.formats)
    ? (args.formats as unknown[]).filter((f): f is string => typeof f === "string")
    : CARD_FORMATS.map((f) => f.id);
  const unknown = requested.filter((id) => !CARD_FORMATS.some((f) => f.id === id));
  if (unknown.length > 0) {
    throw new Error(`Formato desconhecido: ${unknown.join(", ")}. Opções: ${CARD_FORMATS.map((f) => f.id).join(", ")}`);
  }

  const base = {
    kicker: typeof args.kicker === "string" ? args.kicker : undefined,
    title,
    body: typeof args.body === "string" ? args.body : undefined,
    brand: typeof args.brand === "string" ? args.brand : undefined,
    tagline: typeof args.tagline === "string" ? args.tagline : undefined,
    themeId,
  };

  const cards: { format: string; width: number; height: number; url: string }[] = [];
  for (const id of requested) {
    const f = getCardFormat(id);
    const html = buildSocialCard({ ...base, formatId: f.id });
    const url = await renderMarkupGoImage(markupgoKey, html, f.width, f.height);
    cards.push({ format: f.id, width: f.width, height: f.height, url });
  }

  return {
    theme: themeId || CARD_THEMES[0].id,
    cards,
    note: "Publique com create_post usando media_urls. O formato 'linkedin' também serve de prévia de link (Open Graph).",
  };
}

async function toolReformatImage(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const [cloud, preset] = await Promise.all([getStoredKey(env, "cloudinary_cloud"), getStoredKey(env, "cloudinary_preset")]);
  if (!cloud || !preset) throw new Error("Cloudinary não configurado. Defina Cloud name + Upload preset em Configurações no app.");

  const imageUrl = String(args.image_url ?? "").trim();
  if (!imageUrl) throw new Error("O campo 'image_url' é obrigatório.");

  // Sem 'formats', gera todos — a mesma foto adaptada pra cada proporção de
  // uma vez, sem uma chamada por formato.
  const requested = Array.isArray(args.formats)
    ? (args.formats as unknown[]).filter((f): f is string => typeof f === "string")
    : Object.keys(SMART_CROP_FORMATS);

  const images = await reformatImage(cloud, preset, imageUrl, requested);

  return {
    images,
    note: "Recorte com IA (g_auto) — a Cloudinary escolhe o que fica no quadro em vez de cortar sempre do centro. Publique com create_post usando media_urls.",
  };
}

/**
 * Hospeda um arquivo que o agente manda em bytes (base64) — não uma URL.
 *
 * Toda outra ferramenta de mídia aqui (generate_image, generate_carousel...)
 * já devolve uma URL pronta, porque quem gerou a imagem foi um serviço
 * externo. Isto cobre o caso oposto: quando o próprio agente é a origem do
 * arquivo — um design que a Claude desenhou dentro da conversa (Artifacts),
 * uma captura de tela, algo baixado de outro lugar — e não existe endereço
 * público nenhum para create_post buscar. Sem isso, esse arquivo ficava preso
 * na conversa: dava para ver, não para publicar.
 */
async function toolUploadMedia(env: Env, args: Record<string, unknown>, origin: string): Promise<unknown> {
  if (!env.PMIA_MEDIA) {
    throw new Error("Armazenamento de mídia (bucket R2) não configurado neste servidor — associe PMIA_MEDIA no Cloudflare Pages.");
  }
  const base64 = String(args.base64 ?? "").trim();
  if (!base64) throw new Error("O campo 'base64' é obrigatório — o conteúdo do arquivo, codificado em base64.");
  const contentType = String(args.content_type ?? "").trim();
  if (!contentType) throw new Error("O campo 'content_type' é obrigatório (ex.: image/png, video/mp4).");

  const copy = await putBase64ToBucket(env.PMIA_MEDIA, base64, contentType, origin);

  // Entra na Biblioteca de Mídia como qualquer outra peça gerada — para
  // aparecer na tela e ser reaproveitável depois, não só nesta chamada.
  if (env.PMIA_KV) {
    const kind: MediaKind = contentType.startsWith("video/") ? "video" : contentType.startsWith("audio/") ? "audio" : "image";
    const existing = await readList<MediaItem>(env.PMIA_KV, MEDIA_KEY);
    const updated = addItems(existing, [
      {
        url: copy.url,
        kind,
        title: typeof args.title === "string" ? args.title : undefined,
        source: "mcp-upload",
        folder: typeof args.folder === "string" ? args.folder : undefined,
        storedKey: copy.key,
        storedUrl: copy.url,
        bytes: copy.bytes,
      },
    ]);
    await writeList(env.PMIA_KV, MEDIA_KEY, updated);
  }

  return {
    url: copy.url,
    bytes: copy.bytes,
    contentType: copy.contentType,
    note: "Publique com create_post usando media_urls, ou use como input_image/image_url em outras ferramentas.",
  };
}

async function toolListMediaFolders(env: Env): Promise<unknown> {
  if (!env.PMIA_KV) return { folders: [] };
  const items = await readList<MediaItem>(env.PMIA_KV, MEDIA_KEY);
  const counts = new Map<string, number>();
  for (const i of items) if (i.folder) counts.set(i.folder, (counts.get(i.folder) || 0) + 1);
  const folders = listFolders(items).map((folder) => ({ folder, items: counts.get(folder) || 0 }));
  const semPasta = items.length - items.filter((i) => i.folder).length;
  return { folders, sem_pasta: semPasta };
}

async function toolListMediaLibrary(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) return { total: 0, items: [] };
  const items = sortByNewest(await readList<MediaItem>(env.PMIA_KV, MEDIA_KEY));

  const folder = typeof args.folder === "string" ? args.folder.trim() : "";
  const kind = args.kind === "video" || args.kind === "audio" || args.kind === "image" ? args.kind : undefined;
  const search = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";
  const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 100);

  const filtered = items.filter((i) => {
    if (folder && i.folder !== folder) return false;
    if (kind && i.kind !== kind) return false;
    if (search && !`${i.title || ""} ${i.source || ""}`.toLowerCase().includes(search)) return false;
    return true;
  });

  return {
    total: filtered.length,
    items: filtered.slice(0, limit).map((i) => ({
      id: i.id,
      title: i.title,
      kind: i.kind,
      folder: i.folder,
      url: bestUrl(i),
      created_at: i.createdAt,
    })),
  };
}

async function toolMoveMediaItem(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado neste servidor.");
  const id = String(args.id ?? "").trim();
  if (!id) throw new Error("O campo 'id' é obrigatório (use list_media_library para ver os ids).");
  if (typeof args.folder !== "string") throw new Error("O campo 'folder' é obrigatório (pode ser uma string vazia, para tirar de qualquer pasta).");

  const existing = await readList<MediaItem>(env.PMIA_KV, MEDIA_KEY);
  if (!existing.some((i) => i.id === id)) throw new Error("Item não encontrado na Biblioteca de Mídia.");

  const updated = moveToFolder(existing, id, args.folder);
  await writeList(env.PMIA_KV, MEDIA_KEY, updated);
  const moved = updated.find((i) => i.id === id);
  return { id, folder: moved?.folder, moved: true };
}

// ---- AI media generation (Kie.ai + OpenAI TTS) — same engines behind the
// app's "Vídeo com IA", "Gerar Imagem com IA" and "Talking Objects" pages, so
// an MCP client can create the same media without going through the UI. ----

async function saveGeneratedMediaToLibrary(
  env: Env,
  item: { url: string; kind: MediaKind; title?: string; source: string },
): Promise<void> {
  if (!env.PMIA_KV || !item.url) return;
  try {
    const existing = await readList<MediaItem>(env.PMIA_KV, MEDIA_KEY);
    const updated = addItems(existing, [
      {
        url: item.url,
        kind: item.kind,
        title: item.title ? item.title.slice(0, 120) : undefined,
        source: item.source,
        storedUrl: item.url,
      },
    ]);
    await writeList(env.PMIA_KV, MEDIA_KEY, updated);
  } catch {
    /* Falha ao registrar na biblioteca não deve abortar a entrega da URL gerada */
  }
}

async function hostBase64Image(env: Env, base64Raw: string, mimeType: string, origin: string): Promise<string> {
  const cleanBase64 = base64Raw.replace(/^data:[^;]+;base64,/, "");
  if (env.PMIA_MEDIA && origin) {
    try {
      const stored = await putBase64ToBucket(env.PMIA_MEDIA, cleanBase64, mimeType, origin);
      if (stored.url) return stored.url;
    } catch {
      /* Tenta Cloudinary a seguir */
    }
  }
  const [cloud, preset] = await Promise.all([
    getStoredKey(env, "cloudinary_cloud"),
    getStoredKey(env, "cloudinary_preset"),
  ]);
  if (cloud && preset) {
    const { uploadImageToCloudinary } = await import("../cf-shared/workersAi");
    return uploadImageToCloudinary(cloud, preset, `data:${mimeType};base64,${cleanBase64}`);
  }
  return `data:${mimeType};base64,${cleanBase64}`;
}

async function generateOpenAiImage(
  env: Env,
  openaiKey: string,
  prompt: string,
  aspectRatio: string,
  origin: string,
): Promise<string> {
  const size =
    aspectRatio === "9:16" || aspectRatio === "3:4" || aspectRatio === "2:3" || aspectRatio === "4:5"
      ? "1024x1792"
      : aspectRatio === "16:9" || aspectRatio === "4:3" || aspectRatio === "3:2"
        ? "1792x1024"
        : "1024x1024";
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${openaiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "dall-e-3",
      prompt,
      n: 1,
      size,
      response_format: "b64_json",
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    data?: { b64_json?: string; url?: string }[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(`OpenAI Images (${res.status}): ${data.error?.message || "Falha ao gerar imagem"}`);
  }
  const first = data.data?.[0];
  if (first?.b64_json) {
    return hostBase64Image(env, first.b64_json, "image/png", origin);
  }
  if (first?.url) return first.url;
  throw new Error("A OpenAI não retornou imagem.");
}

async function generateGeminiImage(
  env: Env,
  geminiKey: string,
  prompt: string,
  aspectRatio: string,
  origin: string,
): Promise<string> {
  const validRatio = ["1:1", "16:9", "9:16", "4:3", "3:4"].includes(aspectRatio) ? aspectRatio : "1:1";
  // 1) Tenta Imagen 3 via Google AI Studio
  const imagenRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${encodeURIComponent(geminiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: { sampleCount: 1, aspectRatio: validRatio },
      }),
    },
  );
  if (imagenRes.ok) {
    const imagenData = (await imagenRes.json().catch(() => ({}))) as {
      predictions?: { bytesBase64Encoded?: string; mimeType?: string }[];
    };
    const pred = imagenData.predictions?.[0];
    if (pred?.bytesBase64Encoded) {
      return hostBase64Image(env, pred.bytesBase64Encoded, pred.mimeType || "image/png", origin);
    }
  }

  // 2) Fallback para Gemini 2.0 Flash Image Generation
  const flashRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp-image-generation:generateContent?key=${encodeURIComponent(geminiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
      }),
    },
  );
  const flashData = (await flashRes.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[];
    error?: { message?: string };
  };
  if (!flashRes.ok) {
    throw new Error(`Google Gemini Imagem (${flashRes.status}): ${flashData.error?.message || "Falha ao gerar imagem"}`);
  }
  const parts = flashData.candidates?.[0]?.content?.parts || [];
  for (const p of parts) {
    if (p.inlineData?.data) {
      return hostBase64Image(env, p.inlineData.data, p.inlineData.mimeType || "image/png", origin);
    }
  }
  throw new Error("O Google Gemini não retornou bytes de imagem.");
}

async function toolGenerateImage(env: Env, args: Record<string, unknown>, origin = ""): Promise<unknown> {
  const prompt = String(args.prompt ?? "").trim();
  if (!prompt) throw new Error("O campo 'prompt' é obrigatório.");
  const aspectRatio = typeof args.aspect_ratio === "string" ? (args.aspect_ratio as KieAspectRatio) : "1:1";
  const inputImage = typeof args.input_image === "string" ? args.input_image : undefined;
  const requestedEngine = typeof args.engine === "string" ? args.engine : "";

  if (requestedEngine === FREE_ENGINE) {
    const [cloud, preset] = await Promise.all([
      getStoredKey(env, "cloudinary_cloud"),
      getStoredKey(env, "cloudinary_preset"),
    ]);
    const model = typeof args.model === "string" && args.model.startsWith("@cf/") ? args.model : undefined;
    const imageUrl = await generateFreeImage(env.AI, { cloud, preset }, { prompt, aspectRatio, model });
    await saveGeneratedMediaToLibrary(env, { url: imageUrl, kind: "image", title: prompt, source: "max-workers-ai" });
    return {
      imageUrl,
      engine: `Cloudflare Workers AI (${model || WORKERS_AI_IMAGE_MODELS[0].id}) — sem custo`,
      note: "Imagem salva na Biblioteca de Mídia. Publique com create_post usando media_urls.",
    };
  }

  if (requestedEngine === "openai") {
    const openaiKey = await getStoredKey(env, "openai");
    if (!openaiKey) throw new Error("OpenAI (ChatGPT) não configurada. Adicione sua chave em Configurações > Central de APIs.");
    const imageUrl = await generateOpenAiImage(env, openaiKey, prompt, aspectRatio, origin);
    await saveGeneratedMediaToLibrary(env, { url: imageUrl, kind: "image", title: prompt, source: "max-openai" });
    return {
      imageUrl,
      engine: "OpenAI DALL-E 3 (ChatGPT)",
      note: "Imagem gerada via ChatGPT/OpenAI e salva na Biblioteca de Mídia. Publique com create_post usando media_urls.",
    };
  }

  if (requestedEngine === "gemini") {
    const geminiKey = await getStoredKey(env, "gemini");
    if (!geminiKey) throw new Error("Google Gemini não configurado. Adicione sua chave em Configurações > Central de APIs.");
    const imageUrl = await generateGeminiImage(env, geminiKey, prompt, aspectRatio, origin);
    await saveGeneratedMediaToLibrary(env, { url: imageUrl, kind: "image", title: prompt, source: "max-gemini" });
    return {
      imageUrl,
      engine: "Google Gemini (Imagen 3 / Flash Image)",
      note: "Imagem gerada via Google Gemini e salva na Biblioteca de Mídia. Publique com create_post usando media_urls.",
    };
  }

  const kieaiKey = await getStoredKey(env, "kieai");
  if (kieaiKey) {
    const imageUrl = await generateKieImage(kieaiKey, {
      prompt,
      model: typeof args.model === "string" ? args.model : undefined,
      aspectRatio,
      inputImage,
    });
    await saveGeneratedMediaToLibrary(env, { url: imageUrl, kind: "image", title: prompt, source: "max-kieai" });
    return { imageUrl, engine: "Kie.ai", note: "Publique com create_post usando media_urls, ou use como input_image aqui / image_url em generate_talking_video." };
  }

  // Se o usuário não pediu explicitamente "kieai" (ou não tem chave Kie.ai), tenta Gemini -> OpenAI -> Workers AI automaticamente
  if (requestedEngine !== "kieai") {
    const [geminiKey, openaiKey] = await Promise.all([
      getStoredKey(env, "gemini"),
      getStoredKey(env, "openai"),
    ]);
    if (geminiKey) {
      try {
        const imageUrl = await generateGeminiImage(env, geminiKey, prompt, aspectRatio, origin);
        await saveGeneratedMediaToLibrary(env, { url: imageUrl, kind: "image", title: prompt, source: "max-gemini" });
        return { imageUrl, engine: "Google Gemini (Auto)", note: "Imagem salva na Biblioteca de Mídia. Publique com create_post usando media_urls." };
      } catch {
        /* tenta próximo motor */
      }
    }
    if (openaiKey) {
      try {
        const imageUrl = await generateOpenAiImage(env, openaiKey, prompt, aspectRatio, origin);
        await saveGeneratedMediaToLibrary(env, { url: imageUrl, kind: "image", title: prompt, source: "max-openai" });
        return { imageUrl, engine: "OpenAI DALL-E 3 (Auto)", note: "Imagem salva na Biblioteca de Mídia. Publique com create_post usando media_urls." };
      } catch {
        /* tenta próximo motor */
      }
    }
    if (env.AI) {
      try {
        const [cloud, preset] = await Promise.all([
          getStoredKey(env, "cloudinary_cloud"),
          getStoredKey(env, "cloudinary_preset"),
        ]);
        const imageUrl = await generateFreeImage(env.AI, { cloud, preset }, { prompt, aspectRatio });
        await saveGeneratedMediaToLibrary(env, { url: imageUrl, kind: "image", title: prompt, source: "max-workers-ai" });
        return { imageUrl, engine: "Cloudflare Workers AI (Auto)", note: "Imagem salva na Biblioteca de Mídia. Publique com create_post usando media_urls." };
      } catch {
        /* cai no erro padrão abaixo */
      }
    }
  }

  throw new Error("Kie.ai não configurado. Defina a chave em Configurações no app, ou chame com engine=\"workers-ai\", engine=\"gemini\" ou engine=\"openai\".");
}

/**
 * O Robô de Criativos pelo MCP: a foto de um produto vira anúncio.
 *
 * POR QUE ISTO NÃO É O generate_image COM UMA FOTO:
 *
 * O generate_image já aceita `input_image`, e com ele o assistente consegue
 * gerar uma imagem BONITA do produto. O que ele não consegue é gerar um
 * ANÚNCIO — porque não olha a foto para descobrir persona, benefício visual e
 * cenário, e não tem a engenharia de prompt que transforma essa análise em
 * peça de venda. É essa diferença que esta ferramenta entrega.
 *
 * TODA A INTELIGÊNCIA VEM DO cf-shared, A MESMA DA TELA. Se ela fosse
 * reescrita aqui, tela e assistente passariam a produzir anúncios diferentes
 * da mesma foto — e as duas continuariam "funcionando", que é o tipo de
 * divergência que ninguém percebe. Há teste sobre exatamente isso.
 *
 * OS LIMITES DE GASTO VALEM AQUI TAMBÉM, e com mais razão: por conversa é
 * fácil pedir "faz uns dez" sem pensar que cada imagem é uma chamada paga na
 * conta do cliente. O teto é o mesmo da tela, e pedido estragado cai no
 * MÍNIMO, não no máximo.
 */
/**
 * O KV onde o pedido do Robô de Criativos vive.
 *
 * É exigido ANTES de gastar: sem ele o job não tem onde ser gravado, e a
 * pessoa pagaria pela visão, pela escrita e por seis imagens para receber um
 * job_id que nenhuma consulta encontra depois. Falhar na primeira linha custa
 * nada; falhar no fim custa a geração inteira.
 */
function kvDosCriativos(env: Env): NonNullable<Env["PMIA_KV"]> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare — sem ele não dá para acompanhar a geração.");
  return env.PMIA_KV;
}

async function toolGenerateCriativos(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const fotoUrl = String(args.photo_url ?? "").trim();
  if (!fotoUrl) throw new Error("O campo 'photo_url' é obrigatório: é a foto do produto que vira anúncio.");
  if (!fotoAceitavel(fotoUrl)) throw new Error("A foto precisa ser um endereço http(s) de até 2000 caracteres.");

  const chaveOpenai = (await getStoredKey(env, "openai")) || "";
  if (!chaveOpenai) {
    throw new Error("Cadastre a chave da OpenAI em Configurações — é ela que olha a foto do produto.");
  }
  const chaveKie = await getStoredKey(env, "kieai");
  if (!chaveKie) {
    throw new Error("Cadastre a chave do Kie.ai em Configurações — é ela que gera as imagens do anúncio.");
  }
  const kv = kvDosCriativos(env);

  const modelo = resolveServerModel(await getStoredKey(env, "modelo_servidor"));
  const openrouter = await getStoredKey(env, "openrouter");
  // O mesmo caminho da tela (cf-shared/criativosServico): olhar, escrever e
  // CRIAR as tarefas, sem esperar por elas.
  const job = await iniciarJobDeCriativos(
    {
      analisar: (foto, detalhe) => analisarProdutoComVisao({ chaveOpenai, fotoUrl: foto, detalhe }),
      escrever: (prompt) => generateServerText({ openrouter, openai: chaveOpenai, model: modelo.model }, prompt, 2000),
      criarTarefa: (p) =>
        createKieImageTask(chaveKie, { prompt: p.prompt, model: p.model, aspectRatio: p.aspectRatio as KieAspectRatio, inputImage: p.inputImage }),
      novoId: () => crypto.randomUUID(),
      agora: () => Date.now(),
    },
    {
      fotoUrl,
      detalhe: String(args.product_detail ?? ""),
      estilo: String(args.style ?? "auto"),
      formato: typeof args.aspect_ratio === "string" ? args.aspect_ratio : "1:1",
      quantidade: args.count,
      modeloImagem: String(args.model ?? ""),
      instrucao: String(args.extra_instruction ?? ""),
    },
  );
  const { pecas, estilo } = job;
  const analise = job.analise;
  await kv.put(chaveDoJobDeCriativos(job.jobId), JSON.stringify(job), { expirationTtl: TTL_DO_JOB });

  return {
    job_id: job.jobId,
    status: estadoDoJob(pecas),
    pedidas: pecas.length,
    analise,
    estiloUsado: estilo,
    note: recadoDoJob(pecas),
  };
}

/**
 * O andamento de um pedido do Robô de Criativos.
 *
 * A consulta é barata: pergunta ao Kie.ai o estado de cada tarefa que ainda
 * não terminou e grava o que mudou. Peça pronta nunca é perguntada de novo —
 * o resultado fica no job, então consultar dez vezes não custa dez vezes.
 */
async function toolGetCriativosJob(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const jobId = String(args.job_id ?? "").trim();
  if (!jobId) throw new Error("O campo 'job_id' é obrigatório — ele vem de generate_criativos.");

  const kv = kvDosCriativos(env);
  const cru = await kv.get(chaveDoJobDeCriativos(jobId));
  if (!cru) throw new Error("Pedido não encontrado. Ele expira em sete dias, ou o identificador está errado.");
  const job = JSON.parse(cru) as JobDeCriativos;

  const chaveKie = await getStoredKey(env, "kieai");
  if (!chaveKie) throw new Error("Cadastre a chave do Kie.ai em Configurações para acompanhar a geração.");

  const mudou = await atualizarJobDeCriativos(job, {
    consultar: (taskId) => getKieTaskStatus(chaveKie, { taskId, family: "jobs" }),
    agora: () => Date.now(),
  });
  if (mudou) {
    await kv.put(chaveDoJobDeCriativos(jobId), JSON.stringify(job), { expirationTtl: TTL_DO_JOB });
  }

  return {
    job_id: job.jobId,
    status: estadoDoJob(job.pecas),
    imageUrls: urlsProntas(job.pecas),
    pecas: job.pecas.map((peca) => ({ estado: peca.estado, url: peca.url, erro: peca.erro })),
    analise: job.analise,
    note: recadoDoJob(job.pecas),
  };
}

async function toolGenerateVideo(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const kieaiKey = await getStoredKey(env, "kieai");
  if (!kieaiKey) throw new Error("Kie.ai não configurado. Defina a chave em Configurações no app (ou crie vídeos Motion no HyperFrames usando generate_hyperframes_narration + create_hyperframes_composition + render_video).");
  const prompt = String(args.prompt ?? "").trim();
  if (!prompt) throw new Error("O campo 'prompt' é obrigatório.");
  const aspectRatio = typeof args.aspect_ratio === "string" ? (args.aspect_ratio as KieVideoAspectRatio) : "16:9";
  const imageUrls = Array.isArray(args.image_urls) ? args.image_urls.map((u) => String(u)) : undefined;
  const duration = Number(args.duration) === 10 ? 10 : 5;

  const videoUrl = await generateKieVideo(kieaiKey, {
    prompt,
    model: typeof args.model === "string" ? args.model : undefined,
    aspectRatio,
    imageUrls,
    imageMode: args.image_mode === "first_last" ? "first_last" : "reference",
    duration,
    generateAudio: args.generate_audio === true,
    characterIds: Array.isArray(args.character_ids) ? args.character_ids.map((value) => String(value)) : undefined,
    audioIds: Array.isArray(args.audio_ids) ? args.audio_ids.map((value) => String(value)) : undefined,
  });
  await saveGeneratedMediaToLibrary(env, { url: videoUrl, kind: "video", title: prompt, source: "max-kieai-video" });
  return { videoUrl, note: "Vídeo salvo na Biblioteca de Mídia. Publique com create_post usando media_urls, ou use como image_url em generate_talking_video." };
}

const SPEECH_EMOTION_INSTRUCTIONS: Record<string, string> = {
  happy: "Speak in a happy, cheerful and enthusiastic tone.",
  angry: "Speak in an angry, intense and serious tone.",
  excited: "Speak in an excited, energetic and animated tone.",
  funny: "Speak in a funny, playful and lighthearted tone, as if telling a joke.",
};

async function toolGenerateSpeech(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const openaiKey = await getStoredKey(env, "openai");
  if (!openaiKey) throw new Error("OpenAI não configurado. Defina a chave em Configurações no app.");
  const text = String(args.text ?? "").trim();
  if (!text) throw new Error("O campo 'text' é obrigatório.");
  if (text.length > 3000) throw new Error("Texto muito longo (máximo 3000 caracteres).");
  const instructions = typeof args.emotion === "string" ? SPEECH_EMOTION_INSTRUCTIONS[args.emotion] : undefined;

  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o-mini-tts",
      voice: "alloy",
      input: text,
      response_format: "mp3",
      ...(instructions ? { instructions } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Geração de áudio falhou: ${res.status} - ${await res.text()}`);
  const audioBuffer = await res.arrayBuffer();

  // No hosted URL comes back from OpenAI TTS (just raw bytes) — upload
  // through the same Zernio presign flow the app's own media uploads use, so
  // Kie.ai (or anything else) has a public URL it can fetch.
  const filename = `speech-${Date.now()}.mp3`;
  const presign = (await lateProxy(env, "media/presign", "POST", {
    filename,
    fileName: filename,
    fileType: "audio/mpeg",
    contentType: "audio/mpeg",
  })) as { uploadUrl?: string; publicUrl?: string };
  if (!presign.uploadUrl || !presign.publicUrl) throw new Error("Falha ao obter URL de upload para o áudio.");

  const putRes = await fetch(presign.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "audio/mpeg" },
    body: audioBuffer,
  });
  if (!putRes.ok) throw new Error(`Falha ao enviar o áudio: ${putRes.status}`);

  return { audioUrl: presign.publicUrl };
}

async function toolAddSubtitlesToVideo(env: Env, args: Record<string, unknown>, origin: string): Promise<unknown> {
  const videoUrl = String(args.video_url ?? "").trim();
  if (!videoUrl) throw new Error("O campo 'video_url' é obrigatório (link do vídeo a legendar).");
  if (!env.PMIA_KV) throw new Error("KV não configurado neste servidor.");

  const [cloudinaryCloud, cloudinaryPreset, openaiKey] = await Promise.all([
    getStoredKey(env, "cloudinary_cloud"),
    getStoredKey(env, "cloudinary_preset"),
    getStoredKey(env, "openai"),
  ]);

  // Callers may pass their own segments (e.g. a translated transcript) — then
  // no transcription happens at all, so Cloudinary/OpenAI stay optional.
  const rawSegments = Array.isArray(args.segments) ? (args.segments as Record<string, unknown>[]) : undefined;
  const segments: SubtitleSegment[] | undefined = rawSegments?.map((s) => ({
    start: Number(s.start) || 0,
    end: Number(s.end) || 0,
    text: String(s.text ?? ""),
  }));

  const style = {
    fontSize: args.font_size !== undefined ? Number(args.font_size) : undefined,
    fontFamily: typeof args.font_family === "string" ? args.font_family : undefined,
    highlightColor: typeof args.color === "string" ? args.color : undefined,
    maxWords: args.words_per_burst !== undefined ? Number(args.words_per_burst) : undefined,
  };

  const operation: Record<string, unknown> = { type: "burn_captions", style };
  let language = "fornecido";
  let transcript = "";
  let segmentCount = 0;
  if (segments && segments.length > 0) {
    operation.words = wordsFromSegments(segments);
    transcript = segments.map((s) => s.text.trim()).join(" ");
    segmentCount = segments.length;
  }

  const result = await runVideoEditJobAndWait(
    { videoEditorUrl: env.VIDEO_EDITOR_URL || "", videoEditorSecret: env.VIDEO_EDITOR_SECRET || "", tenantId: env.PMIA_ACCOUNT_SCOPE, cloudinaryCloud, cloudinaryPreset, openaiKey },
    env.PMIA_KV,
    origin,
    videoUrl,
    [operation]
  );
  if (result.transcription) {
    language = result.transcription.language;
    transcript = result.transcription.transcript;
    segmentCount = result.transcription.segmentCount;
  }

  return {
    subtitled_video_url: result.videoUrl,
    language,
    segments: segmentCount,
    transcript,
    note: "Publique com create_post usando media_urls=[subtitled_video_url].",
  };
}

async function toolEditVideo(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const videoUrl = String(args.video_url ?? "").trim();
  const rawOps = Array.isArray(args.operations) ? args.operations : [];

  const [cloudinaryCloud, cloudinaryPreset, openaiKey] = await Promise.all([
    getStoredKey(env, "cloudinary_cloud"),
    getStoredKey(env, "cloudinary_preset"),
    getStoredKey(env, "openai"),
  ]);

  const { jobId } = await startVideoEditJob(
    {
      videoEditorUrl: env.VIDEO_EDITOR_URL || "",
      videoEditorSecret: env.VIDEO_EDITOR_SECRET || "", tenantId: env.PMIA_ACCOUNT_SCOPE,
      cloudinaryCloud,
      cloudinaryPreset,
      openaiKey,
    },
    videoUrl,
    rawOps
  );

  return {
    job_id: jobId,
    status: "queued",
    note: "A edição roda em segundo plano (pode levar de alguns segundos a alguns minutos, dependendo do vídeo). Use get_video_job com este job_id pra acompanhar e pegar a URL final quando terminar.",
  };
}

async function toolGetVideoJob(env: Env, args: Record<string, unknown>, origin: string): Promise<unknown> {
  const jobId = String(args.job_id ?? "").trim();
  if (!jobId) throw new Error("O campo 'job_id' é obrigatório (devolvido por edit_video).");
  if (!env.PMIA_KV) throw new Error("KV não configurado neste servidor.");

  const raw = await env.PMIA_KV.get(`video_job:${jobId}`);
  if (!raw) throw new Error("Job não encontrado — pode ter expirado (jobs somem depois de 24h) ou o id está errado.");

  const record = JSON.parse(raw) as { status: string; step?: string; resultKey?: string; error?: string };
  if (record.status === "done" && record.resultKey) {
    return { job_id: jobId, status: record.status, video_url: `${origin}/media/${record.resultKey}` };
  }
  if (record.status === "error") {
    return { job_id: jobId, status: record.status, error: record.error };
  }
  return { job_id: jobId, status: record.status, step: record.step };
}

async function toolGenerateTalkingVideo(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const kieaiKey = await getStoredKey(env, "kieai");
  if (!kieaiKey) throw new Error("Kie.ai não configurado. Defina a chave em Configurações no app.");
  const imageUrl = String(args.image_url ?? "").trim();
  const audioUrl = String(args.audio_url ?? "").trim();
  if (!imageUrl) throw new Error("O campo 'image_url' é obrigatório (gere com generate_image, se ainda não tiver uma imagem).");
  if (!audioUrl) throw new Error("O campo 'audio_url' é obrigatório (gere com generate_speech, se ainda não tiver um áudio).");
  const prompt = typeof args.prompt === "string" ? args.prompt : undefined;

  const videoUrl = await generateKieTalkingVideo(kieaiKey, { imageUrl, audioUrl, prompt });
  return { videoUrl, note: "Pode levar de 1 a 3 minutos. Publique com create_post usando media_urls." };
}

// ---- Perfis — the same selection the app's header switcher uses ----

async function toolListProfiles(env: Env): Promise<unknown> {
  const [profiles, activeProfileId, assignments] = await Promise.all([
    loadProfiles(env.PMIA_KV),
    getActiveProfile(env.PMIA_KV),
    loadAssignments(env.PMIA_KV),
  ]);
  const counts: Record<string, number> = {};
  for (const profileId of Object.values(assignments)) {
    counts[profileId] = (counts[profileId] || 0) + 1;
  }
  return {
    activeProfileId,
    profiles: profiles.map((p) => ({ id: p.id, name: p.name, accounts: counts[p.id] || 0 })),
    note:
      activeProfileId === ALL_PROFILES
        ? "Nenhum perfil ativo — todas as contas estão visíveis."
        : "Só as contas do perfil ativo aparecem em list_accounts e são usadas ao publicar.",
  };
}

async function toolSetActiveProfile(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare.");
  const requested = String(args.profile_id ?? "").trim();
  if (!requested) throw new Error("O campo 'profile_id' é obrigatório (use 'all' para ver todas as contas).");

  if (requested !== ALL_PROFILES) {
    const profiles = await loadProfiles(env.PMIA_KV);
    if (!profiles.some((p) => p.id === requested)) {
      throw new Error(`Perfil "${requested}" não encontrado. Use list_profiles para ver os IDs válidos.`);
    }
  }
  await setActiveProfile(env.PMIA_KV, requested);
  return { activeProfileId: requested, note: "Vale também para o app — a seleção é compartilhada." };
}

async function toolCreateProfile(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare.");
  const profile = await createProfile(env.PMIA_KV, String(args.name ?? ""));
  return { profile };
}

async function toolDeleteProfile(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare.");
  const id = String(args.profile_id ?? "").trim();
  if (!id) throw new Error("O campo 'profile_id' é obrigatório.");
  const profiles = await deleteProfile(env.PMIA_KV, id);
  return { profiles, note: "As contas do perfil excluído ficaram sem perfil — nenhuma conta foi removida." };
}

async function toolAssignAccountsToProfile(env: Env, args: Record<string, unknown>): Promise<unknown> {
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare.");
  const accountIds = Array.isArray(args.account_ids) ? args.account_ids.map(String) : [];
  if (accountIds.length === 0) throw new Error("O campo 'account_ids' é obrigatório (IDs via list_accounts).");
  const rawProfile = args.profile_id === null ? null : String(args.profile_id ?? "").trim() || null;

  if (rawProfile) {
    const profiles = await loadProfiles(env.PMIA_KV);
    if (!profiles.some((p) => p.id === rawProfile)) {
      throw new Error(`Perfil "${rawProfile}" não encontrado. Use list_profiles para ver os IDs válidos.`);
    }
  }
  const source = args.source === "meta" || args.source === "youtube" || args.source === "linkedin" ? args.source : "zernio";
  await assignAccounts(env.PMIA_KV, accountIds.map((id) => accountRef(source, id)), rawProfile);
  return {
    assigned: accountIds.length,
    profileId: rawProfile,
    note: rawProfile ? "Contas movidas para o perfil." : "Contas removidas de qualquer perfil.",
  };
}

// ---- Central de Scraping (Jina AI, Firecrawl, Tavily, Exa) ----

async function getScrapeKeys(env: Env): Promise<ScrapeKeys> {
  const [jina, firecrawl, tavily, exa] = await Promise.all([
    getStoredKey(env, "jina"),
    getStoredKey(env, "firecrawl"),
    getStoredKey(env, "tavily"),
    getStoredKey(env, "exa"),
  ]);
  return {
    jina: jina || undefined,
    firecrawl: firecrawl || undefined,
    tavily: tavily || undefined,
    exa: exa || undefined,
  };
}

function asProvider(value: unknown): Provider | undefined {
  return typeof value === "string" && (PROVIDERS as readonly string[]).includes(value) ? (value as Provider) : undefined;
}

async function toolScrapeUrl(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const url = String(args.url ?? "").trim();
  if (!url) throw new Error("O campo 'url' é obrigatório.");
  const keys = await getScrapeKeys(env);
  const provider = asProvider(args.provider);
  // Escolha explícita chama aquela API; o modo automático pula as sem crédito.
  const result = provider ? await extractUrl(provider, url, keys) : await extrairEconomizando(env.PMIA_KV, url, keys);
  return result;
}

async function toolSearchWeb(env: Env, args: Record<string, unknown>): Promise<unknown> {
  const query = String(args.query ?? "").trim();
  if (!query) throw new Error("O campo 'query' é obrigatório.");
  const keys = await getScrapeKeys(env);
  const provider = asProvider(args.provider);
  const topic: SearchTopic = args.topic === "news" || args.topic === "finance" ? args.topic : "web";
  if (provider) {
    const results = await searchQuery(provider, query, keys, topic);
    return { total: results.length, results };
  }
  // Modo automático — o da automação do Content Studio: a mesma pesquisa
  // dentro de 1 h volta do cache, sem gastar crédito, e API sem crédito sai
  // do rodízio. Ver cf-shared/economiaDeScraping.ts.
  const { results, fromCache } = await pesquisarEconomizando(env.PMIA_KV, query, keys, topic);
  return { total: results.length, results, from_cache: fromCache };
}

/**
 * As ferramentas do servidor MCP.
 *
 * Exportadas porque o agente Max (functions/api/max-chat.ts) usa EXATAMENTE
 * as mesmas: duplicar a lista faria as duas divergirem na primeira ferramenta
 * nova, e o usuário teria capacidades diferentes dependendo de por onde
 * entrasse. Uma lista só, dois consumidores.
 */
export const TOOLS = [
  ...VIDEO_SERIES_MCP_TOOLS,
  {
    name: "list_accounts",
    description:
      "Lista as contas de redes sociais conectadas ao PostMulti IA (Instagram, Facebook, TikTok, LinkedIn, YouTube, X/Twitter, Pinterest). Retorna id, plataforma, nome e status. Mostra só as contas do perfil ativo — veja list_profiles.",
    inputSchema: {
      type: "object",
      properties: {
        profile_id: { type: "string", description: "Ver as contas de um perfil específico, ou 'all' para todas. Omitir usa o perfil ativo." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "create_post",
    description:
      "Cria uma publicação nas redes conectadas. Publica imediatamente (padrão) ou agenda. Sem 'platforms' nem 'account_ids', publica em TODAS as contas conectadas. Automações ativas (veja list_automations/create_automation) disparam automaticamente após a publicação.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "Texto/legenda da publicação" },
        platforms: {
          type: "array",
          items: { type: "string" },
          description:
            "Plataformas: instagram, facebook, tiktok, linkedin, youtube, twitter (ou x), pinterest. Omitir para todas.",
        },
        account_ids: {
          type: "array",
          items: { type: "string" },
          description: "IDs de contas (via list_accounts). Tem prioridade sobre 'platforms'.",
        },
        media_urls: {
          type: "array",
          items: { type: "string" },
          description: "URLs públicas de imagens/vídeos (tipo detectado pela extensão).",
        },
        scheduled_at: { type: "string", description: "Data/hora ISO 8601 para agendar. Omitir para publicar agora." },
        timezone: { type: "string", description: "Fuso IANA do agendamento (padrão: America/Sao_Paulo)." },
        publish_now: { type: "boolean", description: "Publicar já (padrão: true quando não há scheduled_at)." },
        post_type: { type: "string", description: "Tipo opcional: story, reels, etc." },
        profile_id: { type: "string", description: "Publicar no contexto de um perfil específico. Omitir usa o perfil ativo (veja list_profiles)." },
      },
      required: ["content"],
      additionalProperties: false,
    },
  },
  {
    name: "list_posts",
    description:
      "Lista e pesquisa publicações já criadas (publicadas ou agendadas), por texto, status e datas. Um post com várias redes vira uma linha por rede, com o status real de cada uma (ex: published, processing, failed), link direto e o motivo do erro quando falhou — útil para conferir se um carrossel do Instagram terminou de processar, por exemplo.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Texto a pesquisar no conteúdo" },
        status: { type: "string", description: "Filtrar por status de uma rede específica (published, processing, scheduled, failed…)" },
        from_date: { type: "string", description: "Data inicial YYYY-MM-DD" },
        to_date: { type: "string", description: "Data final YYYY-MM-DD" },
        limit: { type: "number", description: "Máx de resultados (padrão 20, máx 100)" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "delete_post",
    description:
      "Remove uma publicação (todas as redes/contas em que ela saiu, de uma vez — use o 'id' de list_posts, que já é o mesmo para todas as linhas daquele post). Se já estiver publicada, despublica de verdade na(s) rede(s); se ainda for um agendamento/rascunho, cancela antes de sair do ar. A ferramenta tenta o caminho certo automaticamente — não precisa informar qual dos dois é.",
    inputSchema: {
      type: "object",
      properties: {
        post_id: { type: "string", description: "ID do post (via list_posts ou o retorno de create_post)." },
      },
      required: ["post_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_analytics",
    description:
      "Métricas dos últimos 30 dias VIA ZERNIO: alcance, impressões, engajamento, seguidores, top posts e comparação com o período anterior. Atenção: se o plano da Zernio não incluir analytics, o endpoint responde HTTP 402 e tudo volta zerado — nesse caso use get_direct_analytics, que lê as APIs das redes diretamente.",
    inputSchema: {
      type: "object",
      properties: { refresh: { type: "boolean", description: "Ignorar o cache de 1 hora" } },
      additionalProperties: false,
    },
  },
  {
    name: "get_direct_analytics",
    description:
      "Métricas lidas DIRETO das APIs das redes (Meta Business/Facebook/Instagram, YouTube e LinkedIn), sem passar pela Zernio e sem depender do plano dela. Devolve seguidores, curtidas, comentários, compartilhamentos e visualizações por conta, além dos posts do período com os números de cada um. Cada conta falha isoladamente e traz o próprio 'error' quando falta permissão. Respeita o perfil ativo.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Janela em dias (1 a 90, padrão 30)." },
        refresh: { type: "boolean", description: "Ignorar o cache de 30 minutos." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "remix_and_publish_video",
    description:
      "Reaproveita um vídeo pronto (por link) aplicando pequenas mudanças para reduzir a detecção de conteúdo duplicado, e publica/agenda nas redes. Pode também gerar e queimar legenda automática com karaokê real via ffmpeg (burn_subtitles). Requer o link do vídeo (URL direta ou Google Drive) e o Cloudinary configurado nas Configurações do app.",
    inputSchema: {
      type: "object",
      properties: {
        video_url: { type: "string", description: "Link do vídeo a reaproveitar (URL direta .mp4 ou link do Google Drive)." },
        caption: { type: "string", description: "Legenda/descrição do post." },
        platforms: { type: "array", items: { type: "string" }, description: "Plataformas alvo (instagram, tiktok, ...). Omitir = todas as conectadas." },
        account_ids: { type: "array", items: { type: "string" }, description: "IDs de contas específicas (via list_accounts)." },
        scheduled_at: { type: "string", description: "Data/hora ISO 8601 para agendar. Omitir = publicar agora." },
        timezone: { type: "string", description: "Fuso IANA do agendamento (padrão America/Sao_Paulo)." },
        mirror: { type: "boolean", description: "Espelhar horizontalmente (padrão true)." },
        zoom: { type: "boolean", description: "Zoom/corte leve (padrão true)." },
        speed: { type: "boolean", description: "Acelerar levemente (padrão true)." },
        color: { type: "boolean", description: "Ajustar brilho/cor (padrão true)." },
        burn_subtitles: {
          type: "boolean",
          description:
            "Gerar e queimar legenda automática no vídeo via ffmpeg de verdade (padrão false) — transcreve o áudio com Whisper e grava o texto na imagem em grupos pequenos de palavras (1-4) com karaokê real, sincronizados com a fala. Mesmo recurso do interruptor 'Gerar e queimar legenda automática' da página Republicar Vídeo do app. Ative ao publicar vídeo falado em TikTok/Reels/Shorts. Requer o editor de vídeo (Worker ffmpeg) configurado; pode levar de alguns segundos a alguns minutos.",
        },
        subtitle_font_size: { type: "number", description: "Tamanho da legenda (padrão 44). Só vale com burn_subtitles." },
        subtitle_color: { type: "string", description: "Cor de destaque da palavra sendo falada, ex: #FFD60A ou orange (padrão um amarelo vivo). O restante do texto fica branco." },
        subtitle_words_per_burst: { type: "number", description: "Quantas palavras aparecem juntas por vez (padrão 3, 1-4 é o normal)." },
      },
      required: ["video_url"],
      additionalProperties: false,
    },
  },
  {
    name: "list_meta_accounts",
    description:
      "Lista as contas do Meta Business Manager (Facebook/Instagram) cadastradas diretamente no app — separadas do Zernio. Para clientes que já têm seu próprio App ID, Página e conta comercial do Instagram.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "publish_to_meta",
    description:
      "Publica/agenda diretamente via Graph API do Meta, usando uma conta cadastrada em list_meta_accounts (token de página próprio do cliente) — não usa o Zernio. Publica feed, reel ou STORY (post_type). Agendamento nativo só existe para post de feed no Facebook: o Instagram não agenda nada pela API, e Story não agenda em nenhuma das duas redes (nesse caso use a ferramenta create_post, que agenda pelo Zernio). Instagram exige mídia (imagem ou vídeo).",
    inputSchema: {
      type: "object",
      properties: {
        account_id: { type: "string", description: "ID da conta Meta (via list_meta_accounts)." },
        message: { type: "string", description: "Texto/legenda da publicação. Story não usa legenda." },
        media_url: { type: "string", description: "URL pública de imagem ou vídeo (tipo detectado pela extensão)." },
        media_urls: {
          type: "array",
          items: { type: "string" },
          description: "Várias mídias: carrossel no feed do Instagram / post de várias fotos no Facebook; em post_type=story, cada mídia vira um card de Story.",
        },
        post_type: {
          type: "string",
          enum: ["feed", "reel", "story"],
          description:
            "Formato (padrão: feed). 'story' usa os endpoints de Stories (/photo_stories e /video_stories no Facebook, media_type=STORIES no Instagram) e exige mídia. Story de vídeo: até 60s no Instagram, 120s no Facebook.",
        },
        targets: {
          type: "array",
          items: { type: "string", enum: ["facebook", "instagram"] },
          description: "Destinos: facebook e/ou instagram (padrão: facebook). Os dois juntos são permitidos, inclusive para Story.",
        },
        scheduled_at: { type: "string", description: "Data/hora ISO 8601 para agendar (somente post de feed no Facebook). Omitir = publicar agora." },
      },
      required: ["account_id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_youtube_accounts",
    description:
      "Lista as contas do YouTube cadastradas diretamente no app — separadas do Zernio. Para clientes que já têm seu próprio Client ID/Secret e Refresh Token do Google Cloud.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "publish_to_youtube",
    description:
      "Publica/agenda um vídeo diretamente no YouTube via Data API v3, usando uma conta cadastrada em list_youtube_accounts (credenciais OAuth próprias do cliente) — não usa o Zernio. Suporta agendamento nativo (o vídeo fica privado até a data escolhida, quando o YouTube o publica automaticamente).",
    inputSchema: {
      type: "object",
      properties: {
        account_id: { type: "string", description: "ID da conta do YouTube (via list_youtube_accounts)." },
        video_url: { type: "string", description: "URL pública do vídeo a publicar." },
        title: { type: "string", description: "Título do vídeo." },
        description: { type: "string", description: "Descrição do vídeo (opcional)." },
        tags: { type: "array", items: { type: "string" }, description: "Tags do vídeo (opcional)." },
        privacy_status: { type: "string", enum: ["public", "unlisted", "private"], description: "Privacidade (padrão: public)." },
        scheduled_at: { type: "string", description: "Data/hora ISO 8601 para agendar. Omitir = publicar agora." },
      },
      required: ["account_id", "video_url", "title"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_youtube_video",
    description:
      "Apaga definitivamente um vídeo já publicado no canal (via list_youtube_accounts) — ação irreversível, sem lixeira. Exige o escopo youtube.force-ssl no refresh token da conta (o escopo youtube.upload usado só pra publicar não é suficiente); se der 403, a mensagem explica como reautorizar.",
    inputSchema: {
      type: "object",
      properties: {
        account_id: { type: "string", description: "ID da conta do YouTube (via list_youtube_accounts)." },
        video_id: { type: "string", description: "Id do vídeo a apagar (não a URL inteira — em .../watch?v=ABC123 o id é ABC123)." },
      },
      required: ["account_id", "video_id"],
      additionalProperties: false,
    },
  },
  {
    name: "comment_youtube_video",
    description:
      "Publica um comentário (top-level, não resposta) num vídeo do canal (via list_youtube_accounts) — útil pra deixar um comentário fixo padrão em cada vídeo publicado. A API do YouTube não fixa (pin) o comentário automaticamente, só publica; fixar é um clique manual no YouTube Studio. Exige o escopo youtube.force-ssl no refresh token da conta.",
    inputSchema: {
      type: "object",
      properties: {
        account_id: { type: "string", description: "ID da conta do YouTube (via list_youtube_accounts)." },
        video_id: { type: "string", description: "Id do vídeo a comentar (não a URL inteira)." },
        text: { type: "string", description: "Texto do comentário." },
      },
      required: ["account_id", "video_id", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "get_youtube_channel_info",
    description:
      "Lê o perfil do canal do YouTube (via list_youtube_accounts): título, descrição, palavras-chave do canal, idioma/país, capa e estatísticas (inscritos, visualizações, vídeos). Não existe 'hashtag de canal' na API do YouTube — palavras-chave (keywords) é o campo mais próximo disso, usado para busca; hashtag de verdade só existe em título/descrição de vídeo. Use esta ferramenta para descobrir o nicho do canal lendo descrição e palavras-chave antes de sugerir mudanças.",
    inputSchema: {
      type: "object",
      properties: {
        account_id: { type: "string", description: "ID da conta do YouTube (via list_youtube_accounts)." },
      },
      required: ["account_id"],
      additionalProperties: false,
    },
  },
  {
    name: "update_youtube_channel_branding",
    description:
      "Reescreve título, descrição e/ou palavras-chave do CANAL (não de um vídeo) — via list_youtube_accounts. Envie só os campos que quer mudar; os demais (idioma, país, capa) ficam como estavam. Exige o escopo youtube.force-ssl (ou youtube) no refresh token da conta; se der 403, a mensagem explica como reautorizar. Use get_youtube_channel_info antes para ver o estado atual e não sobrescrever por engano.",
    inputSchema: {
      type: "object",
      properties: {
        account_id: { type: "string", description: "ID da conta do YouTube (via list_youtube_accounts)." },
        title: { type: "string", description: "Novo título/nome do canal (opcional)." },
        description: { type: "string", description: "Nova descrição do canal (opcional)." },
        keywords: {
          type: "array",
          items: { type: "string" },
          description: "Novas palavras-chave do canal (opcional) — lista de termos/frases; frases com mais de uma palavra são aceitas. Substitui a lista inteira, não soma às existentes. Máx. 500 caracteres somados.",
        },
      },
      required: ["account_id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_linkedin_accounts",
    description:
      "Lista as contas do LinkedIn cadastradas diretamente no app — separadas do Zernio. Para clientes que já têm seu próprio app do LinkedIn conectado (perfil pessoal ou Página da empresa).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "publish_to_linkedin",
    description:
      "Publica diretamente no LinkedIn (perfil pessoal ou Página), usando uma conta cadastrada em list_linkedin_accounts — não usa o Zernio. Sem agendamento nativo (a API do LinkedIn só publica na hora). Suporta texto e uma imagem opcional (vídeo ainda não é suportado nesta integração).",
    inputSchema: {
      type: "object",
      properties: {
        account_id: { type: "string", description: "ID da conta do LinkedIn (via list_linkedin_accounts)." },
        message: { type: "string", description: "Texto da publicação." },
        media_url: { type: "string", description: "URL pública de uma imagem (opcional)." },
      },
      required: ["account_id"],
      additionalProperties: false,
    },
  },
  {
    name: "generate_criativos",
    description:
      "Robô de Criativos: transforma a FOTO DE UM PRODUTO em anúncios prontos. Diferente de generate_image, aqui o modelo primeiro OLHA a foto e extrai persona, benefício visual e cenário ideal; só então escreve os prompts de anúncio e põe as imagens para gerar usando a própria foto como referência — por isso a peça mostra o produto do cliente, e não um parecido. RODA EM SEGUNDO PLANO: devolve um job_id na hora, e as imagens ficam prontas depois; acompanhe com get_criativos_job. Use quando o pedido for anúncio/criativo de venda a partir de uma foto que já existe. Para uma imagem a partir de texto, use generate_image. Cada imagem é uma chamada paga: o teto é " +
      MAXIMO_DE_IMAGENS + " por vez e o padrão é 1.",
    inputSchema: {
      type: "object",
      properties: {
        photo_url: { type: "string", description: "URL http(s) da foto do produto. É dela que o anúncio é feito." },
        product_detail: { type: "string", description: "O que é o produto e para quem (ex.: 'suplemento proteico, público fitness'). Muda a persona que a análise devolve." },
        style: {
          type: "string",
          enum: ESTILOS_DE_CRIATIVO.map((e) => e.id),
          description: `Estilo do anúncio: ${ESTILOS_DE_CRIATIVO.map((e) => e.id).join(", ")}. Padrão "auto", que deixa a análise escolher.`,
        },
        count: { type: "number", description: `Quantos anúncios gerar (1 a ${MAXIMO_DE_IMAGENS}). Padrão 1 — cada um custa uma geração paga.` },
        aspect_ratio: { type: "string", enum: ["1:1", "9:16", "16:9", "4:5"], description: "Proporção da peça (padrão 1:1). 9:16 para Stories/Reels, 4:5 para feed do Instagram." },
        model: {
          type: "string",
          enum: MODELOS_COM_REFERENCIA.map((m) => m.id),
          description: `Modelo de imagem. Só entram os que aceitam foto de referência: ${MODELOS_COM_REFERENCIA.map((m) => `${m.id} = ${m.nome}`).join("; ")}.`,
        },
        extra_instruction: { type: "string", description: "Instrução extra para os prompts (ex.: 'fundo branco', 'com modelo segurando')." },
      },
      required: ["photo_url"],
    },
  },
  {
    name: "get_criativos_job",
    description:
      "Consulta um pedido feito com generate_criativos. Devolve as imagens já prontas em imageUrls — publique com create_post usando media_urls. Enquanto o status for \"gerando\", espere o intervalo indicado em note antes de perguntar de novo: cada imagem leva de meio minuto a dois minutos, e consultar em laço não acelera nada. O status \"parcial\" significa que algumas peças ficaram prontas e outras falharam; as prontas servem do mesmo jeito.",
    inputSchema: {
      type: "object",
      properties: {
        job_id: { type: "string", description: "O identificador devolvido por generate_criativos." },
      },
      required: ["job_id"],
    },
  },
  {
    name: "generate_carousel",
    description:
      "Gera as imagens de um carrossel usando o MarkupGo (mesmo sistema de templates da página Criar Post do app). Recebe o texto de cada slide e devolve as URLs das imagens já hospedadas — publique com create_post usando media_urls com essas URLs, na ordem retornada. Com template=\"markupgo\" usa os três templates da conta MarkupGo do usuário (capa, conteúdo e CTA) em vez dos layouts embutidos.",
    inputSchema: {
      type: "object",
      properties: {
        slides: {
          type: "array",
          description: "Conteúdo de cada slide, na ordem. Mínimo 1 item.",
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "Título/texto principal do slide." },
              body: { type: "string", description: "Texto secundário do slide (opcional)." },
              type: { type: "string", enum: ["cover", "content", "cta"], description: "Papel do slide. Omitir para inferir (1º = cover, último = cta, meio = content)." },
              image_url: { type: "string", description: "Foto deste slide (só com template=\"markupgo\"). Sem ela o template usa a imagem de exemplo do próprio desenho." },
            },
            required: ["title"],
          },
        },
        image_urls: {
          type: "array",
          items: { type: "string" },
          description:
            "Só com template=\"markupgo\": fotos do post distribuídas pelos slides na ordem (ciclando se houver menos fotos que slides). O image_url do slide vence esta lista. Passe aqui as imagens que você gerou para o post — senão o carrossel sai com a foto de exemplo do template.",
        },
        template: {
          type: "string",
          enum: [DESIGN_ENGINE_ID, HIGHLIGHT_ENGINE_ID, ...CAROUSEL_TEMPLATES.map((t) => t.id), MARKUPGO_ENGINE_ID],
          description:
            `Motor visual. "${DESIGN_ENGINE_ID}" (PADRÃO e recomendado) é o sistema editorial do app: cada slide ganha uma composição diferente conforme o papel e a posição — capa monumental, registro numerado, prancha fotográfica, intervalo e fecho — com paleta e tipografia coerentes na sequência inteira. Os ids ${CAROUSEL_TEMPLATES.map((t) => t.id).join("/")} são os layouts simples antigos. "${HIGHLIGHT_ENGINE_ID}" é o modelo didático 4:5 (1080x1350): selo "3/5", título em duas cores com pincelada, ícone em disco e caixa de conclusão — envolva palavras em *asteriscos* para pintá-las, e a última frase do body vira a conclusão do rodapé. "${MARKUPGO_ENGINE_ID}" usa os templates hospedados na conta MarkupGo do usuário e ignora width/height.`,
        },
        theme: {
          type: "string",
          enum: [...DESIGN_THEMES.map((t) => t.id), ...HIGHLIGHT_THEMES.map((t) => t.id)],
          description:
            `Paleta da sequência. Com template="${DESIGN_ENGINE_ID}": ${DESIGN_THEMES.map((t) => `${t.id} = ${t.name}`).join("; ")} (padrão ${DESIGN_THEMES[0].id}). Com template="${HIGHLIGHT_ENGINE_ID}": ${HIGHLIGHT_THEMES.map((t) => `${t.id} = ${t.name}`).join("; ")} (padrão ${HIGHLIGHT_THEMES[0].id}).`,
        },
        brand: {
          type: "string",
          description: `Assinatura no rodapé dos slides, ex: "@suamarca". Vale para template="${DESIGN_ENGINE_ID}" e "${HIGHLIGHT_ENGINE_ID}".`,
        },
        accent_color: { type: "string", description: "Cor de destaque em hex, ex: #00c8ff (padrão)." },
        logo_url: { type: "string", description: "URL de um logo a exibir no canto dos slides (opcional)." },
        cta_text: { type: "string", description: "Texto do slide final de call-to-action (opcional, usa o title se omitido)." },
        width: { type: "number", description: "Largura em px (padrão 1080). Ignorado com template=\"markupgo\"." },
        height: { type: "number", description: "Altura em px (padrão 1080 — quadrado para feed). Ignorado com template=\"markupgo\"." },
        context: {
          type: "object",
          description:
            "Só com template=\"markupgo\": variáveis extras mandadas ao template, que vencem as calculadas. Use quando o template usar nomes próprios (ex: {\"headline\":\"...\",\"handle\":\"@marca\"}) e algum campo sair em branco na imagem.",
          additionalProperties: true,
        },
      },
      required: ["slides"],
      additionalProperties: false,
    },
  },
  {
    name: "generate_social_card",
    description:
      "Gera um cartão de post pronto — tipografia, etiqueta, onda de sinal e assinatura — nos formatos de cada rede a partir do MESMO conteúdo: feed 1:1, stories 9:16, LinkedIn 1.91:1 e um 4:5 genérico. Sem foto: a peça é vetorial, então fica nítida em qualquer escala. Devolve as URLs hospedadas — publique com create_post usando media_urls.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Manchete. Envolva um trecho em *asteriscos* para escolher a parte colorida; sem marca, o final é colorido automaticamente." },
        kicker: { type: "string", description: "Etiqueta do topo, ex: \"Tecnologia · Digital\". Separe os termos com \"·\"." },
        body: { type: "string", description: "Linha de apoio abaixo da manchete." },
        brand: { type: "string", description: "Nome da marca no rodapé." },
        tagline: { type: "string", description: "Descritivo curto sob o nome da marca." },
        formats: {
          type: "array",
          items: { type: "string", enum: CARD_FORMATS.map((f) => f.id) },
          description: `Formatos a gerar. ${CARD_FORMATS.map((f) => `${f.id} = ${f.name} (${f.hint})`).join("; ")}. Omitir gera todos.`,
        },
        theme: {
          type: "string",
          enum: CARD_THEMES.map((t) => t.id),
          description: `Paleta. ${CARD_THEMES.map((t) => `${t.id} = ${t.name} (${t.description})`).join("; ")}. Padrão: ${CARD_THEMES[0].id}.`,
        },
      },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "reformat_image",
    description:
      "Adapta uma foto já existente pra proporção de cada rede usando recorte com IA da Cloudinary (g_auto) — a IA identifica o que é importante na imagem (rosto, produto, objeto principal) e ajusta o recorte pra cada formato, em vez de cortar sempre do centro. Não gera imagem nova, só reenquadra a que você já tem. Devolve as URLs — publique com create_post usando media_urls. Requer Cloudinary (Cloud name + Upload preset) configurado em Configurações.",
    inputSchema: {
      type: "object",
      properties: {
        image_url: { type: "string", description: "URL pública da imagem a reformatar." },
        formats: {
          type: "array",
          items: { type: "string", enum: Object.keys(SMART_CROP_FORMATS) },
          description: `Formatos a gerar. ${Object.entries(SMART_CROP_FORMATS)
            .map(([id, f]) => `${id} = ${f.label} (${f.width}x${f.height})`)
            .join("; ")}. Omitir gera todos.`,
        },
      },
      required: ["image_url"],
      additionalProperties: false,
    },
  },
  {
    name: "upload_media",
    description:
      "Hospeda um arquivo que VOCÊ tem em mãos (não uma URL) e devolve o endereço público para usar em create_post, create_article ou qualquer outra ferramenta que peça uma URL de mídia. É o caminho para publicar algo que você mesmo desenhou ou gerou nesta conversa (um design/pôster criado como artifact, uma captura de tela, um arquivo enviado pelo usuário) — sem isso, esse arquivo fica preso na conversa e não tem como virar post. Envie os bytes em base64. Limite de 100 MB.",
    inputSchema: {
      type: "object",
      properties: {
        base64: { type: "string", description: "Conteúdo do arquivo em base64 (aceita também com o prefixo data:...;base64,)." },
        content_type: { type: "string", description: "Tipo MIME do arquivo, ex.: image/png, image/jpeg, video/mp4." },
        title: { type: "string", description: "Rótulo curto opcional, para reconhecer o arquivo depois na Biblioteca de Mídia." },
        folder: { type: "string", description: "Pasta/projeto opcional para agrupar o arquivo na Biblioteca de Mídia (ex.: 'Frutas em Cena'), em vez de misturar com o resto do acervo. Use list_media_folders para ver as pastas já existentes." },
      },
      required: ["base64", "content_type"],
      additionalProperties: false,
    },
  },
  {
    name: "list_media_folders",
    description: "Lista as pastas/projetos já usados na Biblioteca de Mídia (ex.: 'Frutas em Cena'), com a contagem de itens em cada uma. Use antes de list_media_library ou upload_media para saber os nomes exatos já em uso, em vez de criar uma pasta nova por engano com nome parecido.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_media_library",
    description:
      "Busca fotos, vídeos ou áudios já guardados na Biblioteca de Mídia do usuário, para reaproveitar num post ou artigo em vez de gerar um arquivo novo — o caso de uso típico é 'pegue o vídeo X da pasta Y e publique no Instagram'. Devolve a URL definitiva (já pronta para create_post/publish_to_meta/publish_to_youtube/create_article) de cada item que bater com o filtro.",
    inputSchema: {
      type: "object",
      properties: {
        folder: { type: "string", description: "Filtra por pasta/projeto exata (via list_media_folders). Omitido = busca em todas as pastas." },
        kind: { type: "string", enum: ["image", "video", "audio"], description: "Filtra por tipo de mídia (opcional)." },
        search: { type: "string", description: "Filtra por texto no título ou na origem do item (opcional)." },
        limit: { type: "number", description: "Máximo de itens a devolver (padrão 30, teto 100)." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "move_media_item",
    description:
      "Move um item já existente na Biblioteca de Mídia para outra pasta/projeto (ou tira de qualquer pasta, com folder=\"\"). Serve para marcar um item como já usado — ex.: depois de publicar um vídeo com publish_to_youtube, mova-o para uma pasta \"Publicado\" (ou acrescente '- publicado' ao nome da pasta), assim uma automação que roda todo dia não pega o mesmo vídeo de novo no próximo dia.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Id do item (via list_media_library)." },
        folder: { type: "string", description: "Nome da pasta de destino. Vazio tira o item de qualquer pasta." },
      },
      required: ["id", "folder"],
      additionalProperties: false,
    },
  },
  {
    name: "generate_image",
    description:
      "Gera uma imagem com IA (mesmo motor da página 'Gerar Imagem com IA' do app) a partir de um prompt em texto. Devolve a URL já hospedada e salva na Biblioteca de Mídia — publique com create_post usando media_urls. Motores: engine=\"workers-ai\" (grátis Cloudflare FLUX.1), engine=\"gemini\" (Google Gemini Imagen 3), engine=\"openai\" (ChatGPT DALL-E 3) e engine=\"kieai\" (GPT Image 2, Nano Banana).",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Descrição da imagem a gerar (em inglês tende a dar resultado melhor)." },
        engine: {
          type: "string",
          enum: ["workers-ai", "kieai", "openai", "gemini"],
          description: "Motor de renderização: \"workers-ai\" (grátis Cloudflare), \"gemini\" (Google Gemini), \"openai\" (ChatGPT DALL-E 3) ou \"kieai\" (Kie.ai).",
        },
        model: {
          type: "string",
          enum: [...WORKERS_AI_IMAGE_MODELS.map((m) => m.id), ...KIE_IMAGE_MODELS.map((m) => m.id)],
          description:
            `Modelo. Com engine="workers-ai" (grátis): ${WORKERS_AI_IMAGE_MODELS.map((m) => `${m.id} = ${m.label} (${m.desc})`).join("; ")} — padrão o primeiro. ` +
            `Com engine="kieai" (pago): ${KIE_IMAGE_MODELS.map((m) => `${m.id} = ${m.label}`).join("; ")} — padrão GPT Image 2.`,
        },
        aspect_ratio: { type: "string", enum: ["1:1", "16:9", "9:16", "3:2", "2:3", "4:3", "3:4", "4:5", "5:4", "auto"], description: "Proporção (padrão: 1:1)." },
        input_image: { type: "string", description: "URL de uma imagem de referência — usa a variante image-to-image do modelo quando ele tiver uma." },
      },
      required: ["prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "generate_video",
    description:
      "Gera um vídeo com IA via Kie.ai/Google Veo 3.1 (mesmo motor da página 'Vídeo com IA' do app) a partir de um prompt em texto, opcionalmente usando fotos de referência para manter a MESMA pessoa (rosto, roupa, corpo) do início ao fim. Pode levar de 1 a 3 minutos — a ferramenta aguarda e devolve a URL final já hospedada.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Descrição do vídeo a gerar." },
        model: {
          type: "string",
          enum: KIE_VIDEO_MODELS.map((m) => m.id),
          description: `Modelo (padrão: veo3_fast). Opções: ${KIE_VIDEO_MODELS.map((m) => `${m.id} = ${m.label}`).join("; ")}.`,
        },
        aspect_ratio: { type: "string", enum: ["16:9", "9:16", "auto"], description: "Proporção (padrão: 16:9)." },
        image_urls: {
          type: "array",
          items: { type: "string" },
          description:
            `Fotos de referência. Sem elas, é texto-para-vídeo. Com elas (1 a ${VEO_MAX_REFERENCE_IMAGES}), a IA mantém o mesmo rosto, a mesma roupa e o mesmo corpo no vídeo inteiro. Mandar mais que ${VEO_MAX_REFERENCE_IMAGES} é erro, e não uma lista cortada em silêncio — escolha as que mostram melhor o rosto e a roupa.`,
        },
        image_mode: {
          type: "string",
          enum: ["reference", "first_last"],
          description:
            "O que fazer com as fotos. \"reference\" (padrão) = referência de identidade, a pessoa se mantém igual. \"first_last\" = a 1ª foto é o quadro inicial e a 2ª o final, e o vídeo é a transição entre elas (máximo 2).",
        },
        duration: { type: "number", enum: [5, 10], description: "Duração em segundos (padrão: 5)." },
        generate_audio: { type: "boolean", description: "Gera áudio, diálogo e lip-sync nativos quando o modelo suporta. Aumenta o consumo de créditos." },
        character_ids: { type: "array", items: { type: "string" }, maxItems: 3, description: "IDs persistentes do Gemini Omni Character." },
        audio_ids: { type: "array", items: { type: "string" }, maxItems: 7, description: "IDs produzidos pelo Gemini Omni Audio." },
      },
      required: ["prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "generate_speech",
    description:
      "Converte texto em narração falada com IA (OpenAI TTS, mesmo motor da narração do Talking Objects) e devolve a URL do áudio já hospedada — use como 'audio_url' em generate_talking_video.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Texto a ser falado (máx. 3000 caracteres)." },
        emotion: { type: "string", enum: ["happy", "angry", "excited", "funny"], description: "Tom de voz (opcional)." },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "add_subtitles_to_video",
    description:
      "Adiciona legendas QUEIMADAS num vídeo via ffmpeg de verdade (karaokê real por palavra, tags .ass \\k — não overlay do Cloudinary). Transcreve o áudio automaticamente com Whisper e devolve a URL do vídeo já legendado — publique com create_post usando media_urls. O texto aparece em grupos pequenos de palavras (1-4), com a palavra sendo falada destacada em cor diferente, sincronizado com a fala — não um bloco com a frase inteira. Use sempre que for publicar um vídeo falado no TikTok/Reels/Shorts, onde legenda é praticamente obrigatória. Pode levar de alguns segundos a alguns minutos (espera o ffmpeg terminar antes de responder). Requer o editor de vídeo (Worker ffmpeg) configurado, e Cloudinary + OpenAI em Configurações.",
    inputSchema: {
      type: "object",
      properties: {
        video_url: { type: "string", description: "URL pública do vídeo (link direto .mp4 ou link do Google Drive)." },
        font_size: { type: "number", description: "Tamanho da fonte (padrão: 44 — legenda estilo manchete, não uma faixa discreta)." },
        font_family: { type: "string", description: "Fonte (padrão: Arial). Ex: Arial, Impact." },
        color: { type: "string", description: "Cor de destaque da palavra sendo falada — nome ou hex, ex: #FFD60A, orange (padrão: um amarelo vivo). O restante do texto fica branco." },
        words_per_burst: { type: "number", description: "Quantas palavras aparecem juntas por vez, trocando em sincronia com a fala (padrão 3, 1-4 é o normal)." },
        segments: {
          type: "array",
          description: "Opcional: legendas prontas, com tempos. Se omitido, o áudio é transcrito automaticamente. Útil para legenda traduzida ou revisada.",
          items: {
            type: "object",
            properties: {
              start: { type: "number", description: "Início em segundos." },
              end: { type: "number", description: "Fim em segundos." },
              text: { type: "string", description: "Texto da legenda." },
            },
            required: ["start", "end", "text"],
          },
        },
      },
      required: ["video_url"],
      additionalProperties: false,
    },
  },
  {
    name: "edit_video",
    description:
      "Edição de vídeo profissional via ffmpeg de verdade (Worker Cloudflare separado com Container) — corte, legenda com karaokê (.ass, timing por palavra confiável), marca d'água, remoção de marca d'água fixa, chroma key (fundo verde), corte automático de silêncio, transição entre clipes, faixa de áudio, ou um filtro ffmpeg cru pra qualquer coisa que as opções estruturadas não cubram. Roda em segundo plano: retorna um job_id na hora, use get_video_job pra acompanhar e pegar a URL final. Aplica as operações na ordem dada, uma depois da outra.",
    inputSchema: {
      type: "object",
      properties: {
        video_url: { type: "string", description: "URL pública do vídeo de origem (link direto .mp4 ou Google Drive)." },
        operations: {
          type: "array",
          description:
            "Lista ORDENADA de operações. Cada item tem um campo 'type' e campos específicos: " +
            "{type:'trim', start, end} corta o vídeo (segundos). " +
            "{type:'burn_captions', style?} queima legenda estilo TikTok com karaokê real por palavra — não precisa passar timestamps, a fala é transcrita automaticamente; style aceita fontSize, fontFamily, color (cor base), highlightColor (cor de destaque), maxWords (palavras por vez, padrão 3), maxGapSeconds. " +
            "{type:'watermark', imageUrl, position, opacity?} sobrepõe uma imagem; position é north/south/east/west/center/northeast/northwest/southeast/southwest. " +
            "{type:'delogo', x, y, width, height} remove uma marca d'água/logotipo fixo borrando a região indicada (pixels da resolução original do vídeo) — é interpolação, não reconstrução por IA, só funciona bem pra logo estático numa posição fixa. " +
            "{type:'chromakey', keyColor?, similarity?, blend?, backgroundColor?} remove fundo verde/azul (chroma key) e compõe sobre uma cor sólida (backgroundColor); todos os campos são opcionais. " +
            "{type:'silence_trim', thresholdDb?, minSilenceDurationSec?, paddingSec?} detecta e corta automaticamente trechos silenciosos do vídeo; todos os campos são opcionais (padrão sensato). " +
            "{type:'concat_clips', clips:[{url, transition?, isImage?, imageDurationSec?, durationSec?}], transition, transitionDurationSec?} junta VÁRIOS clipes de uma vez, numa passada só de ffmpeg — é a forma certa de juntar 2 ou mais clipes: encadear concat_transition recodifica tudo a cada junção e o custo cresce ao quadrado (medido: 7 clipes de 10s levam 76s encadeados contra 18s numa passada). A transition de cada clipe é a que o liga ao clipe anterior (sem ela vale a transition do topo), então dá pra misturar cut e fade sem sair da passada única. " +
            "{type:'concat_transition', nextClipUrl, transition, durationSec?, currentDurationSec?, nextClipIsImage?, nextClipImageDurationSec?} junta UM clipe (ou uma imagem, se nextClipIsImage for true — vira um clipe parado de nextClipImageDurationSec segundos, padrão 3) depois do atual; transition é cut/fade/wipeleft/wiperight (cut não precisa de durationSec/currentDurationSec; as outras precisam de currentDurationSec = duração em segundos do resultado acumulado até este ponto do pipeline). " +
            "{type:'audio_track', audioUrl, mode, volume?} adiciona áudio; mode é mix (soma à trilha existente) ou replace (substitui). " +
            "{type:'raw_filter', ffmpegArgs} passa argumentos de ffmpeg crus (avançado — pra qualquer efeito que as opções acima não cobrem).",
          items: { type: "object" },
        },
      },
      required: ["video_url", "operations"],
      additionalProperties: false,
    },
  },
  {
    name: "list_sites",
    description:
      "Lista os sites WordPress conectados do perfil ativo, para publicar artigos com publish_article. Devolve id, nome e endereço — nunca credenciais.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "search_products",
    description:
      "Procura produtos por palavra na Amazon (via provedor de dados configurado) para escrever um review. Devolve asin, título, marca e URL. O preço vem só como referência da consulta e NÃO deve ser escrito no artigo — o programa de Associados exige valor atual da fonte oficial. Sem chave configurada, passe a URL do produto direto para create_article.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "O que procurar, ex.: 'fone bluetooth com cancelamento de ruído'." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "list_tiktok_accounts",
    description:
      "Lista as contas do TikTok conectadas DIRETO pela API oficial (sem a Zernio) no perfil ativo. Devolve id e nome — nunca credenciais. Use o id em publish_to_tiktok; com uma conta só, o id é opcional.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "publish_to_tiktok",
    description:
      "Publica um vídeo no TikTok pela API oficial, usando a conta conectada do próprio usuário — não passa pela Zernio nem consome o limite dela. O envio é imediato, mas o TikTok processa o vídeo depois: confirme com get_tiktok_publish_status antes de dizer que está no ar. IMPORTANTE: enquanto o app TikTok do usuário não passar pela auditoria do TikTok, todo vídeo sai privado (só ele vê) — é regra do TikTok e não dá para contornar.",
    inputSchema: {
      type: "object",
      properties: {
        video_url: { type: "string", description: "URL pública do vídeo a publicar (até 64 MB)." },
        title: { type: "string", description: "A legenda do post, com as hashtags." },
        account_id: { type: "string", description: "Conta a usar. Com uma só conectada, pode omitir." },
        privacy: {
          type: "string",
          enum: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"],
          description: "Quem pode ver. Padrão SELF_ONLY (privado). Uma opção que a conta não aceita é trocada pela permitida, com aviso na resposta.",
        },
        disable_comment: { type: "boolean", description: "Desliga comentários no post." },
        disable_duet: { type: "boolean", description: "Desliga dueto." },
        disable_stitch: { type: "boolean", description: "Desliga stitch." },
      },
      required: ["video_url", "title"],
      additionalProperties: false,
    },
  },
  {
    name: "get_tiktok_publish_status",
    description:
      "Confere o andamento de um envio ao TikTok pelo publish_id devolvido por publish_to_tiktok. PUBLISH_COMPLETE = está no ar; FAILED vem com o motivo. Enquanto estiver processando, nem confirme nem dê como perdido.",
    inputSchema: {
      type: "object",
      properties: {
        publish_id: { type: "string", description: "O publish_id devolvido por publish_to_tiktok." },
        account_id: { type: "string", description: "Conta usada no envio. Com uma só conectada, pode omitir." },
      },
      required: ["publish_id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_affiliate_links",
    description:
      "O catálogo de links de afiliado do usuário — os links que ELE gerou nos programas da Amazon e do Mercado Livre. Com 'query', procura o produto pelo nome e devolve o link já pronto; sem 'query', lista tudo. É por causa deste catálogo que create_article no modo review NÃO precisa de product_url: passe só o nome do produto em 'topic'. Quando não acha, devolve os candidatos parecidos em vez de escolher um — link do produto errado num review publicado é pior do que review sem link.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Nome do produto a procurar. Vazio lista o catálogo inteiro." },
        profile_id: { type: "string", description: "Perfil cujo catálogo consultar. Padrão: o perfil ativo." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "save_affiliate_link",
    description:
      "Cadastra (ou atualiza) um produto no catálogo de links de afiliado. Depois disso, basta pedir o review pelo NOME do produto — nunca mais é preciso passar URL. Para o Mercado Livre, informe affiliate_url com o link gerado na Central de Afiliados: o ML não permite montar link de afiliado a partir da URL do produto, então sem ele o review sai sem rastrear comissão (a resposta avisa quando isso acontece). Para a Amazon, product_url basta — o link é montado com a tag de associado configurada.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nome do produto — é por ele que a busca vai encontrar depois." },
        product_url: { type: "string", description: "URL do produto na loja." },
        affiliate_url: { type: "string", description: "Link de afiliado pronto. Obrigatório na prática para Mercado Livre." },
        aliases: { type: "array", items: { type: "string" }, description: "Outros nomes pelos quais o produto pode ser pedido." },
        notes: { type: "string", description: "Ficha técnica verificada — vira fato que o review tem direito de afirmar." },
        id: { type: "string", description: "Informe para atualizar um cadastro existente." },
      },
      required: ["name", "product_url"],
      additionalProperties: false,
    },
  },
  {
    name: "create_article",
    description:
      "Escreve um artigo completo — review de produto ou artigo comum — otimizado para busca (SEO), resposta direta (AEO) e citação por IA (GEO). Use length='longo' ou 'completo' para 2.500–3.000+ palavras: acima de 'curto' o texto é escrito por partes (pauta primeiro, depois seção por seção), que é o que evita o corte no meio da frase e a repetição entre seções. Já sai com: imagem de capa gerada, pontos-chave, FAQ, dados estruturados (Article + FAQPage + trilha), palavra-chave e meta title/description para o plugin de SEO, e — quando você passa site_id — artigos relacionados e links internos para o próprio site. Link para domínio que não veio do material fornecido é removido, porque URL inventada é pior do que nenhuma. NÃO publica nada: devolve o html e o preflight para você revisar e então chamar publish_article, repassando featured_image_url, meta_title e focus_keyword.",
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["review", "article", "comparativo"], description: "review = análise de um produto com CTA de afiliado; comparativo = vários produtos lado a lado, com tabela comparativa e uma CTA por produto (informe 'products'); article = artigo comum. Padrão: review." },
        topic: { type: "string", description: "No modo review, o nome do produto. No comparativo, o tema da comparação (ex.: 'melhor fone bluetooth até R$300'). No modo article, o tema." },
        products: {
          type: "array",
          items: { type: "string" },
          description:
            "Só no modo comparativo: os nomes dos produtos a comparar (2 a 6). Cada um é procurado no catálogo de links do usuário e depois na busca da Amazon, igual ao review individual — então cada linha da tabela sai com o link de afiliado do SEU produto. Nome que não for encontrado entra na tabela sem botão, e o motivo vai nos avisos.",
        },
        keyword: { type: "string", description: "Palavra-chave principal para o SEO." },
        audience: { type: "string", description: "Público-alvo, ex.: 'quem quer o primeiro fone sem fio'." },
        experience: {
          type: "string",
          enum: ["research", "hands_on"],
          description: "research (padrão) proíbe o texto de afirmar que você testou o produto — e isso é verificado no resultado. Use hands_on só se o produto foi mesmo testado.",
        },
        product_url: {
          type: "string",
          description:
            "OPCIONAL. Sem ele, o link é descoberto sozinho: primeiro no catálogo de links do usuário (pelo nome em 'topic'), depois pela busca na Amazon. Passe apenas quando quiser forçar um produto específico — o que você passar vence o catálogo.",
        },
        affiliate_url: { type: "string", description: "Link de afiliado já pronto. Obrigatório no Mercado Livre, que não permite montar o link a partir da URL." },
        product_facts: { type: "string", description: "Ficha técnica e observações verificadas. É o que o texto tem direito de afirmar como fato." },
        source_material: { type: "string", description: "Material de pesquisa (ex.: vindo de scrape_url) para embasar o artigo." },
        video_url: { type: "string", description: "Link de um vídeo já existente (YouTube, Vimeo ou .mp4) para embutir logo abaixo da resposta rápida. Nenhum vídeo é gerado automaticamente." },
        video_pending: { type: "boolean", description: "true marca o artigo como 'vídeo vem depois', com um comentário invisível no HTML para achá-lo no editor. Ignorado quando video_url é informado." },
        site_id: { type: "string", description: "Id do site de destino (use list_sites). Sem ele o artigo sai SEM artigos relacionados e SEM links internos — passe sempre que souber onde vai publicar." },
        generate_image: { type: "boolean", description: "Padrão true: gera a imagem de capa pelo motor grátis da Cloudflare. Passe false para publicar sem capa ou usar uma sua." },
        featured_image_url: { type: "string", description: "URL de uma capa já pronta. Quando informada, nenhuma imagem é gerada." },
        length: {
          type: "string",
          enum: ["curto", "padrao", "longo", "completo"],
          description:
            "Tamanho do artigo: curto (~900 palavras, uma chamada só), padrao (~1.500), longo (~2.500), completo (~3.000+). De 'padrao' para cima o artigo é escrito por partes — pauta primeiro, depois cada seção — que é o que evita o corte no meio e a repetição. Padrão: padrao.",
        },
      },
      required: ["topic"],
      additionalProperties: false,
    },
  },
  {
    name: "publish_article",
    description:
      "Publica no site WordPress o artigo devolvido por create_article. Repasse featured_image_url, meta_title e focus_keyword — sem eles o post sai sem capa e com os campos do Rank Math vazios. Cria como RASCUNHO por padrão. O preflight roda de novo aqui e bloqueia divulgação ausente, afirmação de teste pessoal indevida e link de afiliado que não rastreia. Depois de publicar, confere no próprio site se a capa, os campos de SEO e os dados estruturados sobreviveram, e avisa com o conserto quando algo foi descartado.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        title: { type: "string", description: "Título do artigo." },
        html: { type: "string", description: "O html devolvido por create_article." },
        excerpt: { type: "string", description: "Resumo/meta description." },
        slug: { type: "string", description: "Slug da URL." },
        status: { type: "string", enum: ["draft", "publish", "future"], description: "draft (padrão) cria rascunho; publish publica agora; future agenda — e exige scheduled_at." },
        scheduled_at: { type: "string", description: "Data e hora da publicação agendada, em ISO 8601 (ex.: 2026-08-15T09:00:00-03:00). Informar isto já agenda, mesmo sem status='future'." },
        categories: { type: "array", items: { type: "string" }, description: "Nomes das categorias — são criadas se não existirem." },
        tags: { type: "array", items: { type: "string" }, description: "Nomes das tags." },
        affiliate: { type: "boolean", description: "true quando o artigo tem link de afiliado — força a divulgação obrigatória." },
        experience: { type: "string", enum: ["research", "hands_on"], description: "O mesmo valor usado no create_article." },
        featured_image_url: { type: "string", description: "URL da imagem de capa (o create_article devolve em featured_image_url). Vira a imagem destacada do post." },
        meta_title: { type: "string", description: "Título de SEO (rank_math_title / Yoast). Diferente do título do artigo, e limitado a ~60 caracteres." },
        focus_keyword: { type: "string", description: "Palavra-chave principal (rank_math_focus_keyword) — é o que o plugin usa para pontuar o texto." },
      },
      required: ["site_id", "title", "html"],
      additionalProperties: false,
    },
  },
  {
    name: "list_wordpress_posts",
    description:
      "Lista posts de um site WordPress conectado (id, título, status, slug, url, data) — inclui rascunhos. Diferente de list_sites, que só lista os sites: use isto para achar o post_id antes de editar ou excluir com update_wordpress_post/delete_wordpress_post.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        search: { type: "string", description: "Filtrar por texto no título/conteúdo (opcional)." },
        status: { type: "string", enum: ["publish", "draft", "future", "pending", "private", "any"], description: "Filtrar por status (opcional)." },
        per_page: { type: "number", description: "Resultados por página (padrão 20)." },
        page: { type: "number", description: "Página (padrão 1)." },
      },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_wordpress_post",
    description: "Lê o conteúdo completo (título, html cru, excerpt, categorias, tags) de um post já publicado — use antes de editar, para saber o que já está no ar.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        post_id: { type: "number", description: "Id do post (via list_wordpress_posts)." },
      },
      required: ["site_id", "post_id"],
      additionalProperties: false,
    },
  },
  {
    name: "update_wordpress_post",
    description:
      "Edita um post JÁ PUBLICADO (título, conteúdo html, excerpt, slug, status, categorias, tags, reagendamento) — diferente de publish_article, que só cria posts novos como rascunho. Passe apenas os campos que quer mudar; o resto do post fica como está.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        post_id: { type: "number", description: "Id do post (via list_wordpress_posts ou get_wordpress_post)." },
        title: { type: "string", description: "Novo título (opcional)." },
        content: { type: "string", description: "Novo conteúdo em HTML (opcional) — substitui o corpo inteiro do post." },
        excerpt: { type: "string", description: "Novo resumo/meta description (opcional)." },
        slug: { type: "string", description: "Novo slug da URL (opcional — muda o link do post)." },
        status: { type: "string", enum: ["publish", "draft", "future", "pending", "private"], description: "Novo status (opcional)." },
        categories: { type: "array", items: { type: "string" }, description: "Nomes de categoria (opcional) — cria a que não existir, substitui as categorias atuais." },
        tags: { type: "array", items: { type: "string" }, description: "Nomes de tag (opcional) — substitui as tags atuais." },
        scheduled_at: { type: "string", description: "Data/hora ISO 8601 — use junto de status='future' para reagendar." },
      },
      required: ["site_id", "post_id"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_wordpress_post",
    description: "Exclui um post do WordPress. Por padrão manda pra lixeira (recuperável); force=true apaga em definitivo.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        post_id: { type: "number", description: "Id do post (via list_wordpress_posts)." },
        force: { type: "boolean", description: "true para apagar em definitivo, pulando a lixeira (padrão: false)." },
      },
      required: ["site_id", "post_id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_wordpress_plugins",
    description: "Lista os plugins instalados num site WordPress (nome, identificador, se está ativo).",
    inputSchema: {
      type: "object",
      properties: { site_id: { type: "string", description: "Id do site (use list_sites)." } },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "install_wordpress_plugin",
    description: `Instala e ativa um plugin do WordPress.org — restrito a uma lista vetada de plugins conhecidos e seguros (não instala plugin arbitrário/pago/de terceiros): ${Object.entries(VETTED_PLUGINS).map(([slug, label]) => `${slug} (${label})`).join(", ")}. Precisa que o usuário conectado seja Administrador e que a hospedagem não bloqueie modificação de arquivos (DISALLOW_FILE_MODS).`,
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        slug: { type: "string", enum: Object.keys(VETTED_PLUGINS), description: "Slug do plugin no WordPress.org — só os da lista vetada." },
      },
      required: ["site_id", "slug"],
      additionalProperties: false,
    },
  },
  {
    name: "activate_wordpress_plugin",
    description: "Ativa um plugin já instalado no site.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        plugin: { type: "string", description: "Identificador pasta/arquivo.php do plugin (via list_wordpress_plugins)." },
      },
      required: ["site_id", "plugin"],
      additionalProperties: false,
    },
  },
  {
    name: "deactivate_wordpress_plugin",
    description: "Desativa um plugin instalado no site, sem desinstalar.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        plugin: { type: "string", description: "Identificador pasta/arquivo.php do plugin (via list_wordpress_plugins)." },
      },
      required: ["site_id", "plugin"],
      additionalProperties: false,
    },
  },
  {
    name: "update_wordpress_seo",
    description:
      "Define os campos de SEO do Rank Math/Yoast (título, meta description, palavra-chave focal, URL canônica) direto num post já publicado — publish_article só grava isso na hora de criar. Precisa que o site tenha registrado os campos para REST (mesmo aviso/conserto do publish_article: rank_math_snippet volta preenchido quando falta).",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        post_id: { type: "number", description: "Id do post (via list_wordpress_posts)." },
        title: { type: "string", description: "Título de SEO (rank_math_title / Yoast, ~60 caracteres)." },
        description: { type: "string", description: "Meta description (rank_math_description)." },
        focus_keyword: { type: "string", description: "Palavra-chave principal (rank_math_focus_keyword)." },
        canonical_url: { type: "string", description: "URL canônica, se diferente da URL do post (opcional)." },
      },
      required: ["site_id", "post_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_wordpress_robots_txt",
    description:
      "Lê o robots.txt efetivo do site (custom, se já configurado, ou o padrão do WordPress). Precisa do conector instalado (wordpress-connector/postmulti-connector.php em wp-content/mu-plugins/) — sem ele, devolve erro pedindo pra instalar.",
    inputSchema: {
      type: "object",
      properties: { site_id: { type: "string", description: "Id do site (use list_sites)." } },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "update_wordpress_robots_txt",
    description:
      "Substitui o conteúdo do robots.txt do site — útil pra liberar explicitamente crawlers de IA (GPTBot, ClaudeBot, PerplexityBot, Google-Extended) ou bloquear rotas específicas. Precisa do conector instalado (ver get_wordpress_robots_txt).",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        content: { type: "string", description: "Conteúdo completo do novo robots.txt." },
      },
      required: ["site_id", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "get_wordpress_rank_math_options",
    description:
      "Lê as opções gerais do Rank Math salvas no site (organização/pessoa, nome, logo, perfis sociais/sameAs — schema de identidade do site inteiro, diferente da meta por post de update_wordpress_seo). Use antes de gravar, para conferir os nomes de campo reais já em uso no site. Precisa do conector instalado (wordpress-connector/postmulti-connector.php em wp-content/mu-plugins/) — sem ele, devolve erro pedindo pra instalar.",
    inputSchema: {
      type: "object",
      properties: { site_id: { type: "string", description: "Id do site (use list_sites)." } },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "update_wordpress_rank_math_options",
    description:
      "Grava campos nas opções gerais do Rank Math (organização/pessoa, nome, logo, perfis sociais/sameAs para o schema de identidade — Knowledge Graph). Faz merge com o que já existe no site (nunca apaga outras configurações de SEO já feitas) e devolve o array completo salvo, para conferência. Use get_wordpress_rank_math_options antes para confirmar os nomes de campo certos.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        titles: {
          type: "object",
          description: "Campos a gravar na option 'rank-math-options-titles' (ex.: knowledgegraph_type, knowledgegraph_name, knowledgegraph_logo).",
          additionalProperties: true,
        },
        general: {
          type: "object",
          description: "Campos a gravar na option 'rank-math-options-general' (ex.: social_url_facebook, social_url_instagram, social_url_youtube).",
          additionalProperties: true,
        },
        sitemap: {
          type: "object",
          description: "Campos a gravar na option 'rank-math-options-sitemap' (ex.: os que ligam o módulo de sitemap de notícias do Rank Math PRO).",
          additionalProperties: true,
        },
      },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_wordpress_plugin_options",
    description:
      "Lê uma ou mais options do WordPress pelo nome exato (wp_options) — serve pra configurar QUALQUER plugin instalado, não só o Rank Math, desde que ele guarde a própria configuração como uma option (é o caso da maioria: WP-Optimize, Akismet, WP Super Cache etc.). Use antes de gravar, pra ver o formato/valores já salvos. Options do núcleo do WordPress (endereço do site, tema, plugins ativos, permalinks) são bloqueadas por segurança e voltam com blocked:true. Precisa do conector instalado (wordpress-connector/postmulti-connector.php em wp-content/mu-plugins/, versão 1.3.0+).",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        names: { type: "array", items: { type: "string" }, description: "Nome(s) exato(s) da option a ler, como o plugin salvou no wp_options (ex.: 'wpo_cache_config')." },
      },
      required: ["site_id", "names"],
      additionalProperties: false,
    },
  },
  {
    name: "update_wordpress_plugin_options",
    description:
      "Grava uma ou mais options do WordPress pelo nome exato — configura qualquer plugin cuja configuração viva em wp_options. Por padrão faz merge raso com o que já existe quando o valor é um objeto (nunca apaga o resto da configuração); passe merge:false pra substituir o valor inteiro. Options do núcleo do WordPress são bloqueadas e voltam com blocked:true, sem gravar nada. Use get_wordpress_plugin_options antes pra confirmar o nome e o formato certos.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        options: { type: "object", description: "Objeto { nome_da_option: valor } a gravar.", additionalProperties: true },
        merge: { type: "boolean", description: "true (padrão) faz merge raso com o valor já salvo quando ambos são objeto; false substitui o valor inteiro." },
      },
      required: ["site_id", "options"],
      additionalProperties: false,
    },
  },
  {
    name: "ping_indexnow",
    description:
      "Avisa o IndexNow (Bing, Yandex, Seznam, Naver — não cobre o Google) que uma ou mais URLs já publicadas mudaram, pra indexação mais rápida do que esperar o rastreador passar sozinho. publish_article já chama isso automaticamente ao publicar; use esta ferramenta para reenviar posts antigos ou depois de editar um post com update_wordpress_post. Precisa do conector instalado (a chave de verificação é gerada e servida por ele).",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        urls: { type: "array", items: { type: "string" }, description: "URLs já publicadas no site para reenviar ao IndexNow." },
      },
      required: ["site_id", "urls"],
      additionalProperties: false,
    },
  },
  {
    name: "list_wordpress_pages",
    description:
      "Lista as Páginas de um site WordPress (id, título, url) — diferente de list_wordpress_posts, que lista Posts/artigos. Use para checar se já existe uma página institucional (ex.: 'Sobre', 'Política Editorial') antes de criar outra igual.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        search: { type: "string", description: "Filtrar por texto no título (opcional)." },
      },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "create_wordpress_page",
    description:
      "Cria uma Página institucional (não um Post/artigo) — sem data de publicação em destaque, sem categoria/tag, fora do sitemap de notícias. É o tipo certo para 'Sobre', 'Política Editorial/Correções' e páginas de contato, que o Google News exige para aceitar um site como publicação confiável.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        title: { type: "string", description: "Título da página." },
        html: { type: "string", description: "Conteúdo em HTML." },
        slug: { type: "string", description: "Slug da URL (opcional)." },
        status: { type: "string", enum: ["draft", "publish"], description: "Padrão: draft." },
      },
      required: ["site_id", "title", "html"],
      additionalProperties: false,
    },
  },
  {
    name: "get_wordpress_page",
    description: "Lê o conteúdo completo de uma Página (título, html cru, slug) — use antes de editar, para saber o que já está publicado.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        page_id: { type: "number", description: "Id da página (via list_wordpress_pages)." },
      },
      required: ["site_id", "page_id"],
      additionalProperties: false,
    },
  },
  {
    name: "update_wordpress_page",
    description: "Edita uma Página já existente (título, conteúdo html, slug, status). Passe apenas os campos que quer mudar.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        page_id: { type: "number", description: "Id da página (via list_wordpress_pages)." },
        title: { type: "string", description: "Novo título (opcional)." },
        html: { type: "string", description: "Novo conteúdo em HTML (opcional) — substitui o corpo inteiro." },
        slug: { type: "string", description: "Novo slug (opcional)." },
        status: { type: "string", enum: ["draft", "publish"], description: "Novo status (opcional)." },
      },
      required: ["site_id", "page_id"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_wordpress_page",
    description: "Exclui uma Página. Por padrão manda pra lixeira (recuperável); force=true apaga em definitivo.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        page_id: { type: "number", description: "Id da página (via list_wordpress_pages)." },
        force: { type: "boolean", description: "true para apagar em definitivo, pulando a lixeira (padrão: false)." },
      },
      required: ["site_id", "page_id"],
      additionalProperties: false,
    },
  },
  {
    name: "set_wordpress_favicon",
    description:
      "Define o favicon/ícone do site (o que aparece na aba do navegador e nos favoritos). Gere ou hospede a imagem antes (generate_image ou upload_media) e passe a URL resultante aqui — o WordPress recorta/redimensiona sozinho a partir dela.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        image_url: { type: "string", description: "URL de uma imagem quadrada (idealmente 512x512 ou maior)." },
      },
      required: ["site_id", "image_url"],
      additionalProperties: false,
    },
  },
  {
    name: "list_wordpress_categories",
    description: "Lista as categorias do site (id, nome, slug, quantidade de posts) — use antes de montar um Menu ou rodapé com links de categoria, ou antes de criar uma nova para não duplicar.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        search: { type: "string", description: "Filtrar por texto no nome (opcional)." },
      },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "create_wordpress_category",
    description: "Cria uma categoria no site.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        name: { type: "string", description: "Nome da categoria." },
        slug: { type: "string", description: "Slug da URL (opcional — o WordPress gera a partir do nome se faltar)." },
        parent_id: { type: "number", description: "Id da categoria pai, para criar uma subcategoria (opcional)." },
        description: { type: "string", description: "Descrição da categoria (opcional)." },
      },
      required: ["site_id", "name"],
      additionalProperties: false,
    },
  },
  {
    name: "list_wordpress_menus",
    description: "Lista os menus de navegação já criados no site (id, nome, slug).",
    inputSchema: {
      type: "object",
      properties: { site_id: { type: "string", description: "Id do site (use list_sites)." } },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "create_wordpress_menu",
    description: "Cria um menu de navegação vazio no site — depois use add_wordpress_menu_item para colocar links dentro dele, e set_wordpress_menu_location para exibi-lo no cabeçalho/rodapé do tema.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        name: { type: "string", description: "Nome do menu (ex.: 'Menu Principal', 'Rodapé')." },
      },
      required: ["site_id", "name"],
      additionalProperties: false,
    },
  },
  {
    name: "list_wordpress_menu_items",
    description: "Lista os itens (links) já dentro de um menu, na ordem atual.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        menu_id: { type: "number", description: "Id do menu (via list_wordpress_menus)." },
      },
      required: ["site_id", "menu_id"],
      additionalProperties: false,
    },
  },
  {
    name: "add_wordpress_menu_item",
    description:
      "Adiciona um link a um menu já existente. Para linkar uma Página/Post use type='post_type' com object='page' (ou 'post') e object_id=<id, via list_wordpress_pages/list_wordpress_posts>. Para linkar uma categoria/tag use type='taxonomy' com object='category' (ou 'post_tag') e object_id=<id, via list_wordpress_categories>. Para um link qualquer (externo ou uma URL manual) use type='custom' com url. Repita a chamada para cada item — a ordem de chegada normalmente vira a ordem de exibição; use 'order' para forçar uma posição.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        menu_id: { type: "number", description: "Id do menu (via list_wordpress_menus)." },
        title: { type: "string", description: "Texto do link como aparece no menu." },
        type: { type: "string", enum: ["custom", "post_type", "taxonomy"], description: "Tipo do item. Padrão: 'custom'." },
        url: { type: "string", description: "Obrigatório quando type='custom'." },
        object: { type: "string", description: "'page'/'post' (type=post_type) ou 'category'/'post_tag' (type=taxonomy)." },
        object_id: { type: "number", description: "Id da página/post/categoria — obrigatório quando type != 'custom'." },
        parent_id: { type: "number", description: "Id de outro item deste menu, para criar um submenu (opcional)." },
        order: { type: "number", description: "Posição do item no menu (opcional)." },
      },
      required: ["site_id", "menu_id", "title"],
      additionalProperties: false,
    },
  },
  {
    name: "list_wordpress_menu_locations",
    description: "Lista as localizações de menu que o TEMA ATIVO registrou (ex.: 'primary' para o cabeçalho, 'footer' para o rodapé — os nomes exatos variam por tema) e qual menu está atribuído a cada uma hoje.",
    inputSchema: {
      type: "object",
      properties: { site_id: { type: "string", description: "Id do site (use list_sites)." } },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "set_wordpress_menu_location",
    description: "Atribui um menu a uma localização do tema (ex.: colocar o 'Menu Principal' no cabeçalho, ou o 'Rodapé' na localização de rodapé) — use list_wordpress_menu_locations antes para saber os nomes de localização que o tema ativo aceita.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        menu_id: { type: "number", description: "Id do menu (via list_wordpress_menus)." },
        location: { type: "string", description: "Nome da localização (via list_wordpress_menu_locations)." },
      },
      required: ["site_id", "menu_id", "location"],
      additionalProperties: false,
    },
  },
  {
    name: "list_wordpress_sidebars",
    description: "Lista as áreas de widget (sidebars) registradas pelo tema ativo — normalmente inclui uma de rodapé. Só cobre temas clássicos com sidebar; um tema de bloco (FSE) pode não ter nenhuma.",
    inputSchema: {
      type: "object",
      properties: { site_id: { type: "string", description: "Id do site (use list_sites)." } },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "add_wordpress_footer_widget",
    description:
      "Adiciona um bloco de HTML numa área de widget do site (use list_wordpress_sidebars para achar o id da área de rodapé). Serve para montar um rodapé completo: copyright, links de contato, redes sociais, atalhos de categoria — monte o HTML e chame esta ferramenta uma vez por bloco que quiser no rodapé.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        sidebar_id: { type: "string", description: "Id da área de widget (via list_wordpress_sidebars)." },
        html: { type: "string", description: "Conteúdo em HTML do widget." },
      },
      required: ["site_id", "sidebar_id", "html"],
      additionalProperties: false,
    },
  },
  {
    name: "list_theme_files",
    description: "Lista os arquivos do tema ATIVO do site (caminho, tamanho, data). Exige o conector instalado e um usuário com permissão de editar temas.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        types: { type: "array", items: { type: "string" }, description: "Extensões a listar (padrão: php, css, js)." },
      },
      required: ["site_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_theme_file",
    description: "Lê o conteúdo completo de um arquivo do tema ativo — use antes de update_theme_file, para editar a partir do que já existe em vez de reescrever do zero.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        path: { type: "string", description: "Caminho relativo à pasta do tema (via list_theme_files), ex.: 'functions.php' ou 'inc/custom.css'." },
      },
      required: ["site_id", "path"],
      additionalProperties: false,
    },
  },
  {
    name: "update_theme_file",
    description:
      "Grava o conteúdo COMPLETO (não um diff) de um arquivo do tema ativo — cria o arquivo se ainda não existir. ATENÇÃO: um erro num arquivo .php pode derrubar o site inteiro (tela branca); o conector roda uma checagem de sintaxe antes de gravar e recusa quando não compila, mas ainda assim use com cautela — leia o arquivo com get_theme_file antes de editar, mude só o necessário, e prefira testar num site de staging quando o tema for algo crítico. A resposta traz o conteúdo anterior (previous_content) para permitir reverter manualmente se algo sair errado visualmente mesmo com PHP válido.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "string", description: "Id do site (use list_sites)." },
        path: { type: "string", description: "Caminho relativo à pasta do tema, ex.: 'functions.php' ou 'footer.php'. Extensões aceitas: php, css, js, txt." },
        content: { type: "string", description: "Conteúdo NOVO e COMPLETO do arquivo." },
      },
      required: ["site_id", "path", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "get_video_job",
    description: "Consulta o andamento de uma edição iniciada com edit_video. Quando status='done', video_url traz o vídeo final pronto pra publicar com create_post.",
    inputSchema: {
      type: "object",
      properties: {
        job_id: { type: "string", description: "O job_id devolvido por edit_video." },
      },
      required: ["job_id"],
      additionalProperties: false,
    },
  },
  {
    name: "generate_talking_video",
    description:
      "Combina uma imagem (personagem/objeto) com um áudio de narração num vídeo com lip-sync via Kie.ai InfiniteTalk — mesmo motor da página Talking Objects do app. Gere a imagem com generate_image e o áudio com generate_speech antes, se ainda não tiver URLs prontas. Pode levar de 1 a 3 minutos.",
    inputSchema: {
      type: "object",
      properties: {
        image_url: { type: "string", description: "URL da imagem do personagem/objeto (via generate_image ou já hospedada)." },
        audio_url: { type: "string", description: "URL do áudio de narração (via generate_speech ou já hospedado)." },
        prompt: { type: "string", description: "Instrução opcional sobre o movimento/expressão desejada." },
      },
      required: ["image_url", "audio_url"],
      additionalProperties: false,
    },
  },
  {
    name: "list_profiles",
    description:
      "Lista os perfis (workspaces por cliente/marca) e qual está ativo. O perfil ativo é compartilhado com o app: só as contas dele aparecem em list_accounts e são usadas ao publicar.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "set_active_profile",
    description:
      "Troca o perfil ativo. Passe 'all' para voltar a enxergar todas as contas. A troca vale também para o app — a seleção é a mesma.",
    inputSchema: {
      type: "object",
      properties: {
        profile_id: { type: "string", description: "ID do perfil (via list_profiles), ou 'all' para todas as contas." },
      },
      required: ["profile_id"],
      additionalProperties: false,
    },
  },
  {
    name: "create_profile",
    description: "Cria um perfil novo (ex: um cliente ou marca). As contas são atribuídas depois com assign_accounts_to_profile.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string", description: "Nome do perfil." } },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_profile",
    description: "Exclui um perfil. As contas dele apenas ficam sem perfil — nenhuma conta é desconectada ou removida.",
    inputSchema: {
      type: "object",
      properties: { profile_id: { type: "string", description: "ID do perfil (via list_profiles)." } },
      required: ["profile_id"],
      additionalProperties: false,
    },
  },
  {
    name: "assign_accounts_to_profile",
    description: "Move contas para um perfil (ou tira de qualquer perfil, passando profile_id null).",
    inputSchema: {
      type: "object",
      properties: {
        account_ids: { type: "array", items: { type: "string" }, description: "IDs das contas (via list_accounts)." },
        profile_id: { type: "string", description: "ID do perfil de destino. Omita ou passe null para tirar as contas de qualquer perfil." },
        source: {
          type: "string",
          enum: ["zernio", "meta", "youtube", "linkedin"],
          description: "De onde vêm as contas (padrão: zernio, que é o list_accounts principal).",
        },
      },
      required: ["account_ids"],
      additionalProperties: false,
    },
  },
  {
    name: "scrape_url",
    description:
      "Extrai o conteúdo limpo (título + texto) de uma página da web, via Jina AI, Firecrawl, Tavily ou Exa — a Central de Scraping do app. Útil para trazer o conteúdo de um artigo/página para usar como base de um post.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "URL da página a extrair." },
        provider: { type: "string", enum: [...PROVIDERS], description: "Provedor específico. Omitir para escolha automática (com fallback)." },
      },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: "search_web",
    description:
      "Pesquisa na web (não uma URL específica) via Jina AI, Firecrawl, Tavily ou Exa, retornando título, link e um trecho de conteúdo de cada resultado.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Palavra-chave ou pergunta a pesquisar." },
        topic: {
          type: "string",
          enum: ["web", "news", "finance"],
          description: "Foco da busca: web (padrão), news (notícias recentes) ou finance (mercado/cotações).",
        },
        provider: { type: "string", enum: [...PROVIDERS], description: "Provedor específico. Omitir para escolha automática (com fallback)." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "list_automations",
    description:
      "Lista as automações configuradas na página Automações do app: nome, gatilho, ação (repost nativo ou webhook n8n), se está ativa, e quantas vezes já disparou.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "create_automation",
    description:
      "Cria uma automação (equivalente a criar um 'Fluxo' na página Automações do app). 'repost': sempre que um post for publicado (por este MCP ou pelo app), republica automaticamente nas contas de destino informadas (via list_accounts). 'webhook': entrega o evento de publicação a uma URL de Webhook (n8n, Zapier, Make, etc.).",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nome do fluxo." },
        trigger: {
          type: "string",
          enum: ["post_published", "post_scheduled"],
          description: "Quando disparar: post publicado agora, ou post agendado. Para action='repost', use 'post_published'.",
        },
        action: {
          type: "string",
          enum: ["webhook", "repost"],
          description: "'repost' republica nativamente em outras contas; 'webhook' chama uma URL externa.",
        },
        webhook_url: { type: "string", description: "URL do Webhook — obrigatório quando action='webhook'." },
        repost_account_ids: {
          type: "array",
          items: { type: "string" },
          description: "IDs de contas de destino (via list_accounts) — obrigatório quando action='repost'. Contas que já receberam o post original são ignoradas automaticamente no disparo.",
        },
        is_active: { type: "boolean", description: "Ativar imediatamente (padrão: true)." },
      },
      required: ["name", "trigger", "action"],
      additionalProperties: false,
    },
  },
  {
    name: "set_automation_active",
    description: "Ativa ou pausa uma automação existente (equivalente ao interruptor na página Automações do app).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "ID da automação (via list_automations)." },
        is_active: { type: "boolean", description: "true para ativar, false para pausar." },
      },
      required: ["id", "is_active"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_automation",
    description: "Exclui uma automação existente.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "ID da automação (via list_automations)." },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_video_projects",
    description: "Lista os projetos do HyperFrames Studio.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "create_video_project",
    description: "Cria um projeto no HyperFrames Studio. Envie html apenas quando a composição já estiver pronta.",
    inputSchema: { type: "object", properties: { title: { type: "string" }, template_id: { type: "string" }, aspect_ratio: { type: "string" }, fps: { type: "number" }, html: { type: "string" } }, additionalProperties: false },
  },
  {
    name: "update_video_project",
    description: "Atualiza a composição ou dados de um projeto do HyperFrames Studio.",
    inputSchema: { type: "object", properties: { project_id: { type: "string" }, title: { type: "string" }, template_id: { type: "string" }, aspect_ratio: { type: "string" }, fps: { type: "number" }, html: { type: "string" } }, required: ["project_id"], additionalProperties: false },
  },
  {
    name: "render_video",
    description: "Inicia a renderização de um projeto HyperFrames e retorna o job imediatamente.",
    inputSchema: { type: "object", properties: { project_id: { type: "string" }, quality: { type: "string", description: "draft, standard ou high" } }, required: ["project_id"], additionalProperties: false },
  },
  {
    name: "get_render_status",
    description: "Consulta o andamento ou o vídeo final de um render HyperFrames.",
    inputSchema: { type: "object", properties: { job_id: { type: "string" } }, required: ["job_id"], additionalProperties: false },
  },
  {
    name: "cancel_render",
    description:
      "Interrompe um render do HyperFrames e impede as retentativas automáticas dele. Sem isto, um render que morreu ainda tenta sozinho até três vezes, cada ciclo levando até vinte e cinco minutos e segurando uma das três instâncias de container. Não desfaz um render concluído.",
    inputSchema: { type: "object", properties: { job_id: { type: "string" } }, required: ["job_id"], additionalProperties: false },
  },
  {
    name: "generate_hyperframes_image",
    description: "Gera uma imagem realista no Seedream e devolve sua URL segura no R2, pronta para usar numa cena do HyperFrames Studio.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Descrição detalhada da imagem." },
        image_urls: { type: "array", items: { type: "string" }, maxItems: 10, description: "Referências oficiais dos personagens, cenário e objetos para compor a imagem de cena." },
        ratio: { type: "string", enum: ["9:16", "16:9", "1:1", "4:5"], description: "Proporção; padrão 9:16." },
        model: { type: "string", enum: ["seedream-4-5-251128", "seedream-4-0-250828"], description: "Modelo Seedream; padrão seedream-4-5-251128." },
      },
      required: ["prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "generate_hyperframes_video",
    description: "Inicia uma cena de vídeo no Seedance e devolve job_id imediatamente. Use get_hyperframes_media_status até obter a URL segura no R2.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Descrição da cena, movimento e estilo." },
        image_urls: { type: "array", items: { type: "string" }, maxItems: 9, description: "Com image_role=first_frame (padrão): exatamente o quadro inicial revisado. Com image_role=reference_image (só Seedance 2.0/2.5): até 9 fotos oficiais do elenco." },
        image_role: { type: "string", enum: ["first_frame", "reference_image"], description: "first_frame anima o quadro revisado; reference_image usa as fotos como identidade (Seedance 2.x). Os dois não se combinam." },
        audio_urls: { type: "array", items: { type: "string" }, maxItems: 3, description: "Até 3 áudios de voz de referência (Seedance 2.x). Só com image_role=reference_image." },
        ratio: { type: "string", enum: ["9:16", "16:9", "1:1", "4:5"], description: "Proporção; padrão 9:16." },
        duration: { type: "number", minimum: 4, maximum: 30, description: "Duração em segundos: Seedance 1.x 4–12, 2.0 4–15, 2.5 4–30; padrão 5." },
        model: { type: "string", enum: SERIES_BYTEPLUS_VIDEO_MODELS.map((model) => model.id), description: `Modelo Seedance BytePlus; padrão seedance-1-5-pro-251215. Opções: ${SERIES_BYTEPLUS_VIDEO_MODELS.map((model) => model.label).join("; ")}.` },
        generate_audio: { type: "boolean", description: "Ativa fala e lip-sync nativos (Seedance 1.5 e 2.x); padrão false." },
      },
      required: ["prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "get_hyperframes_media_status",
    description: "Consulta uma geração BytePlus do HyperFrames. Quando o status for completed, a resposta contém a URL segura da mídia no R2.",
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "string", description: "ID retornado por generate_hyperframes_video ou generate_hyperframes_image." } },
      required: ["job_id"],
      additionalProperties: false,
    },
  },

  {
    name: "generate_hyperframes_narration",
    description:
      "Gera uma narração pt-BR gratuita pelo HyperFrames Studio, guarda o MP3 no R2 e devolve audio_url, duração real e legendas sincronizadas. Use o resultado em create_hyperframes_composition para montar e renderizar o vídeo completo.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Texto exato que será falado (até 4.000 caracteres)." },
        voice: { type: "string", enum: ["francisca", "antonio", "thalita"], description: "Voz pt-BR; padrão francisca." },
        duration_seconds: {
          type: "number",
          description: "Duração do vídeo. Quando informada, a fala é encaixada nela: o texto que não couber é cortado (text_used devolve o que foi falado) e use a MESMA duração em create_hyperframes_composition.",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "create_hyperframes_composition",
    description:
      "Monta um projeto pronto do HyperFrames Studio sem precisar escrever HTML. Para vídeo com voz e legenda, chame primeiro generate_hyperframes_narration e passe audio_url, narration_seconds e captions retornados. Depois use render_video com o project_id.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Título do vídeo/projeto." },
        duration_seconds: { type: "number", minimum: 2, maximum: 120, description: "Duração planejada do vídeo." },
        aspect_ratio: { type: "string", enum: ["9:16", "16:9", "1:1", "4:5"], description: "Padrão 9:16." },
        template_id: { type: "string", enum: ["news-vertical-v1", "product-review-v1", "short-video-v1", "article-to-video-v1"], description: "Padrão short-video-v1." },
        fps: { type: "number", enum: [24, 30], description: "Padrão 30." },
        subtitle: { type: "string" },
        brand: { type: "string" },
        cta: { type: "string" },
        narration_url: { type: "string", description: "audio_url devolvida por generate_hyperframes_narration." },
        narration_seconds: { type: "number", description: "seconds devolvido por generate_hyperframes_narration." },
        captions: {
          type: "array",
          description: "captions devolvidas por generate_hyperframes_narration; preserva a sincronia da fala.",
          items: {
            type: "object",
            properties: { texto: { type: "string" }, inicio: { type: "number" }, fim: { type: "number" } },
            required: ["texto", "inicio", "fim"],
            additionalProperties: false,
          },
        },
        music_url: { type: "string", description: "URL pública opcional de música. A música é mixada sob a narração." },
        scenes: {
          type: "array",
          description: "Uma ou mais cenas. Use media_url gerada por generate_hyperframes_image ou enviada à Biblioteca.",
          items: {
            type: "object",
            properties: {
              headline: { type: "string" },
              body: { type: "string" },
              media_url: { type: "string" },
              media_type: { type: "string", enum: ["image", "video"] },
              media_fit: { type: "string", enum: ["cover", "contain"] },
              layout: { type: "string", enum: ["media-fullscreen", "media-top", "split-media-text", "headline-overlay", "breaking-news", "closing-card"] },
              motion: {
                type: "string",
                enum: [
                  "panLeft",
                  "panRight",
                  "panUp",
                  "panDown",
                  "kenBurns",
                  "zoomPan",
                  "pushIn",
                  "pullOut",
                  "zoomIn",
                  "zoomOut",
                  "drift",
                  "parallax",
                  "cinematicoAleatorio",
                  "fadeIn",
                  "fadeOut",
                  "slideUp",
                  "slideLeft",
                  "slideRight",
                  "scaleIn",
                  "zoomSlow",
                ],
                description: "Movimento de câmera da imagem na cena (panLeft, panRight, panUp, panDown, kenBurns, zoomPan, pushIn, pullOut).",
              },
              transition: { type: "string", enum: ["fade", "crossfade", "slide", "zoom"] },
            },
            additionalProperties: false,
          },
        },
      },
      required: ["title", "duration_seconds", "scenes"],
      additionalProperties: false,
    },
  },
  {
    name: "analyze_viral_opportunity",
    description: "Avalia uma oportunidade editorial com as notas INFORMADAS (0-100) e salva no histórico da conta. Não pesquisa nem gasta crédito. Para a IA pesquisar o tema na web e sugerir as notas com fontes reais, use research_viral_opportunity.",
    inputSchema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "Tema da oportunidade." },
        niche: { type: "string", description: "Nicho." },
        country: { type: "string", description: "País ou mercado." },
        platform: { type: "string", description: "Plataforma-alvo." },
        signals: { type: "object", properties: { growth: { type: "number" }, competition: { type: "number" }, freshness: { type: "number" }, formatFit: { type: "number" }, evidenceQuality: { type: "number" } }, required: ["growth","competition","freshness","formatFit","evidenceQuality"], additionalProperties: false },
        source_urls: { type: "array", items: { type: "string" }, description: "Somente URLs públicas https autorizadas (opcional)." },
        language: { type: "string", enum: ["pt-BR", "pt-PT", "en", "es", "fr", "ht"], description: "Idioma do público (padrão: o do país)." },
      },
      required: ["topic","niche","country","platform","signals"],
      additionalProperties: false,
    },
  },
  {
    name: "research_viral_opportunity",
    description: "Inteligência Viral com pesquisa: procura o tema na web com as chaves de busca da conta (Jina/Firecrawl/Tavily/Exa), lê as páginas indicadas em source_urls e devolve as cinco notas sugeridas com o porquê de cada uma, um resumo, as FONTES reais encontradas e três ideias originais no idioma do público. Salva no histórico. Gasta crédito de busca e de IA; use analyze_viral_opportunity quando a pessoa já tiver as notas.",
    inputSchema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "Tema da oportunidade." },
        niche: { type: "string", description: "Nicho." },
        country: { type: "string", description: "País ou mercado." },
        platform: { type: "string", description: "Plataforma-alvo." },
        language: { type: "string", enum: ["pt-BR", "pt-PT", "en", "es", "fr", "ht"], description: "Idioma do público (padrão: o do país)." },
        source_urls: { type: "array", items: { type: "string" }, description: "Até 3 páginas https que a pessoa quer que sejam lidas (opcional)." },
      },
      required: ["topic","niche","country","platform"],
      additionalProperties: false,
    },
  },
  {
    name: "list_viral_opportunities",
    description: "Lista o histórico de oportunidades Viral Intelligence da conta autenticada, sem expor dados de outras contas.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "generate_viral_script",
    description: "Gera briefing e roteiro original a partir de uma oportunidade salva, usando a chave BYOK da conta; não publica nem renderiza.",
    inputSchema: {
      type: "object",
      properties: { opportunity_id: { type: "string", description: "ID retornado por analyze_viral_opportunity ou list_viral_opportunities." } },
      required: ["opportunity_id"],
      additionalProperties: false,
    },
  },
  {
    name: "video_use_edit",
    description:
      "Motor browser-use/video-use para edição programática de vídeos por comando em linguagem natural: constrói inventário de transcrição (~12KB), corta palavras de preenchimento (uhm, ééé, tipo, né), falsos começos e pausas longas, aplica fades de áudio de 30ms anti-pop, gera legendas dinâmicas 2-palavras UPPERCASE sincronizadas, aplica Color Grading ASC CDL / FFmpeg e retorna EDL + relatório de auto-avaliação.",
    inputSchema: {
      type: "object",
      properties: {
        transcript_text: {
          type: "string",
          description: "Transcrição bruta da fala ou roteiro do vídeo (se omitida, usa exemplo demonstrativo).",
        },
        natural_command: {
          type: "string",
          description:
            "Comando de edição em linguagem natural (ex: 'Remova todos os uhms, gagueiras e pausas > 0.3s, adicione legendas de 2 palavras em UPPERCASE, color grading Teal & Orange e estilo /kinetic-type').",
        },
        source_duration_seconds: {
          type: "number",
          description: "Duração bruta estimada do vídeo em segundos (opcional).",
        },
        words_per_caption: {
          type: "integer",
          enum: [1, 2, 3, 4],
          description: "Palavras por bloco de legenda queimada (padrão video-use: 2).",
        },
        color_grade_id: {
          type: "string",
          enum: [
            "cinema-teal-orange",
            "crisp-studio-b2b",
            "high-contrast-punch",
            "warm-documentary",
            "cyberpunk-neon",
            "neutral-clean",
          ],
          description: "Preset de Color Grading ASC CDL / FFmpeg.",
        },
        motion_style_command: {
          type: "string",
          description: "Comando opcional de Motion Design (ex: /kinetic-type, /neon-glow, /bauhaus).",
        },
      },
      required: ["natural_command"],
      additionalProperties: false,
    },
  },
  {
    name: "create_zero_credit_motion_video",
    description:
      "[MODO ZERO CRÉDITOS DE API] Cria um projeto de vídeo completo no HyperFrames Studio (2s a 60s, em 9:16, 16:9, 1:1 ou 4:5) usando 100% do roteiro/mídia/código gerado pelo provedor onde a Skill está instalada (Gemini Pro, ChatGPT/Codex ou Claude Code/Cowork) + Voz Neural pt-BR 100% gratuita + Smart Cut e legendas de 2 palavras em UPPERCASE do motor video-use + os 28 Comandos de Estilo Motion Design (/kinetic-type, /neon-glow, /particles, /bauhaus, etc.). Não gasta 1 centavo das chaves de API pagas do servidor.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Título do vídeo/projeto (ex: 'Estratégia B2B LinkedIn 2026').",
        },
        script_text: {
          type: "string",
          description:
            "Roteiro completo falado escrito pelo próprio provedor (Claude, Gemini ou ChatGPT/Codex). Será limpo pelo video-use, narrado gratuitamente e transformado em legendas de 2 palavras em UPPERCASE.",
        },
        aspect_ratio: {
          type: "string",
          enum: ["9:16", "16:9", "1:1", "4:5"],
          description: "Proporção do vídeo: 16:9 (LinkedIn/YouTube), 9:16 (Reels/TikTok/Shorts), 1:1 ou 4:5. Padrão: 9:16.",
        },
        duration_seconds: {
          type: "number",
          minimum: 2,
          maximum: 60,
          description: "Duração em segundos (2 a 60). Se omitida, usa a duração exata da narração gratuita.",
        },
        motion_style_command: {
          type: "string",
          description:
            `Comando de Estilo Motion entre os 28 disponíveis (${MOTION_STYLE_COMMANDS.map((m) => m.command).join(", ")}). Padrão: /kinetic-type.`,
        },
        color_grade_id: {
          type: "string",
          enum: [
            "cinema-teal-orange",
            "crisp-studio-b2b",
            "high-contrast-punch",
            "warm-documentary",
            "cyberpunk-neon",
            "neutral-clean",
          ],
          description: "Preset de Color Grading ASC CDL do video-use.",
        },
        words_per_caption: {
          type: "integer",
          enum: [1, 2, 3, 4],
          description: "Palavras por bloco de legenda queimada em UPPERCASE (padrão video-use: 2).",
        },
        voice: {
          type: "string",
          enum: ["francisca", "antonio", "thalita"],
          description: "Voz neural pt-BR 100% gratuita do HyperFrames Studio. Padrão: francisca.",
        },
        generate_free_narration: {
          type: "boolean",
          description: "Se true (padrão), gera a narração neural pt-BR gratuita e sincroniza o áudio no vídeo.",
        },
        host_media_urls: {
          type: "array",
          items: { type: "string" },
          description:
            "URLs HTTPS de imagens ou vídeos gerados pelo plano mensal do provedor (ex: Gemini Imagen 3/Veo, ChatGPT DALL-E ou SVG do Claude enviados via ingest_host_provider_media).",
        },
        host_motion_spec: {
          type: "object",
          description:
            "Opcional: especificação GSAP MotionComposition ({ version: 1, name, markup, css, timeline }) escrita diretamente pelo cérebro do Claude/Codex/Gemini.",
        },
        auto_render: {
          type: "boolean",
          description: "Se true, inicia imediatamente a renderização MP4 após criar o projeto.",
        },
      },
      required: ["title", "script_text"],
      additionalProperties: false,
    },
  },
  {
    name: "ingest_host_provider_media",
    description:
      "[MODO ZERO CRÉDITOS DE API] Recebe uma imagem, ilustração vetorial SVG, vídeo ou áudio gerado usando o PLANO MENSAL do provedor onde a Skill está instalada (Gemini Pro Imagen 3 / Veo, ChatGPT Plus DALL-E / GPT-4o, ou Claude Code / Cowork SVG/HTML) e hospeda direto na Biblioteca R2 do PostMulti IA, devolvendo media_url pronta para publicar nas redes sociais, artigos WordPress ou vídeos.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Título descritivo da mídia na Biblioteca do PostMulti IA.",
        },
        provider_source: {
          type: "string",
          enum: ["google-gemini", "openai-codex", "chatgpt-plus", "claude-code", "claude-cowork", "hermes-agent"],
          description: "Provedor que gerou a mídia usando seu próprio plano mensal.",
        },
        svg_markup: {
          type: "string",
          description:
            "Código completo <svg>...</svg> desenhado pelo Claude Code/Cowork, Codex ou Gemini. Será convertido e hospedado como imagem pública.",
        },
        base64_data: {
          type: "string",
          description: "Conteúdo binário em base64 da imagem/vídeo/áudio gerado pelo plano mensal do provedor.",
        },
        mime_type: {
          type: "string",
          description: "Tipo MIME (ex: image/png, image/jpeg, image/webp, image/svg+xml, video/mp4). Padrão: image/png.",
        },
        external_url: {
          type: "string",
          description: "URL HTTPS de mídia já gerada externamente pelo provedor para registrar na Biblioteca.",
        },
        folder: {
          type: "string",
          description: "Nome da pasta na Biblioteca de Mídia (padrão: 'Skill Zero Crédito').",
        },
      },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "get_postmulti_ecosystem_map",
    description:
      "[MODO ZERO CRÉDITOS DE API] Retorna o mapa arquitetural completo do aplicativo PostMulti IA: todas as ferramentas, os 28 Comandos de Estilo Motion Design, os 6 presets de Color Grading ASC CDL (video-use), as 10 Personas de Especialista por rede social e os playbooks de execução sem gastar API para Gemini, ChatGPT/Codex e Claude Code/Cowork.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  ...CONTENT_STUDIO_MCP_TOOLS,
  ...SEARCH_CONSOLE_MCP_TOOLS,
];

async function toolHyperframes(env: Env, origin: string, path: string, method = "GET", body?: Record<string, unknown>) {
  if (!env.MCP_ACCESS_TOKEN) throw new Error("MCP_ACCESS_TOKEN não está configurado.");
  if (env.PMIA_ACCOUNT_SCOPE && !env.HYPERFRAMES_SECRET) throw new Error("Configure HYPERFRAMES_SECRET para acessar os projetos desta conta.");
  const response = await fetch(`${origin}/api/hyperframes/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.MCP_ACCESS_TOKEN}`,
      ...(env.PMIA_ACCOUNT_SCOPE ? { "x-pmia-account-scope": env.PMIA_ACCOUNT_SCOPE } : {}),
      ...(env.PMIA_ACCOUNT_SCOPE && env.HYPERFRAMES_SECRET ? { "x-pmia-internal-secret": env.HYPERFRAMES_SECRET } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `HyperFrames respondeu ${response.status}`);
  return data;
}

async function toolHyperframesBytePlus(env: Env, origin: string, body: Record<string, unknown>) {
  if (!env.MCP_ACCESS_TOKEN) throw new Error("MCP_ACCESS_TOKEN não está configurado.");
  if (env.PMIA_ACCOUNT_SCOPE && !env.HYPERFRAMES_SECRET) throw new Error("Configure HYPERFRAMES_SECRET para gerar mídia no escopo desta conta.");
  const response = await fetch(`${origin}/api/hyperframes-byteplus`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.MCP_ACCESS_TOKEN}`, "content-type": "application/json", ...(env.PMIA_ACCOUNT_SCOPE ? { "x-pmia-account-scope": env.PMIA_ACCOUNT_SCOPE } : {}), ...(env.PMIA_ACCOUNT_SCOPE && env.HYPERFRAMES_SECRET ? { "x-pmia-internal-secret": env.HYPERFRAMES_SECRET } : {}) },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `BytePlus respondeu ${response.status}`);
  return data;
}


/** O MCP usa a mesma rota do Studio, portanto voz, cortes de legenda e R2 são idênticos ao modo manual. */
async function toolHyperframesNarration(env: Env, origin: string, body: Record<string, unknown>) {
  if (!env.MCP_ACCESS_TOKEN) throw new Error("MCP_ACCESS_TOKEN não está configurado.");
  const response = await fetch(`${origin}/api/hyperframes-tts`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.MCP_ACCESS_TOKEN}`, "content-type": "application/json", ...(env.PMIA_ACCOUNT_SCOPE ? { "x-pmia-account-scope": env.PMIA_ACCOUNT_SCOPE } : {}), ...(env.PMIA_ACCOUNT_SCOPE && env.HYPERFRAMES_SECRET ? { "x-pmia-internal-secret": env.HYPERFRAMES_SECRET } : {}) },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `A narração do HyperFrames respondeu ${response.status}`);
  return data;
}

const MCP_HYPERFRAMES_LAYOUTS = new Set(["media-fullscreen", "media-top", "split-media-text", "headline-overlay", "breaking-news", "closing-card"]);
const MCP_HYPERFRAMES_MOTIONS = new Set([
  "fadeIn",
  "fadeOut",
  "slideUp",
  "slideLeft",
  "slideRight",
  "scaleIn",
  "zoomSlow",
  "panLeft",
  "panRight",
  "panUp",
  "panDown",
  "kenBurns",
  "zoomPan",
  "pushIn",
  "pullOut",
  "zoomIn",
  "zoomOut",
  "drift",
  "parallax",
  "cinematicoAleatorio",
]);
const DEFAULT_SCENE_CAMERA_MOTIONS: NonNullable<TemplateSceneInput["motion"]>[] = [
  "kenBurns",
  "panRight",
  "panUp",
  "panLeft",
  "panDown",
  "zoomPan",
  "pushIn",
  "pullOut",
];
const MCP_HYPERFRAMES_TRANSITIONS = new Set(["fade", "crossfade", "slide", "zoom"]);

function mcpText(value: unknown, max = 300): string | undefined {
  const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return text ? text.slice(0, max) : undefined;
}

function mcpScene(raw: unknown, index = 0): TemplateSceneInput {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const layout = mcpText(source.layout, 40);
  const motion = mcpText(source.motion, 40);
  const transition = mcpText(source.transition, 40);
  const mediaUrl = mcpText(source.media_url, 2000);
  const mediaType = source.media_type === "video" ? "video" : "image";
  const resolvedMotion =
    motion && MCP_HYPERFRAMES_MOTIONS.has(motion)
      ? (motion as TemplateSceneInput["motion"])
      : mediaUrl && mediaType === "image"
        ? DEFAULT_SCENE_CAMERA_MOTIONS[index % DEFAULT_SCENE_CAMERA_MOTIONS.length]
        : undefined;
  return {
    headline: mcpText(source.headline),
    body: mcpText(source.body, 1000),
    mediaUrl,
    mediaType,
    mediaFit: source.media_fit === "contain" ? "contain" : "cover",
    layout: layout && MCP_HYPERFRAMES_LAYOUTS.has(layout) ? (layout as TemplateSceneInput["layout"]) : undefined,
    motion: resolvedMotion,
    transition: transition && MCP_HYPERFRAMES_TRANSITIONS.has(transition) ? (transition as TemplateSceneInput["transition"]) : undefined,
  };
}

/** O mesmo formato que o Studio salva (studioSnapshot), para o projeto abrir como foi criado. */
function estadoDoStudioDoMcp(
  templateId: string,
  aspectRatio: string,
  entrada: {
    title: string;
    subtitle?: string;
    brand?: string;
    cta?: string;
    narrationUrl?: string;
    narrationSeconds?: number;
    musicUrl?: string;
    timedCaptions: Array<{ texto: string; inicio: number; fim: number }>;
    scenes: TemplateSceneInput[];
    durationSeconds: number;
  },
): Record<string, unknown> {
  return {
    version: 1,
    templateId,
    aspectRatio,
    duracao: entrada.durationSeconds,
    title: entrada.title,
    subtitle: entrada.subtitle || "",
    brand: entrada.brand || "",
    cta: entrada.cta || "",
    narrationUrl: entrada.narrationUrl || "",
    narrationSeconds: entrada.narrationSeconds || 0,
    musicUrl: entrada.musicUrl || "",
    legendasCronometradas: entrada.timedCaptions,
    script: entrada.timedCaptions.map((c) => c.texto).join(" "),
    scenes: entrada.scenes.map((cena) => ({ ...cena, query: cena.headline || "" })),
    duracaoPorCena: Math.max(1, Math.round((entrada.durationSeconds / Math.max(1, entrada.scenes.length)) * 10) / 10),
  };
}

function mcpTimedCaptions(value: unknown): Array<{ texto: string; inicio: number; fim: number }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const item = raw as Record<string, unknown>;
    const texto = mcpText(item.texto, 240);
    const inicio = Number(item.inicio);
    const fim = Number(item.fim);
    return texto && Number.isFinite(inicio) && Number.isFinite(fim) && inicio >= 0 && fim > inicio
      ? [{ texto, inicio, fim }]
      : [];
  }).slice(0, 160);
}

async function toolCreateHyperframesComposition(env: Env, origin: string, args: Record<string, unknown>) {
  const title = mcpText(args.title, 160);
  if (!title) throw new Error("Informe o título do vídeo.");
  const durationSeconds = Number(args.duration_seconds);
  if (!Number.isFinite(durationSeconds) || durationSeconds < 2 || durationSeconds > 120) {
    throw new Error("duration_seconds deve estar entre 2 e 120.");
  }
  if (!Array.isArray(args.scenes) || args.scenes.length === 0) {
    throw new Error("Informe ao menos uma cena.");
  }

  const aspectRatio = mcpText(args.aspect_ratio, 10) || "9:16";
  const dimensions =
    aspectRatio === "16:9" ? { width: 1920, height: 1080 } :
    aspectRatio === "1:1" ? { width: 1080, height: 1080 } :
    aspectRatio === "4:5" ? { width: 1080, height: 1350 } :
    { width: 1080, height: 1920 };
  const templateId = mcpText(args.template_id, 80) || "short-video-v1";
  if (!TEMPLATES.some((template) => template.id === templateId)) {
    throw new Error("template_id não é um template do HyperFrames Studio.");
  }

  const narrationSeconds = Number(args.narration_seconds);
  const entrada = {
    title,
    subtitle: mcpText(args.subtitle),
    brand: mcpText(args.brand),
    cta: mcpText(args.cta),
    narrationUrl: mcpText(args.narration_url, 2000),
    narrationSeconds: Number.isFinite(narrationSeconds) && narrationSeconds > 0 ? narrationSeconds : undefined,
    musicUrl: mcpText(args.music_url, 2000),
    timedCaptions: mcpTimedCaptions(args.captions),
    scenes: args.scenes.slice(0, 12).map((s, idx) => mcpScene(s, idx)),
    width: dimensions.width,
    height: dimensions.height,
    durationSeconds: Math.round(durationSeconds * 10) / 10,
  };
  const html = buildComposition(templateId, entrada);

  const projectRes = await toolHyperframes(env, origin, "projects", "POST", {
    title,
    templateId,
    aspectRatio,
    fps: Number(args.fps) === 24 ? 24 : 30,
    html,
    // O Studio remonta a tela a partir deste arquivo. Sem ele, abrir o projeto
    // deixava a duração, as cenas e a narração que já estavam na tela — um
    // vídeo de 30 s aparecia como 60 s, e salvar dali sobrescrevia o vídeo.
    files: { "studio-state.json": JSON.stringify(estadoDoStudioDoMcp(templateId, aspectRatio, entrada)) },
  });

  const qualityGate = {
    aspect_ratio: aspectRatio,
    resolution: `${dimensions.width}x${dimensions.height}`,
    duration_seconds: entrada.durationSeconds,
    scene_count: entrada.scenes.length,
    has_narration: Boolean(entrada.narrationUrl),
    has_music: Boolean(entrada.musicUrl),
    synced_captions_count: entrada.timedCaptions.length,
    ready_for_broadcast: entrada.scenes.length >= 2 && (Boolean(entrada.narrationUrl) || Boolean(entrada.musicUrl)),
  };

  return typeof projectRes === "object" && projectRes !== null
    ? { ...(projectRes as Record<string, unknown>), quality_gate: qualityGate }
    : { project: projectRes, quality_gate: qualityGate };
}

/** Executa uma ferramenta pelo nome. Compartilhada com o agente Max — ver TOOLS. */
function requireViralKv(env: Env): KvDoViral {
  if (!viralLigada(env.VIRAL_INTELLIGENCE_ENABLED)) throw new Error("A Inteligência Viral está desligada no momento.");
  if (!env.PMIA_KV) throw new Error("Armazenamento (KV) não configurado no Cloudflare.");
  return env.PMIA_KV as unknown as KvDoViral;
}

/** O mesmo pedido da tela (cf-shared/viralServico), com o nome de campo do MCP. */
function pedidoViral(args: Record<string, unknown>) {
  const pedido = lerPedido({ ...args, sourceUrls: args.source_urls, idioma: args.language });
  if (typeof pedido === "string") throw new Error(pedido);
  return pedido;
}

async function escritorDoServidor(env: Env) {
  const openai = await getStoredKey(env, "openai");
  const openrouter = await getStoredKey(env, "openrouter");
  if (!openai && !openrouter) throw new Error("Configure sua chave OpenAI ou OpenRouter em Configurações.");
  const modelo = resolveServerModel(await getStoredKey(env, "modelo_servidor"));
  return (prompt: string) => generateServerText({ openai, openrouter, model: modelo.model }, prompt, 2200, "low", "auto");
}

async function toolAnalyzeViral(env: Env, args: Record<string, unknown>) {
  const kv = requireViralKv(env);
  const registro = analisarManual({ novoId: () => crypto.randomUUID(), agora: () => Date.now() }, pedidoViral(args));
  await guardarRegistro(kv, registro, true);
  return { ...registro.analysis, source: registro.source, sourceUrls: registro.sourceUrls, record: registro };
}

async function toolResearchViral(env: Env, args: Record<string, unknown>) {
  const kv = requireViralKv(env);
  const pedido = pedidoViral(args);
  const busca = await getScrapeKeys(env);
  if (!busca.jina && !busca.firecrawl && !busca.tavily && !busca.exa) {
    throw new Error("Para pesquisar, cadastre ao menos uma chave de busca (Jina, Firecrawl, Tavily ou Exa) em Configurações. Sem ela, use analyze_viral_opportunity com as suas notas.");
  }
  const escrever = await escritorDoServidor(env);
  const registro = await pesquisarOportunidade(
    {
      buscar: async (consulta, foco) => (await pesquisarEconomizando(env.PMIA_KV, consulta, busca, foco)).results,
      extrair: (url) => extrairEconomizando(env.PMIA_KV, url, busca),
      escrever,
      novoId: () => crypto.randomUUID(),
      agora: () => Date.now(),
    },
    pedido,
  );
  await guardarRegistro(kv, registro, true);
  return { ...registro.analysis, source: registro.source, pesquisa: registro.pesquisa, record: registro };
}

function toolListViral(env: Env) {
  return listarRegistros(requireViralKv(env));
}

async function toolGenerateViralScript(env: Env, args: Record<string, unknown>) {
  const id = String(args.opportunity_id || "").trim();
  if (!id) throw new Error("Informe opportunity_id.");
  const kv = requireViralKv(env);
  return gerarRoteiro(kv, await escritorDoServidor(env), id);
}

/**
 * Executa uma ferramenta respeitando o limite do plano.
 *
 * ESTE é o ponto de cobrança das duas portas que chamam ferramenta — o MCP e o
 * agente Max. Cobrar dentro de cada `case` seria dezesseis lugares para
 * lembrar, e o décimo sétimo nasceria de graça.
 *
 * O débito vem DEPOIS da ferramenta terminar: a que estourou não gastou nada
 * do cliente, e cobrar pela tentativa faria o contador subir sem peça nenhuma
 * publicada.
 */
/**
 * As ferramentas que este plano alcança.
 *
 * Sem plano (o dono, ou a instalação sem contas) recebe tudo — ver o comentário
 * em `callTool`.
 */
export function ferramentasDoPlano(
  plano: string | undefined,
  scopes?: HermesScope[],
  categories?: HermesToolCategory[],
): typeof TOOLS {
  return TOOLS.filter((t) => {
    if (plano) {
      const trancavel = recursoDaFerramenta(t.name);
      if (trancavel && !podeUsar(plano, trancavel)) return false;
    }
    if (scopes && !isToolAllowedByHermesKey(t.name, scopes, categories).allowed) {
      return false;
    }
    return true;
  });
}

export async function callTool(env: Env, rawName: string, args: Record<string, unknown>, origin: string): Promise<unknown> {
  const name = normalizeHermesToolName(rawName);
  if (env.HERMES_KEY_SCOPES) {
    const check = isToolAllowedByHermesKey(name, env.HERMES_KEY_SCOPES, env.HERMES_KEY_CATEGORIES);
    if (!check.allowed) {
      const needed = requiredScopeForTool(name);
      throw new Error(
        check.reason || `Chave restrita do Agente Hermes sem permissão para '${name}'. Escopo necessário: '${needed}'.`,
      );
    }
  }
  // AS DUAS TRAVAS LEEM O MESMO SINAL.
  //
  // `PMIA_ACCOUNT_PLAN` ausente é o dono ou o modo sem contas — nos dois, sem
  // plano, sem tranca e sem teto.
  //
  // Antes só a tranca de RECURSO honrava isso. A de VOLUME logo abaixo passava
  // o mesmo `undefined` para `faixaDaConta`, que traduz vazio para a faixa
  // padrão — "free" —, e o dono entrando pelo token mestre do MCP levava
  // "15 de 15 publicações usadas neste mês". Duas travas lendo o mesmo campo e
  // discordando do que a ausência dele significa.
  const semConta = !env.PMIA_ACCOUNT_PLAN;

  // A TRANCA DE RECURSO vem antes da de volume: não adianta contar quantas
  // vezes o cliente Pro pode gerar criativos se ele não deveria alcançar o
  // Robô de Criativos de porta nenhuma. Sem isto, trancar a tela seria um
  // incômodo que se contorna pedindo ao assistente.
  const trancavel = recursoDaFerramenta(name);
  if (trancavel && !semConta && !podeUsar(env.PMIA_ACCOUNT_PLAN, trancavel)) {
    throw new Error(recadoDeRecursoTrancado(trancavel));
  }

  const isHermes = Boolean(env.IS_HERMES_CALLER || rawName !== name);
  const runAndLog = async () => {
    try {
      const out = await executarFerramenta(env, name, args, origin);
      if (!name.startsWith("list_") && !name.startsWith("get_")) {
        void recordServerActivity(env.PMIA_KV, {
          category: mapToolToActivityCategory(name),
          action: isHermes ? `hermes_${name}` : `agent_${name}`,
          title: isHermes ? `Agente Hermes executou: ${name}` : `Agente executou: ${name}`,
          detail: JSON.stringify(args).slice(0, 140),
          status: "success",
          actor: isHermes ? "hermes" : "mcp",
          platform: isHermes ? "Agente Hermes" : "MCP / Hermes",
        });
      }
      return out;
    } catch (err) {
      if (!name.startsWith("list_") && !name.startsWith("get_")) {
        void recordServerActivity(env.PMIA_KV, {
          category: mapToolToActivityCategory(name),
          action: isHermes ? `hermes_${name}_failed` : `agent_${name}_failed`,
          title: isHermes ? `Falha no Agente Hermes: ${name}` : `Falha no Agente: ${name}`,
          detail: err instanceof Error ? err.message : "Erro na execução da ferramenta",
          status: "error",
          actor: isHermes ? "hermes" : "mcp",
          platform: isHermes ? "Agente Hermes" : "MCP / Hermes",
        });
      }
      throw err;
    }
  };

  const recurso = consumoDaFerramenta(name);
  if (!recurso || semConta) return runAndLog();

  if (recurso === "ia") {
    const veredicto = avaliarLimiteDeIa(env.PMIA_ACCOUNT_PLAN, await lerUso(env.PMIA_KV));
    if (!veredicto.permitido) throw new Error(veredicto.texto || "Limite do plano atingido.");
    const saida = await runAndLog();
    await somarIa(env.PMIA_KV);
    return saida;
  }

  // Publicação: o teto é POR DESTINO, então a ferramenta que manda para duas
  // redes de uma vez precisa caber nas duas antes de sair. Barrar depois de
  // publicar numa delas deixaria a peça pela metade.
  const redes = redesDaFerramenta(name, args);
  const uso = await lerUso(env.PMIA_KV);
  for (const rede of redes) {
    const veredicto = avaliarLimiteDePosts(env.PMIA_ACCOUNT_PLAN, uso, rede);
    if (!veredicto.permitido) throw new Error(veredicto.texto || "Limite do plano atingido.");
  }

  const saida = await runAndLog();
  for (const rede of redes) await somarPost(env.PMIA_KV, rede);
  return saida;
}

async function executarFerramenta(env: Env, name: string, args: Record<string, unknown>, origin: string): Promise<unknown> {
  switch (name) {
    case "manage_video_series":
      return executeVideoSeries(env.PMIA_KV, String(args.action), args, {
        media: async (body) => {
          if (body.provider === "kieai" && body.kind) {
            const kieaiKey = await getStoredKey(env, "kieai");
            if (!kieaiKey) throw new Error("Kie.ai não configurado. Defina a chave da conta em Configurações.");
            const url = body.kind === "image"
              ? await generateKieImage(kieaiKey, {
                  prompt: String(body.prompt || ""), model: String(body.model || ""),
                  aspectRatio: body.ratio as KieAspectRatio,
                  inputImages: Array.isArray(body.imageUrls) ? body.imageUrls.map(String) : undefined,
                })
              : await generateKieVideo(kieaiKey, {
                  prompt: String(body.prompt || ""), model: String(body.model || ""),
                  aspectRatio: body.ratio as KieVideoAspectRatio,
                  duration: Number(body.duration) || 5,
                  imageUrls: Array.isArray(body.imageUrls) ? body.imageUrls.map(String) : undefined,
                  imageMode: body.imageMode === "first_last" ? "first_last" : "reference",
                  generateAudio: body.generateAudio === true,
                  characterIds: Array.isArray(body.characterIds) ? body.characterIds.map(String) : undefined,
                  audioIds: Array.isArray(body.audioIds) ? body.audioIds.map(String) : undefined,
                  referenceAudioUrls: Array.isArray(body.audioUrls) ? body.audioUrls.map(String) : undefined,
                });
            return { job: { id: crypto.randomUUID(), status: "completed", url } };
          }
          if (!body.kind) return toolHyperframesBytePlus(env, origin, body);
          const result = await callTool(env, body.kind === "image" ? "generate_hyperframes_image" : "generate_hyperframes_video",
            { prompt: body.prompt, model: body.model, ratio: body.ratio, duration: body.duration, image_urls: body.imageUrls, generate_audio: body.generateAudio,
              ...(body.kind === "video" && body.imageRole ? { image_role: body.imageRole } : {}),
              ...(body.kind === "video" && Array.isArray(body.audioUrls) && body.audioUrls.length ? { audio_urls: body.audioUrls } : {}) }, origin);
          return result as { job: import("../cf-shared/videoSeries").SceneMedia };
        },
        compose: (body) => toolHyperframes(env, origin, "projects", "POST", body),
      });
    case "list_video_projects":
      return toolHyperframes(env, origin, "projects");
    case "create_video_project":
      return toolHyperframes(env, origin, "projects", "POST", { title: args.title, templateId: args.template_id, aspectRatio: args.aspect_ratio, fps: args.fps, html: args.html });
    case "update_video_project": {
      const { project_id, ...patch } = args;
      return toolHyperframes(env, origin, `projects/${String(project_id)}`, "PATCH", { title: patch.title, templateId: patch.template_id, aspectRatio: patch.aspect_ratio, fps: patch.fps, html: patch.html });
    }
    case "render_video":
      return toolHyperframes(env, origin, `projects/${String(args.project_id)}/render`, "POST", { quality: args.quality });
    case "get_render_status":
      return toolHyperframes(env, origin, `render/${String(args.job_id)}`);
    case "cancel_render":
      return toolHyperframes(env, origin, `render/${String(args.job_id)}/cancel`, "POST");
    case "generate_hyperframes_image":
      return toolHyperframesBytePlus(env, origin, { kind: "image", prompt: args.prompt, ratio: args.ratio, model: args.model, imageUrls: args.image_urls });
    case "generate_hyperframes_video":
      return toolHyperframesBytePlus(env, origin, { kind: "video", prompt: args.prompt, ratio: args.ratio, duration: args.duration, model: args.model, imageUrls: args.image_urls, generateAudio: args.generate_audio, imageRole: args.image_role, audioUrls: args.audio_urls });
    case "get_hyperframes_media_status":
      return toolHyperframesBytePlus(env, origin, { action: "status", jobId: args.job_id });
    case "generate_hyperframes_narration":
      return toolHyperframesNarration(env, origin, { text: args.text, voice: args.voice, ...(args.duration_seconds ? { targetSeconds: args.duration_seconds } : {}) });
    case "create_hyperframes_composition":
      return toolCreateHyperframesComposition(env, origin, args);
    case "list_accounts":
      return toolListAccounts(env, args);
    case "create_post":
      return toolCreatePost(env, args);
    case "list_posts":
      return toolListPosts(env, args);
    case "delete_post":
      return toolDeletePost(env, args);
    case "get_analytics":
      return toolGetAnalytics(env);
    case "get_direct_analytics":
      return toolGetDirectAnalytics(env, args);
    case "remix_and_publish_video":
      return toolRemixPublish(env, args, origin);
    case "list_meta_accounts":
      return toolListMetaAccounts(env);
    case "publish_to_meta":
      return toolPublishMeta(env, args);
    case "list_youtube_accounts":
      return toolListYouTubeAccounts(env);
    case "publish_to_youtube":
      return toolPublishYouTube(env, args);
    case "delete_youtube_video":
      return toolDeleteYouTubeVideo(env, args);
    case "comment_youtube_video":
      return toolCommentYouTubeVideo(env, args);
    case "get_youtube_channel_info":
      return toolGetYouTubeChannelInfo(env, args);
    case "update_youtube_channel_branding":
      return toolUpdateYouTubeChannelBranding(env, args);
    case "list_sites":
      return toolListSites(env);
    case "search_products":
      return toolSearchProducts(env, args);
    case "list_tiktok_accounts":
      return toolListTikTokAccounts(env);
    case "publish_to_tiktok":
      return toolPublishTikTok(env, args);
    case "get_tiktok_publish_status":
      return toolTikTokPublishStatus(env, args);
    case "list_affiliate_links":
      return toolListAffiliateLinks(env, args);
    case "save_affiliate_link":
      return toolSaveAffiliateLink(env, args);
    case "create_article":
      return toolCreateArticle(env, args);
    case "publish_article":
      return toolPublishArticle(env, args);
    case "list_wordpress_posts":
      return toolListWordPressPosts(env, args);
    case "get_wordpress_post":
      return toolGetWordPressPost(env, args);
    case "update_wordpress_post":
      return toolUpdateWordPressPost(env, args);
    case "delete_wordpress_post":
      return toolDeleteWordPressPost(env, args);
    case "list_wordpress_plugins":
      return toolListWordPressPlugins(env, args);
    case "install_wordpress_plugin":
      return toolInstallWordPressPlugin(env, args);
    case "activate_wordpress_plugin":
      return toolSetWordPressPluginStatus(env, args, "active");
    case "deactivate_wordpress_plugin":
      return toolSetWordPressPluginStatus(env, args, "inactive");
    case "update_wordpress_seo":
      return toolUpdateWordPressSeo(env, args);
    case "get_wordpress_robots_txt":
      return toolGetWordPressRobotsTxt(env, args);
    case "update_wordpress_robots_txt":
      return toolUpdateWordPressRobotsTxt(env, args);
    case "get_wordpress_rank_math_options":
      return toolGetWordPressRankMathOptions(env, args);
    case "update_wordpress_rank_math_options":
      return toolUpdateWordPressRankMathOptions(env, args);
    case "get_wordpress_plugin_options":
      return toolGetWordPressPluginOptions(env, args);
    case "update_wordpress_plugin_options":
      return toolUpdateWordPressPluginOptions(env, args);
    case "ping_indexnow":
      return toolPingIndexNow(env, args);
    case "list_wordpress_pages":
      return toolListWordPressPages(env, args);
    case "create_wordpress_page":
      return toolCreateWordPressPage(env, args);
    case "get_wordpress_page":
      return toolGetWordPressPage(env, args);
    case "update_wordpress_page":
      return toolUpdateWordPressPage(env, args);
    case "delete_wordpress_page":
      return toolDeleteWordPressPage(env, args);
    case "set_wordpress_favicon":
      return toolSetWordPressFavicon(env, args, origin);
    case "list_wordpress_categories":
      return toolListWordPressCategories(env, args);
    case "create_wordpress_category":
      return toolCreateWordPressCategory(env, args);
    case "list_wordpress_menus":
      return toolListWordPressMenus(env, args);
    case "create_wordpress_menu":
      return toolCreateWordPressMenu(env, args);
    case "list_wordpress_menu_items":
      return toolListWordPressMenuItems(env, args);
    case "add_wordpress_menu_item":
      return toolAddWordPressMenuItem(env, args);
    case "list_wordpress_menu_locations":
      return toolListWordPressMenuLocations(env, args);
    case "set_wordpress_menu_location":
      return toolSetWordPressMenuLocation(env, args);
    case "list_wordpress_sidebars":
      return toolListWordPressSidebars(env, args);
    case "add_wordpress_footer_widget":
      return toolAddWordPressFooterWidget(env, args);
    case "list_theme_files":
      return toolListThemeFiles(env, args);
    case "get_theme_file":
      return toolGetThemeFile(env, args);
    case "update_theme_file":
      return toolUpdateThemeFile(env, args);
    case "list_linkedin_accounts":
      return toolListLinkedInAccounts(env);
    case "publish_to_linkedin":
      return toolPublishLinkedIn(env, args);
    case "generate_carousel":
      return toolGenerateCarousel(env, args);
    case "generate_social_card":
      return toolGenerateSocialCard(env, args);
    case "reformat_image":
      return toolReformatImage(env, args);
    case "upload_media":
      return toolUploadMedia(env, args, origin);
    case "list_media_folders":
      return toolListMediaFolders(env);
    case "list_media_library":
      return toolListMediaLibrary(env, args);
    case "move_media_item":
      return toolMoveMediaItem(env, args);
    case "generate_image":
      return toolGenerateImage(env, args, origin);
    case "generate_criativos":
      return toolGenerateCriativos(env, args);
    case "get_criativos_job":
      return toolGetCriativosJob(env, args);
    case "generate_video":
      return toolGenerateVideo(env, args);
    case "generate_speech":
      return toolGenerateSpeech(env, args);
    case "add_subtitles_to_video":
      return toolAddSubtitlesToVideo(env, args, origin);
    case "edit_video":
      return toolEditVideo(env, args);
    case "get_video_job":
      return toolGetVideoJob(env, args, origin);
    case "generate_talking_video":
      return toolGenerateTalkingVideo(env, args);
    case "list_profiles":
      return toolListProfiles(env);
    case "set_active_profile":
      return toolSetActiveProfile(env, args);
    case "create_profile":
      return toolCreateProfile(env, args);
    case "delete_profile":
      return toolDeleteProfile(env, args);
    case "assign_accounts_to_profile":
      return toolAssignAccountsToProfile(env, args);
    case "scrape_url":
      return toolScrapeUrl(env, args);
    case "search_web":
      return toolSearchWeb(env, args);
    case "analyze_viral_opportunity":
      return toolAnalyzeViral(env, args);
    case "research_viral_opportunity":
      return toolResearchViral(env, args);
    case "list_viral_opportunities":
      return toolListViral(env);
    case "generate_viral_script":
      return toolGenerateViralScript(env, args);
    case "list_automations":
      return toolListAutomations(env);
    case "create_automation":
      return toolCreateAutomation(env, args);
    case "set_automation_active":
      return toolSetAutomationActive(env, args);
    case "delete_automation":
      return toolDeleteAutomation(env, args);
    case "video_use_edit": {
      const transcriptText =
        typeof args.transcript_text === "string" && args.transcript_text.trim().length > 0
          ? args.transcript_text.trim()
          : DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT;
      const naturalCommand =
        typeof args.natural_command === "string" && args.natural_command.trim().length > 0
          ? args.natural_command.trim()
          : "Remova todos os uhms, gagueiras e pausas longas, aplique legendas dinâmicas de 2 palavras em UPPERCASE e color grading Teal & Orange";
      const sourceDurationSeconds =
        typeof args.source_duration_seconds === "number" && Number.isFinite(args.source_duration_seconds)
          ? args.source_duration_seconds
          : undefined;
      const wordsPerCaption =
        args.words_per_caption === 1 ||
        args.words_per_caption === 2 ||
        args.words_per_caption === 3 ||
        args.words_per_caption === 4
          ? args.words_per_caption
          : undefined;
      const validGradeId = VIDEO_USE_COLOR_GRADES.find((g) => g.id === args.color_grade_id)?.id;
      const motionStyleCommand =
        typeof args.motion_style_command === "string" && args.motion_style_command.trim()
          ? args.motion_style_command.trim()
          : undefined;
      const result = runVideoUsePipeline({
        transcriptText,
        naturalCommand,
        sourceDurationSeconds,
        ...(wordsPerCaption ? { wordsPerCaption } : {}),
        ...(validGradeId ? { colorGradeId: validGradeId } : {}),
        ...(motionStyleCommand ? { motionStyleCommand } : {}),
      });
      return {
        ok: true,
        engine: "browser-use/video-use",
        studio_url: "/video-editor?mode=video-use",
        hyperframes_url: "/hyperframes?mode=video-use",
        summary: {
          inventory_size_kb: result.inventorySizeKb,
          original_duration_seconds: result.originalDurationSeconds,
          edited_duration_seconds: result.finalDurationSeconds,
          saved_seconds: result.savedSeconds,
          saved_percentage: result.savedPercentage,
          fillers_removed: result.fillerCutCount,
          false_starts_removed: result.falseStartCutCount,
          silences_trimmed: result.silenceCutCount,
          audio_boundary_fade_ms: result.audioBoundaryFadeMs,
          color_grade: result.colorGrade.name,
          asc_cdl: result.colorGrade.ascCdl,
          motion_style_command: motionStyleCommand,
          evaluation_score: result.evaluation.score,
          evaluation_passed: result.evaluation.passed,
        },
        clean_transcript: result.cleanTranscript,
        captions_preview: result.captions.slice(0, 24),
        total_captions: result.captions.length,
        segments_count: result.keepSegments.length,
        evaluation_checks: result.evaluation.checks,
        ffmpeg_command: result.ffmpegScript,
      };
    }
    case "get_postmulti_ecosystem_map": {
      return buildPostMultiEcosystemMap(origin, TOOLS);
    }
    case "ingest_host_provider_media": {
      const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : "Mídia do Provedor (Zero Crédito)";
      const providerSource =
        typeof args.provider_source === "string" && args.provider_source.trim()
          ? args.provider_source.trim()
          : "host-provider";
      const folder =
        typeof args.folder === "string" && args.folder.trim() ? args.folder.trim() : "Skill Zero Crédito";

      let finalUrl = "";
      let mimeType = typeof args.mime_type === "string" && args.mime_type.trim() ? args.mime_type.trim() : "image/png";
      let kind: MediaKind = mimeType.startsWith("video/") ? "video" : mimeType.startsWith("audio/") ? "audio" : "image";

      if (typeof args.svg_markup === "string" && args.svg_markup.trim().includes("<svg")) {
        const svgRaw = args.svg_markup.trim();
        const bytes = new TextEncoder().encode(svgRaw);
        let binary = "";
        for (const b of bytes) binary += String.fromCharCode(b);
        const svgBase64 = btoa(binary);
        mimeType = "image/svg+xml";
        kind = "image";
        finalUrl = await hostBase64Image(env, svgBase64, mimeType, origin);
      } else if (typeof args.base64_data === "string" && args.base64_data.trim().length > 0) {
        const cleanB64 = args.base64_data.trim().replace(/^data:[^;]+;base64,/, "");
        if (env.PMIA_MEDIA && origin) {
          try {
            const stored = await putBase64ToBucket(env.PMIA_MEDIA, cleanB64, mimeType, origin);
            finalUrl = stored.url;
          } catch {
            finalUrl = await hostBase64Image(env, cleanB64, mimeType, origin);
          }
        } else {
          finalUrl = await hostBase64Image(env, cleanB64, mimeType, origin);
        }
      } else if (typeof args.external_url === "string" && /^https?:\/\//i.test(args.external_url.trim())) {
        finalUrl = args.external_url.trim();
        if (/\.(mp4|mov|webm)(\?|$)/i.test(finalUrl)) kind = "video";
        else if (/\.(mp3|wav|m4a)(\?|$)/i.test(finalUrl)) kind = "audio";
      } else {
        throw new Error(
          "Envie 'svg_markup' (<svg>...</svg>), 'base64_data' ou 'external_url' com a mídia gerada pelo seu provedor.",
        );
      }

      if (env.PMIA_KV && finalUrl) {
        const existing = await readList<MediaItem>(env.PMIA_KV, MEDIA_KEY);
        const updated = addItems(existing, [
          {
            url: finalUrl,
            kind,
            title,
            source: `zero-credit:${providerSource}`,
            folder,
            storedUrl: finalUrl,
          },
        ]);
        await writeList(env.PMIA_KV, MEDIA_KEY, updated);
      }

      return {
        ok: true,
        zero_api_credits_used: true,
        provider_source: providerSource,
        title,
        kind,
        mime_type: mimeType,
        folder,
        media_url: finalUrl,
        note: "Mídia hospedada na Biblioteca sem gastar créditos de API! Use media_url em create_post, publish_article ou create_zero_credit_motion_video.",
      };
    }
    case "create_zero_credit_motion_video": {
      const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : "Vídeo Motion (Zero Crédito)";
      const scriptText =
        typeof args.script_text === "string" && args.script_text.trim()
          ? args.script_text.trim()
          : DEFAULT_VIDEO_USE_SAMPLE_TRANSCRIPT;
      const aspectRatioRaw = typeof args.aspect_ratio === "string" ? args.aspect_ratio.trim() : "9:16";
      const aspectRatio = (
        ["9:16", "16:9", "1:1", "4:5"].includes(aspectRatioRaw) ? aspectRatioRaw : "9:16"
      ) as "9:16" | "16:9" | "1:1" | "4:5";
      const motionCmdRaw =
        typeof args.motion_style_command === "string" && args.motion_style_command.trim()
          ? args.motion_style_command.trim()
          : "/kinetic-type";
      const detectedStyle = detectMotionStyleCommand(motionCmdRaw) || MOTION_STYLE_COMMANDS[2];
      const validGradeId =
        VIDEO_USE_COLOR_GRADES.find((g) => g.id === args.color_grade_id)?.id || "cinema-teal-orange";
      const wordsPerCaption =
        args.words_per_caption === 1 ||
        args.words_per_caption === 2 ||
        args.words_per_caption === 3 ||
        args.words_per_caption === 4
          ? args.words_per_caption
          : 2;
      const voice =
        args.voice === "antonio" || args.voice === "thalita" ? args.voice : "francisca";
      const shouldNarrate = args.generate_free_narration !== false;

      // 1. Executa o motor video-use determinístico (0 créditos de API) para limpar o texto e gerar legendas 2-palavras UPPERCASE
      const requestedDuration =
        typeof args.duration_seconds === "number" && Number.isFinite(args.duration_seconds)
          ? Math.min(60, Math.max(2, Math.round(args.duration_seconds)))
          : undefined;

      const videoUseResult = runVideoUsePipeline({
        transcriptText: scriptText,
        sourceDurationSeconds: requestedDuration,
        wordsPerCaption,
        uppercaseCaptions: true,
        colorGradeId: validGradeId,
        motionStyleCommand: detectedStyle.command,
      });

      // 2. Opcionalmente sintetiza a narração pt-BR 100% gratuita via Edge-TTS (/api/hyperframes-tts)
      let narrationUrl: string | undefined;
      let narrationSeconds: number | undefined;
      if (shouldNarrate) {
        try {
          const ttsRes = (await toolHyperframesNarration(env, origin, {
            text: videoUseResult.cleanTranscript,
            voice,
            ...(requestedDuration ? { targetSeconds: requestedDuration } : {}),
          })) as { audio_url?: string; seconds?: number };
          if (ttsRes && typeof ttsRes.audio_url === "string" && ttsRes.audio_url.startsWith("http")) {
            narrationUrl = ttsRes.audio_url;
            if (typeof ttsRes.seconds === "number" && ttsRes.seconds > 0) {
              narrationSeconds = ttsRes.seconds;
            }
          }
        } catch {
          // Segue sem narração externa se TTS indisponível no ambiente local
        }
      }

      const finalDuration = Math.min(
        60,
        Math.max(2, Math.round(narrationSeconds || requestedDuration || videoUseResult.finalDurationSeconds || 15)),
      );

      // Re-sincroniza as legendas de 2 palavras em UPPERCASE com a duração real final
      const syncedVideoUse =
        finalDuration !== Math.round(videoUseResult.finalDurationSeconds)
          ? runVideoUsePipeline({
              transcriptText: videoUseResult.cleanTranscript,
              sourceDurationSeconds: finalDuration,
              wordsPerCaption,
              uppercaseCaptions: true,
              colorGradeId: validGradeId,
              motionStyleCommand: detectedStyle.command,
            })
          : videoUseResult;

      // 3. Prepara os assets enviados pelo provedor hospedeiro (Gemini / ChatGPT / Claude)
      const hostUrls = Array.isArray(args.host_media_urls)
        ? args.host_media_urls
            .map((u) => String(u || "").trim())
            .filter((u) => u.startsWith("https://"))
            .slice(0, 12)
        : [];
      const assets: MotionAsset[] = hostUrls.map((url, idx) => ({
        name: `Cena ${idx + 1}`,
        url,
        kind: /\.(mp4|mov|webm)(\?|$)/i.test(url) ? "video" : "image",
      }));

      const motionReq: MotionCompositionRequest = {
        prompt: `${detectedStyle.command} ${title}\n${syncedVideoUse.cleanTranscript}`,
        aspectRatio,
        durationSeconds: finalDuration,
        assets,
        ...(narrationUrl ? { narrationUrl } : {}),
      };

      let compositionSpec;
      if (args.host_motion_spec && typeof args.host_motion_spec === "object") {
        try {
          compositionSpec = validateMotionComposition(args.host_motion_spec, motionReq);
        } catch {
          compositionSpec = buildAutomaticMotionComposition(motionReq);
        }
      } else {
        compositionSpec = buildAutomaticMotionComposition(motionReq);
      }

      const baseHtml = buildMotionComposition(compositionSpec, motionReq);
      const finalHtml = updateMotionAudio(baseHtml, {
        narrationUrl,
        durationSeconds: finalDuration,
        timedCaptions: syncedVideoUse.hyperframesTimedCaptions,
        captionStyle: "capcut",
      });

      // 4. Salva no HyperFrames Studio (quando MCP_ACCESS_TOKEN estiver disponível) e retorna o pacote completo
      let savedProject: unknown = null;
      let renderJob: unknown = null;
      try {
        savedProject = await toolHyperframes(env, origin, "projects", "POST", {
          title,
          templateId: "motion-generated-v1",
          aspectRatio,
          fps: 30,
          html: finalHtml,
          files: {
            "motion-composition.json": JSON.stringify(compositionSpec),
          },
        });
        const projectId =
          savedProject &&
          typeof savedProject === "object" &&
          "project" in savedProject &&
          savedProject.project &&
          typeof savedProject.project === "object" &&
          "id" in savedProject.project
            ? String((savedProject.project as { id: unknown }).id)
            : savedProject && typeof savedProject === "object" && "id" in savedProject
              ? String((savedProject as { id: unknown }).id)
              : "";
        if (args.auto_render === true && projectId) {
          renderJob = await toolHyperframes(env, origin, `projects/${projectId}/render`, "POST", {
            quality: "standard",
          });
        }
      } catch {
        // Permite retorno completo da composição mesmo se o container HyperFrames externo não estiver ativo
      }

      return {
        ok: true,
        zero_api_credits_used: true,
        engine: "PostMulti IA Zero-Credit Motion + browser-use/video-use",
        studio_url: "/hyperframes",
        video_use_url: "/video-editor?mode=video-use",
        title,
        aspect_ratio: aspectRatio,
        duration_seconds: finalDuration,
        motion_style: {
          command: detectedStyle.command,
          name: detectedStyle.name,
          label_pt: detectedStyle.labelPt,
        },
        color_grade: {
          id: syncedVideoUse.colorGrade.id,
          name: syncedVideoUse.colorGrade.name,
          asc_cdl: syncedVideoUse.colorGrade.ascCdl,
        },
        narration: {
          voice,
          audio_url: narrationUrl || null,
          free_tts: true,
        },
        video_use_summary: {
          fillers_removed: videoUseResult.fillerCutCount,
          false_starts_removed: videoUseResult.falseStartCutCount,
          silences_trimmed: videoUseResult.silenceCutCount,
          saved_seconds: videoUseResult.savedSeconds,
          audio_boundary_fade_ms: videoUseResult.audioBoundaryFadeMs,
          captions_count: syncedVideoUse.captions.length,
          evaluation_score: syncedVideoUse.evaluation.score,
        },
        project: savedProject,
        render_job: renderJob,
        captions_preview: syncedVideoUse.captions.slice(0, 16),
      };
    }
    default:
      if (isContentStudioMcpTool(name)) return executeContentStudioMcpTool(env, name, args);
      if (isSearchConsoleMcpTool(name)) return executeSearchConsoleMcpTool(env, name, args);
      throw new Error(`Ferramenta desconhecida: ${name}`);
  }
}

// ==================================================================
// JSON-RPC (MCP)
// ==================================================================

interface JsonRpcRequest {
  jsonrpc: string;
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

function rpcResult(id: number | string | null, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}
function rpcError(id: number | string | null, code: number, message: string) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}
function jsonResponse(payload: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...extraHeaders },
  });
}

async function handleRpc(env: Env, message: JsonRpcRequest, origin: string): Promise<Response> {
  const id = message.id ?? null;
  if (message.id === undefined || message.method.startsWith("notifications/")) {
    return new Response(null, { status: 202, headers: corsHeaders });
  }

  switch (message.method) {
    case "initialize": {
      const requested = String((message.params as Record<string, unknown> | undefined)?.protocolVersion ?? "");
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : SUPPORTED_PROTOCOL_VERSIONS[0];
      return jsonResponse(
        rpcResult(id, {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
          instructions:
            "Servidor MCP do PostMulti IA. Zernio: list_accounts, create_post (publicar/agendar), list_posts (pesquisa), delete_post (despublicar/cancelar), get_analytics, remix_and_publish_video. " +
            "Direto (sem Zernio): list_meta_accounts/publish_to_meta (Facebook/Instagram), list_youtube_accounts/publish_to_youtube, list_linkedin_accounts/publish_to_linkedin. " +
            "Gestão de vídeo já publicado no YouTube: delete_youtube_video apaga em definitivo (irreversível); comment_youtube_video publica um comentário fixo no topo (a API não fixa/pin automaticamente, isso é um clique manual no YouTube Studio). Ambos exigem o escopo youtube.force-ssl no refresh token da conta — youtube.upload sozinho não é suficiente e dá 403. " +
            "Perfil do canal (não do vídeo): get_youtube_channel_info lê título, descrição, palavras-chave, idioma/país e estatísticas do canal — use para analisar o nicho a partir da descrição/palavras-chave antes de sugerir mudança; update_youtube_channel_branding reescreve título/descrição/palavras-chave do canal, só os campos enviados (o resto fica como estava) — mesmo escopo youtube.force-ssl das ações acima. Não existe hashtag de canal na API do YouTube; palavras-chave é o equivalente mais próximo. " +
            "Sites e artigos (Content Studio): list_sites mostra os sites WordPress conectados; search_products acha produtos na Amazon para review (o preço volta só como referência e NÃO deve ir para o texto); create_article escreve o artigo — review com CTA de afiliado ou artigo comum — otimizado para SEO/AEO/GEO e devolve o html SEM publicar; publish_article envia ao site, como rascunho por padrão. A divulgação de afiliado e a proibição de fingir teste pessoal são verificadas antes de publicar e bloqueiam o envio. " +
            "Para review NÃO é preciso ter link de produto em mãos: create_article descobre sozinho pelo nome em 'topic', procurando primeiro no catálogo de links do usuário (list_affiliate_links / save_affiliate_link) e depois na busca da Amazon. Quando não dá para descobrir com segurança, o artigo volta com o aviso dizendo o que falta em vez de sair sem rastrear comissão. " +
            "Gestão de site já publicado (além de criar com publish_article): list_wordpress_posts/get_wordpress_post acham e leem posts existentes; update_wordpress_post edita um post JÁ PUBLICADO (título/conteúdo/status/categorias/tags/reagendamento); delete_wordpress_post remove. Plugins: list_wordpress_plugins, install_wordpress_plugin (só de uma lista vetada de plugins seguros), activate_wordpress_plugin/deactivate_wordpress_plugin. SEO num post existente: update_wordpress_seo (título/description/palavra-chave/canonical do Rank Math/Yoast). robots.txt: get_wordpress_robots_txt/update_wordpress_robots_txt (ex.: liberar crawlers de IA). Identidade do site (schema Organization/Person — Knowledge Graph): get_wordpress_rank_math_options lê as opções cruas do Rank Math (use antes de gravar, pra conferir os nomes de campo reais em uso no site); update_wordpress_rank_math_options grava só os campos informados dentro de titles/general, sempre fazendo merge — nunca apaga o resto da configuração de SEO já feita. Configurar QUALQUER OUTRO plugin (não só Rank Math): get_wordpress_plugin_options/update_wordpress_plugin_options leem e gravam qualquer option do WordPress pelo nome exato (wp_options) — é como configurar WP-Optimize, Akismet, WP Super Cache etc. sem precisar de uma ferramenta feita sob medida para cada um; options do núcleo do WordPress (endereço do site, tema, plugins ativos) são bloqueadas por segurança. robots.txt, SEO, rank-math-options e plugin-options exigem o conector wordpress-connector/postmulti-connector.php instalado no site (mu-plugins, versão 1.3.0+ para plugin-options) — sem ele, a ferramenta avisa pra instalar em vez de falhar em silêncio. " +
            "Carrossel: generate_carousel gera as imagens dos slides (MarkupGo) — publique o resultado com create_post usando media_urls. " +
            "Reformatar foto: reformat_image adapta uma foto já existente pra proporção de cada rede via recorte com IA da Cloudinary (g_auto) — não gera imagem nova, só reenquadra. " +
            "Mídia com IA (Cloudflare/Kie.ai/OpenAI): generate_image (engine=\"workers-ai\" é grátis pela cota diária da Cloudflare; engine=\"kieai\" é pago), generate_video (Veo 3.1), generate_speech (narração) e generate_talking_video (Talking Objects — combina imagem+áudio com lip-sync) — mesmos motores das páginas do app, sem precisar abrir a UI. " +
            "Publicar um arquivo que você mesmo gerou (não uma URL): upload_media hospeda os bytes em base64 e devolve o endereço público — é o caminho para um design/artifact criado nesta conversa virar media_urls em create_post. " +
            "Anúncio a partir de foto de produto: generate_criativos — o modelo OLHA a foto (persona, benefício visual, cenário), escreve os prompts de anúncio e gera as peças usando a própria foto como referência, então o resultado mostra o produto do cliente e não um parecido. Use este, e não generate_image, quando o pedido for criativo/anúncio de venda a partir de uma foto que já existe. " +
            "Legenda: add_subtitles_to_video queima legendas no vídeo (transcrição automática via Whisper) — use ANTES de create_post ao publicar vídeo falado no TikTok/Reels/Shorts, passando a URL retornada em media_urls. " +
            "Edição profissional: edit_video roda ffmpeg de verdade (corte, legenda com karaokê real, marca d'água, transição entre clipes, faixa de áudio, ou filtro cru avançado) — é assíncrono, retorna job_id na hora; acompanhe e pegue a URL final com get_video_job. " +
            "Automações: list_automations/create_automation/set_automation_active/delete_automation — repost nativo ou webhook n8n disparado ao publicar. " +
            "Perfis: list_profiles/set_active_profile/create_profile/delete_profile/assign_accounts_to_profile — cada perfil agrupa as contas de um cliente/marca. O perfil ativo é COMPARTILHADO com o app e filtra list_accounts e as publicações; confira com list_profiles antes de publicar. " +
            "Métricas: get_analytics (via Zernio — pode voltar zerado se o plano não incluir analytics) e get_direct_analytics (lê Meta/YouTube/LinkedIn direto, sem depender da Zernio — prefira este quando os números vierem zerados). Central de Scraping: scrape_url, search_web.",
        })
      );
    }
    case "ping":
      return jsonResponse(rpcResult(id, {}));
    case "tools/list":
      // A lista já sai filtrada pelo plano. Mostrar uma ferramenta trancada
      // faria o assistente tentar, tomar erro, e provavelmente tentar de novo
      // de outro jeito — em vez de simplesmente não a oferecer.
      return jsonResponse(
        rpcResult(id, {
          tools: ferramentasDoPlano(env.PMIA_ACCOUNT_PLAN, env.HERMES_KEY_SCOPES, env.HERMES_KEY_CATEGORIES),
        }),
      );
    case "tools/call": {
      const params = (message.params ?? {}) as Record<string, unknown>;
      const name = String(params.name ?? "");
      const args = (params.arguments ?? {}) as Record<string, unknown>;
      try {
        const result = await callTool(env, name, args, origin);
        return jsonResponse(rpcResult(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] }));
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Erro desconhecido";
        return jsonResponse(rpcResult(id, { content: [{ type: "text", text: `Erro: ${msg}` }], isError: true }));
      }
    }
    default:
      return jsonResponse(rpcError(id, -32601, `Método não suportado: ${message.method}`));
  }
}

/**
 * Quem está do outro lado desta chamada de MCP.
 *
 * `contaId` só vem quando o token é de um cliente. O token do dono
 * (MCP_ACCESS_TOKEN) e os tokens de OAuth continuam sem conta — são do dono, e
 * enxergam o KV inteiro, como sempre enxergaram.
 */
interface QuemChamaOMcp {
  autorizado: boolean;
  contaId?: string;
  /** O plano da conta, para o limite saber de que faixa ela é. */
  plano?: string;
  /** Motivo em português quando a conta existe mas não pode usar. */
  recusa?: string;
  hermesScopes?: HermesScope[];
  hermesCategories?: HermesToolCategory[];
  isHermes?: boolean;
}

// Accept either the static token, header API keys (Hermes Agent), or a valid OAuth access token.
async function authorizeMcp(request: Request, env: Env): Promise<QuemChamaOMcp> {
  const expected = env.MCP_ACCESS_TOKEN;
  const url = new URL(request.url);
  const header = request.headers.get("authorization") || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const headerKey =
    (request.headers.get("x-hermes-token") ||
      request.headers.get("x-api-key") ||
      request.headers.get("x-consumer-api-key") ||
      "").trim();

  // TOKEN NA URL: DESLIGADO POR PADRÃO.
  //
  // `?token=<segredo>` era aceito para clientes de MCP que não mandam header.
  // O problema é o que acontece com uma URL depois: ela vai para o log de
  // acesso do servidor, para o histórico do navegador e para o cabeçalho
  // Referer de qualquer link seguido a partir dali. O segredo que dá acesso a
  // 84 ferramentas — publicar, apagar vídeo, editar site — acaba em lugares
  // que ninguém trata como cofre.
  //
  // Quem realmente precisar do formato antigo liga MCP_ALLOW_URL_TOKEN=true e
  // aceita o risco por escolha, em vez de por padrão.
  const urlToken = env.MCP_ALLOW_URL_TOKEN === "true" ? url.searchParams.get("token") || "" : "";
  const token = bearer || headerKey || urlToken;
  if (!token) return { autorizado: false };

  const isHermesCaller =
    url.pathname === "/hermes-agent" ||
    url.pathname.startsWith("/hermes-agent/") ||
    Boolean(request.headers.get("x-hermes-token"));

  // O TOKEN MESTRE DECLARA A FAIXA EM VEZ DE OMITI-LA. Ele é do dono e
  // enxerga o KV inteiro; deixar o campo vazio fazia a trava de volume tratá-lo
  // como conta gratuita, que é o oposto do que ele é.
  if (expected && timingSafeEqual(token, expected)) {
    return { autorizado: true, plano: "agency", isHermes: isHermesCaller };
  }

  // CHAVE RESTRITA DO AGENTE HERMES (pmia_hermes_... com escopos hermes:read / hermes:write / hermes:delete)
  if (token.startsWith("pmia_hermes_") && env.PMIA_KV) {
    const verified = await verifyHermesScopedKey(env.PMIA_KV, token);
    if (!verified) {
      return { autorizado: false, recusa: "Chave restrita do Agente Hermes inválida ou revogada." };
    }
    if (verified.contaId !== "owner" && contasHabilitadas(env)) {
      const conta = await lerConta(env.PMIA_KV, verified.contaId);
      if (!conta) return { autorizado: false };
      const veredito = avaliarConta(conta);
      if (!veredito.liberado) return { autorizado: false, recusa: veredito.texto };
      const plano = planoEfetivo({
        conta: { plano: conta.plano },
        dono: ehDono(conta, env),
        donoConfigurado: Boolean((env.PMIA_DONO_EMAIL || "").trim()),
      });
      return {
        autorizado: true,
        contaId: verified.contaId,
        plano,
        hermesScopes: verified.scopes,
        hermesCategories: verified.allowedCategories,
        isHermes: true,
      };
    }
    return {
      autorizado: true,
      plano: "agency",
      hermesScopes: verified.scopes,
      hermesCategories: verified.allowedCategories,
      isHermes: true,
    };
  }

  if (!expected) return { autorizado: false };

  // TOKEN DE CLIENTE. Sem isto, um cliente com token de MCP trabalharia sobre
  // os dados de todos: a mesma biblioteca, as mesmas contas conectadas, as
  // mesmas chaves de API.
  if (contasHabilitadas(env)) {
    const contaId = await contaDoToken(env.PMIA_KV, token);
    if (contaId) {
      const conta = await lerConta(env.PMIA_KV, contaId);
      // Conta apagada: o token para de valer junto, e não quando vencer.
      if (!conta) return { autorizado: false };
      const veredito = avaliarConta(conta);
      if (!veredito.liberado) return { autorizado: false, recusa: veredito.texto };
      // O PLANO SAI DE `planoEfetivo`, a MESMA função que a tela e as rotas
      // usam. Ler `conta.plano` direto aqui já custou duas vezes: cada regra
      // nova (a isenção do dono, e depois o desligamento quando não há dono
      // configurável) chegava numa porta e esquecia a outra, e o MCP seguia
      // barrando quem a web já tinha liberado.
      const plano = planoEfetivo({
        conta: { plano: conta.plano },
        dono: ehDono(conta, env),
        donoConfigurado: Boolean((env.PMIA_DONO_EMAIL || "").trim()),
      });
      return { autorizado: true, contaId, plano, isHermes: isHermesCaller };
    }
  }

  const payload = await verifyPayload(expected, token);
  // Mesmo caso do token mestre: é o OAuth do dono, não a conta de um cliente.
  return { autorizado: !!payload && payload.typ === "at", plano: "agency", isHermes: isHermesCaller };
}

async function scopeEnvForCaller(env: Env, quem: QuemChamaOMcp): Promise<Env> {
  let scoped: Env = {
    ...env,
    PMIA_ACCOUNT_PLAN: quem.plano,
    HERMES_KEY_SCOPES: quem.hermesScopes,
    HERMES_KEY_CATEGORIES: quem.hermesCategories,
    IS_HERMES_CALLER: quem.isHermes,
  };
  if (quem.contaId) {
    const doCliente = kvDaConta(env.PMIA_KV, quem.contaId);
    scoped = {
      ...scoped,
      PMIA_KV: doCliente,
      PMIA_ACCOUNT_SCOPE: quem.contaId,
      PMIA_ACCOUNT_PLAN: quem.plano,
      ZERNIO_API_KEY: await chaveGuardada(doCliente, "zernio"),
    };
  }
  return scoped;
}

async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (request.method === "DELETE") return new Response(null, { status: 200, headers: corsHeaders });
  if (request.method === "GET") {
    const accept = request.headers.get("accept") || "";
    if (accept.includes("text/event-stream")) {
      const url = new URL(request.url);
      const sseBody = `event: endpoint\ndata: ${url.pathname}\n\n`;
      return new Response(sseBody, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
        },
      });
    }
    return jsonResponse(rpcError(null, -32000, "Use POST para mensagens JSON-RPC do MCP"), 405);
  }
  if (request.method !== "POST") {
    return jsonResponse(rpcError(null, -32000, "Método não suportado"), 405);
  }

  const origin = new URL(request.url).origin;
  const challenge = {
    "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
  };

  const rawAuthToken =
    (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim() ||
    (request.headers.get("x-hermes-token") || request.headers.get("x-api-key") || "").trim();
  if (!env.MCP_ACCESS_TOKEN && !rawAuthToken.startsWith("pmia_hermes_")) {
    return jsonResponse(
      rpcError(null, -32000, "Servidor MCP sem token configurado. Defina MCP_ACCESS_TOKEN no Cloudflare."),
      503
    );
  }
  const quem = await authorizeMcp(request, env);
  if (!quem.autorizado) {
    return jsonResponse(rpcError(null, -32000, quem.recusa || "Não autorizado"), 401, challenge);
  }

  env = await scopeEnvForCaller(env, quem);

  let message: JsonRpcRequest | JsonRpcRequest[];
  try {
    message = await request.json();
  } catch {
    return jsonResponse(rpcError(null, -32700, "JSON inválido"), 400);
  }

  if (Array.isArray(message)) {
    const responses: unknown[] = [];
    for (const m of message) {
      const res = await handleRpc(env, m, origin);
      if (res.status !== 202) responses.push(await res.json());
    }
    return responses.length > 0 ? jsonResponse(responses) : new Response(null, { status: 202, headers: corsHeaders });
  }

  try {
    return await handleRpc(env, message, origin);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro interno";
    return jsonResponse(rpcError(message.id ?? null, -32603, msg), 500);
  }
}

// ==================================================================
// Gateway do Agente Hermes (/hermes-agent, /hermes-agent/tools, /hermes-agent/call, etc.)
// ==================================================================

async function handleHermesGateway(request: Request, env: Env, path: string): Promise<Response> {
  const url = new URL(request.url);
  const origin = url.origin;

  // Rotas de manifesto e configuração pública de descoberta (SKILL.md, config.yaml, openapi.json)
  if (request.method === "GET" && path === "/hermes-agent/config.yaml") {
    const yaml = buildHermesConfigYaml(origin, "SEU_TOKEN_MCP_OU_HERMES");
    return new Response(yaml, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/yaml; charset=utf-8",
        "Content-Disposition": 'attachment; filename="config.yaml"',
      },
    });
  }

  if (request.method === "GET" && path === "/hermes-agent/skill.md") {
    const md = buildUniversalPostMultiSkillMarkdown(origin, TOOLS, "SEU_TOKEN_MCP_OU_HERMES", "universal");
    return new Response(md, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="SKILL.md"',
      },
    });
  }

  if (request.method === "GET" && path === "/hermes-agent/universal-skill.md") {
    const providerParam = (url.searchParams.get("provider") || "universal") as UniversalSkillProviderId;
    const md = buildUniversalPostMultiSkillMarkdown(origin, TOOLS, "SEU_TOKEN_MCP_OU_HERMES", providerParam);
    return new Response(md, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="SKILL.md"',
      },
    });
  }

  if (request.method === "GET" && path === "/hermes-agent/claude.md") {
    const md = buildUniversalPostMultiSkillMarkdown(origin, TOOLS, "SEU_TOKEN_MCP_OU_HERMES", "claude-code");
    return new Response(md, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="CLAUDE.md"',
      },
    });
  }

  if (request.method === "GET" && path === "/hermes-agent/agents.md") {
    const md = buildUniversalPostMultiSkillMarkdown(origin, TOOLS, "SEU_TOKEN_MCP_OU_HERMES", "openai-codex");
    return new Response(md, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="AGENTS.md"',
      },
    });
  }

  if (request.method === "GET" && path === "/hermes-agent/gemini.md") {
    const md = buildUniversalPostMultiSkillMarkdown(origin, TOOLS, "SEU_TOKEN_MCP_OU_HERMES", "google-gemini");
    return new Response(md, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="GEMINI.md"',
      },
    });
  }

  if (request.method === "GET" && path === "/hermes-agent/install-skill.sh") {
    const script = buildOneClickInstallBashScript(origin, "SEU_TOKEN_MCP_OU_HERMES");
    return new Response(script, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/x-shellscript; charset=utf-8",
        "Content-Disposition": 'attachment; filename="install-postmulti-skill.sh"',
      },
    });
  }

  if (request.method === "GET" && path === "/hermes-agent/openapi.json") {
    return jsonResponse(buildHermesOpenApiSpec(origin, TOOLS));
  }

  // SSE endpoint handshake para clientes MCP/Hermes que abrem stream GET em /hermes-agent
  if (
    request.method === "GET" &&
    (path === "/hermes-agent" || path === "/hermes-agent/sse") &&
    (request.headers.get("accept") || "").includes("text/event-stream")
  ) {
    const sseBody = `event: endpoint\ndata: /hermes-agent\n\n`;
    return new Response(sseBody, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  }

  // Exige o mesmo token seguro do MCP ou chave restrita pmia_hermes_...
  const rawAuthToken =
    (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim() ||
    (request.headers.get("x-hermes-token") || request.headers.get("x-api-key") || "").trim();
  if (!env.MCP_ACCESS_TOKEN && !rawAuthToken.startsWith("pmia_hermes_")) {
    return jsonResponse(
      { error: "Servidor sem token configurado. Defina MCP_ACCESS_TOKEN no Cloudflare." },
      503,
    );
  }

  const challenge = {
    "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
  };
  const quem = await authorizeMcp(request, env);
  if (!quem.autorizado) {
    return jsonResponse({ error: quem.recusa || "Não autorizado" }, 401, challenge);
  }

  const scopedEnv = await scopeEnvForCaller(env, quem);
  const availableTools = ferramentasDoPlano(
    scopedEnv.PMIA_ACCOUNT_PLAN,
    scopedEnv.HERMES_KEY_SCOPES,
    scopedEnv.HERMES_KEY_CATEGORIES,
  );

  // GET /hermes-agent ou GET /hermes-agent/tools -> catálogo completo ou filtrado
  if (request.method === "GET" && (path === "/hermes-agent" || path === "/hermes-agent/tools")) {
    const category = url.searchParams.get("category");
    const query = url.searchParams.get("q");
    const format = (url.searchParams.get("format") || "mcp").toLowerCase();
    const filtered = filterHermesTools(availableTools, { category, query });

    const countsByCategory: Record<string, number> = {};
    for (const c of HERMES_CATEGORIES) countsByCategory[c.id] = 0;
    for (const t of availableTools) {
      const cat = categorizeMcpTool(t.name);
      countsByCategory[cat] = (countsByCategory[cat] || 0) + 1;
    }

    if (format === "hermes_xml") {
      return jsonResponse({
        agent: "hermes",
        server: SERVER_INFO,
        totalTools: availableTools.length,
        matchedTools: filtered.length,
        categories: HERMES_CATEGORIES,
        countsByCategory,
        systemPromptXml: toHermesXmlToolsPrompt(filtered),
        tools: toOpenAiFunctionTools(filtered),
      });
    }

    if (format === "openai") {
      return jsonResponse({
        agent: "hermes",
        server: SERVER_INFO,
        totalTools: availableTools.length,
        matchedTools: filtered.length,
        categories: HERMES_CATEGORIES,
        countsByCategory,
        tools: toOpenAiFunctionTools(filtered),
      });
    }

    return jsonResponse({
      agent: "hermes",
      server: SERVER_INFO,
      protocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
      totalTools: availableTools.length,
      matchedTools: filtered.length,
      categories: HERMES_CATEGORIES,
      countsByCategory,
      endpoints: {
        mcp: `${origin}/hermes-agent`,
        tools: `${origin}/hermes-agent/tools`,
        call: `${origin}/hermes-agent/call`,
        skillMd: `${origin}/hermes-agent/skill.md`,
        configYaml: `${origin}/hermes-agent/config.yaml`,
        openApi: `${origin}/hermes-agent/openapi.json`,
      },
      tools: filtered,
    });
  }

  // POST /hermes-agent ou POST /hermes-agent/call
  if (request.method === "POST" && (path === "/hermes-agent" || path === "/hermes-agent/call")) {
    const rawText = await request.text();
    let parsedJson: unknown = null;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      parsedJson = null;
    }

    // 1. Se for JSON-RPC 2.0 (cliente MCP nativo do Hermes Agent), processa via handleRpc
    if (
      parsedJson &&
      typeof parsedJson === "object" &&
      ((Array.isArray(parsedJson) && parsedJson[0]?.jsonrpc === "2.0") ||
        (parsedJson as Record<string, unknown>).jsonrpc === "2.0")
    ) {
      if (Array.isArray(parsedJson)) {
        const responses: unknown[] = [];
        for (const m of parsedJson as JsonRpcRequest[]) {
          const res = await handleRpc(scopedEnv, m, origin);
          if (res.status !== 202) responses.push(await res.json());
        }
        return responses.length > 0
          ? jsonResponse(responses)
          : new Response(null, { status: 202, headers: corsHeaders });
      }
      return await handleRpc(scopedEnv, parsedJson as JsonRpcRequest, origin);
    }

    // 2. Caso contrário, interpreta chamada REST / OpenAI tool_calls / Hermes XML <tool_call>
    const calls = parseHermesToolCallPayload(parsedJson ?? rawText);
    if (calls.length === 0) {
      return jsonResponse(
        {
          error:
            'Nenhuma chamada de ferramenta encontrada. Envie JSON {"name": "...", "arguments": {...}}, OpenAI tool_calls, JSON-RPC 2.0 ou XML <tool_call>.',
        },
        400,
      );
    }

    const results = [];
    for (const c of calls) {
      try {
        const output = await callTool(scopedEnv, c.name, c.arguments, origin);
        results.push({
          id: c.id,
          name: c.name,
          ok: true,
          result: output,
          toolResponseXml: formatHermesToolResponseXml(c.name, output),
        });
      } catch (e) {
        const errMsg = e instanceof Error ? e.message : "Erro desconhecido";
        results.push({
          id: c.id,
          name: c.name,
          ok: false,
          error: errMsg,
          toolResponseXml: formatHermesToolResponseXml(c.name, { error: errMsg }),
        });
      }
    }

    if (results.length === 1) {
      const single = results[0];
      return jsonResponse(single, single.ok ? 200 : 400);
    }
    return jsonResponse({ ok: results.every((r) => r.ok), results });
  }

  return jsonResponse({ error: "Rota ou método não suportado no gateway Hermes" }, 405);
}

// ==================================================================
// OAuth 2.1 authorization server (stateless)
// ==================================================================

function oauthProtectedResource(origin: string): Response {
  return jsonResponse({
    resource: `${origin}/mcp-server`,
    authorization_servers: [origin],
  });
}

function oauthAuthServerMetadata(origin: string): Response {
  return jsonResponse({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["mcp"],
  });
}

async function oauthRegister(request: Request): Promise<Response> {
  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    /* empty body allowed */
  }
  const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  const clientId = `pmia-client-${b64urlFromBytes(crypto.getRandomValues(new Uint8Array(12)))}`;
  return jsonResponse(
    {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      redirect_uris: redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code"],
      response_types: ["code"],
      client_name: typeof body.client_name === "string" ? body.client_name : "MCP Client",
    },
    201
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// O código de autorização vai para o redirect_uri — e quem tem o código (com o
// verifier do PKCE que ele mesmo escolheu) troca por um token de 90 dias. Então
// o destino tem de ser https de verdade (ou loopback, para cliente local), e a
// tela de consentimento mostra para onde ele vai antes de a pessoa colar o token.
export function redirectUriValido(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  if (u.protocol === "https:") return u;
  const loopback = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  if (u.protocol === "http:" && loopback) return u;
  return null;
}

// A tela recebe um segredo colado: não pode ser emoldurada por outro site
// (clickjacking) nem ficar em cache.
const consentHeaders: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
};

function consentPage(params: Record<string, string>, errorMsg?: string): Response {
  const hidden = Object.entries(params)
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(String(v))}">`)
    .join("\n");
  const destino = redirectUriValido(params.redirect_uri || "")?.host || "";
  const aviso = destino
    ? `<p style="font-size:13px;color:#9aa3b2;margin:0 0 16px">
      A autorização será enviada para <strong style="color:#e6e8ef">${escapeHtml(destino)}</strong>.
      Só continue se foi você quem iniciou a conexão.
    </p>`
    : "";
  const err = errorMsg
    ? `<p style="color:#ef4444;font-size:14px;margin:0 0 12px">${errorMsg}</p>`
    : "";
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Autorizar — PostMulti IA</title></head>
<body style="margin:0;background:#0b0d14;color:#e6e8ef;font-family:system-ui,-apple-system,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px">
  <form method="POST" action="/oauth/authorize" style="width:100%;max-width:400px;background:#141826;border:1px solid #232838;border-radius:16px;padding:28px">
    <h1 style="font-size:20px;margin:0 0 6px">Autorizar acesso</h1>
    <p style="font-size:14px;color:#9aa3b2;margin:0 0 20px">
      Uma IA está pedindo acesso para publicar nas suas redes via PostMulti IA.
      Cole seu <strong>token MCP</strong> para autorizar.
    </p>
    ${aviso}
    ${err}
    ${hidden}
    <input type="password" name="mcp_token" placeholder="pmia_..." autocomplete="off" required
      style="width:100%;box-sizing:border-box;padding:12px 14px;border-radius:10px;border:1px solid #232838;background:#0b0d14;color:#e6e8ef;font-size:14px;margin-bottom:16px">
    <button type="submit"
      style="width:100%;padding:12px;border:0;border-radius:10px;background:#00c8ff;color:#00121a;font-size:15px;font-weight:600;cursor:pointer">
      Autorizar
    </button>
    <p style="font-size:12px;color:#6b7280;margin:16px 0 0">
      O token é o mesmo que você gerou em Configurações → Integração MCP.
    </p>
  </form>
</body></html>`;
  return new Response(html, { status: 200, headers: consentHeaders });
}

// Vale para o GET e para o POST do /oauth/authorize: o POST pode ser montado à
// mão, então não herda a validação da tela.
function erroDeAutorizacao(params: Record<string, string>): string | null {
  if (!params.redirect_uri) return "redirect_uri ausente";
  if (!redirectUriValido(params.redirect_uri)) return "redirect_uri inválido: use https (ou http em localhost)";
  if (!params.code_challenge) return "code_challenge ausente: PKCE S256 é obrigatório";
  if (params.code_challenge_method !== "S256") return "code_challenge_method deve ser S256";
  return null;
}

const AUTH_PARAM_KEYS = [
  "client_id",
  "redirect_uri",
  "response_type",
  "scope",
  "state",
  "code_challenge",
  "code_challenge_method",
  "resource",
];

async function oauthAuthorize(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const secret = env.MCP_ACCESS_TOKEN;
  if (!secret) return new Response("Servidor sem token configurado (MCP_ACCESS_TOKEN).", { status: 503 });

  if (request.method === "GET") {
    const params: Record<string, string> = {};
    for (const k of AUTH_PARAM_KEYS) {
      const v = url.searchParams.get(k);
      if (v !== null) params[k] = v;
    }
    const erro = erroDeAutorizacao(params);
    if (erro) return new Response(erro, { status: 400 });
    return consentPage(params);
  }

  if (request.method === "POST") {
    const form = await request.formData();
    const params: Record<string, string> = {};
    for (const k of AUTH_PARAM_KEYS) {
      const v = form.get(k);
      if (typeof v === "string") params[k] = v;
    }
    const submittedToken = String(form.get("mcp_token") || "");
    const erro = erroDeAutorizacao(params);
    if (erro) return new Response(erro, { status: 400 });

    if (!timingSafeEqual(submittedToken, secret)) {
      return consentPage(params, "Token inválido. Verifique e tente novamente.");
    }

    const code = await signPayload(secret, {
      typ: "code",
      ru: params.redirect_uri,
      cc: params.code_challenge,
      exp: Math.floor(Date.now() / 1000) + CODE_TTL,
    });

    const redirect = new URL(params.redirect_uri);
    redirect.searchParams.set("code", code);
    if (params.state) redirect.searchParams.set("state", params.state);
    return new Response(null, { status: 302, headers: { ...corsHeaders, Location: redirect.toString() } });
  }

  return new Response("Método não suportado", { status: 405 });
}

async function oauthToken(request: Request, env: Env): Promise<Response> {
  const secret = env.MCP_ACCESS_TOKEN;
  if (!secret) return jsonResponse({ error: "server_error" }, 503);

  let data: Record<string, string> = {};
  const ct = request.headers.get("content-type") || "";
  try {
    if (ct.includes("application/json")) {
      data = (await request.json()) as Record<string, string>;
    } else {
      const form = await request.formData();
      for (const [k, v] of form.entries()) data[k] = String(v);
    }
  } catch {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  if (data.grant_type !== "authorization_code") {
    return jsonResponse({ error: "unsupported_grant_type" }, 400);
  }

  const code = data.code || "";
  const payload = await verifyPayload(secret, code);
  if (!payload || payload.typ !== "code") {
    return jsonResponse({ error: "invalid_grant", error_description: "Código inválido ou expirado" }, 400);
  }
  if (data.redirect_uri && data.redirect_uri !== payload.ru) {
    return jsonResponse({ error: "invalid_grant", error_description: "redirect_uri não confere" }, 400);
  }

  // PKCE é obrigatório: um código emitido antes desta regra (sem challenge)
  // não é mais aceito — o cliente só precisa conectar de novo.
  const challenge = String(payload.cc || "");
  if (!challenge) {
    return jsonResponse({ error: "invalid_grant", error_description: "Código sem PKCE" }, 400);
  }
  const verifier = data.code_verifier || "";
  if (!verifier) return jsonResponse({ error: "invalid_request", error_description: "code_verifier ausente" }, 400);
  const computed = await sha256b64url(verifier);
  if (!timingSafeEqual(computed, challenge)) {
    return jsonResponse({ error: "invalid_grant", error_description: "PKCE inválido" }, 400);
  }

  const accessToken = await signPayload(secret, {
    typ: "at",
    exp: Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL,
  });

  return jsonResponse({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL,
    scope: "mcp",
  });
}

// ==================================================================
// Router (Cloudflare Pages middleware entry point)
// ==================================================================

export const onRequest = async (context: Ctx): Promise<Response> => {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  const origin = url.origin;
  if (env.PMIA_READ_ONLY === "true" && !["GET", "HEAD", "OPTIONS"].includes(request.method) && !["/api/login", "/api/entrar"].includes(path)) {
    return new Response(JSON.stringify({ error: "Aplicativo em manutenção para migração. Tente novamente depois." }), { status: 503, headers: { "content-type": "application/json", "retry-after": "300" } });
  }

  const isApi =
    path === "/mcp-server" ||
    path === "/hermes-agent" ||
    path.startsWith("/hermes-agent/") ||
    path.startsWith("/oauth/") ||
    path.startsWith("/.well-known/oauth-");

  if (!isApi) {
    // A TRAVA DO PLANO MORA AQUI, e não em cada rota: são cinquenta rotas, e a
    // de número cinquenta e um nasceria destravada — porque destravado é o
    // estado que funciona, e ninguém repara. Fora do regime de contas isto não
    // faz nada e nem chega a ler a sessão.
    if (request.method !== "OPTIONS") {
      const travado = await bloquearSeNaoLiberado(request, env, path);
      if (travado) return travado;
    }
    // E o LIMITE do plano logo depois da trava de acesso, pela mesma razão de
    // morar aqui: a rota que gasta cota não pode depender de alguém lembrar de
    // contar. A diferença é que este precisa ver a resposta — ele só debita o
    // que deu certo — então embrulha o `next` em vez de rodar antes dele.
    return comLimiteDoPlano(request, env, path, () => context.next());
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    if (path === "/mcp-server") return await handleMcp(request, env);
    if (path === "/hermes-agent" || path.startsWith("/hermes-agent/")) {
      return await handleHermesGateway(request, env, path);
    }

    if (path === "/.well-known/oauth-protected-resource" || path.startsWith("/.well-known/oauth-protected-resource/")) {
      return oauthProtectedResource(origin);
    }
    if (path === "/.well-known/oauth-authorization-server" || path.startsWith("/.well-known/oauth-authorization-server/")) {
      return oauthAuthServerMetadata(origin);
    }
    if (path === "/oauth/register") return await oauthRegister(request);
    if (path === "/oauth/authorize") return await oauthAuthorize(request, env);
    if (path === "/oauth/token") return await oauthToken(request, env);

    return context.next();
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro interno";
    return jsonResponse({ error: "server_error", error_description: msg }, 500);
  }
};

