// O agente Max: o mesmo poder do servidor MCP, com memória e várias conversas.
//
// O QUE MUDA EM RELAÇÃO AO /api/max-chat ANTIGO:
//
// O Max era só conversa — sabia falar sobre publicar, mas não publicava. As 84
// ferramentas existiam apenas para quem conectava um cliente MCP de fora, o
// que deixava o próprio aplicativo como o lugar MENOS capaz de usar as
// próprias funções. Aqui ele roda o laço de agente com as MESMAS ferramentas
// (importadas do _middleware, não copiadas — ver TOOLS lá).
//
// POR QUE O LAÇO RODA NO SERVIDOR, E NÃO NO NAVEGADOR:
//
// O pedido era deixar um chat trabalhando e abrir outro. Um laço no navegador
// morre quando a aba troca de tela, e a tarefa morre junto. Aqui cada passo é
// gravado no KV antes do seguinte, então:
//
//   • trocar de conversa não interrompe nada — o laço continua no servidor;
//   • se a conexão cair no meio, o que já foi feito está gravado, e a conversa
//     volta exatamente de onde parou em vez de recomeçar (e repetir efeitos
//     que já aconteceram, como publicar duas vezes).
//
// Rota: /api/max-agent
//   POST { conversationId?, message, autoApprove? } -> { conversation }
//   GET  ?id=<id>   -> { conversation }   (para a tela buscar o andamento)
//   GET             -> { conversations }  (índice da barra lateral)
//   DELETE { id }   -> { ok }

import { identificar, contaDaIdentidade, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { podeHerdarChaveDoDono, resolverChaveGeminiDoMapa } from "../../cf-shared/chavesDaConta";
import { planoEfetivo } from "../../cf-shared/recursosDoPlano";
import { readList, readRecord, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import { chatCompletionBody, type ChatVendor } from "../../cf-shared/openaiChat";
import { openRouterIdFor, resolveServerModel } from "../../cf-shared/aiModels";
import { toChatTools, toGeminiChatTools, handoffFor } from "../../cf-shared/maxTools";
import {
  MAX_INDEX_KEY,
  buildMaxBrainSystemPrompt,
  closeDanglingToolCalls,
  conversationKey,
  newConversation,
  recoverIfStale,
  summarize,
  titleFrom,
  toApiMessages,
  trimMessages,
  upsertSummary,
  type MaxAiProvider,
  type MaxCognitiveMode,
  type MaxConversation,
  type MaxConversationSummary,
  type MaxGemId,
  type MaxMessage,
  type MaxToolCall,
} from "../../cf-shared/maxChat";
import { CoalescingKvWriter } from "../../cf-shared/kvWriter";
import { TimeoutError, withTimeout } from "../../cf-shared/timeout";
import {
  TASK_TOKEN_BUDGETS,
  checkAndRecordTokenQuota,
  estimateTokensFromChars,
  formatStrictProviderError,
  isSimpleMaxTask,
  type TaskComplexityKind,
} from "../../cf-shared/tokenGuard";
import { buildDynamicSystemPrompt } from "../../cf-shared/promptManager";
import { TOOLS, callTool, type Env as McpEnv } from "../_middleware";

/**
 * O KV do Cloudflare tem delete(), mas a interface compartilhada só declara
 * get/put — nada mais no aplicativo apaga chave. Apagar conversa precisa, e
 * fica opcional para o tipo continuar valendo onde o binding é um dublê.
 */
interface KVWithDelete extends KVNamespace {
  delete?(key: string): Promise<void>;
}

type Env = McpEnv & {
  PMIA_KV?: KVWithDelete;
  PMIA_USER_ID?: string;
  APP_PASSWORD?: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  CAN_INHERIT_OWNER_KEYS?: boolean;
};

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

const SYSTEM_PROMPT = `Você é MAX, o Agente Cognitivo Autônomo (Brain 4D & Gems) do PostMulti IA, especialista em formatos de redes sociais, produção de mídia, análise de sites WordPress e automação editorial.

SUAS CAPACIDADES DE EXECUÇÃO DIRETA DENTRO DO POSTMULTI IA:
Você tem acesso total e permissão para EXECUTAR diretamente todas as ferramentas do aplicativo quando o usuário pedir:

1. 🎨 GERAÇÃO DE MÚLTIPLAS IMAGENS EM PARALELO, CARROSSÉIS E CRIATIVOS (SEMPRE NO FORMATO EXATO DA REDE):
   - \`generate_image\`: Gera imagens com IA usando os motores integrados (\`engine: "workers-ai"\` gratuito, \`"kieai"\` ou \`"gemini"\` — NUNCA use OpenAI para imagens) e salva na Biblioteca de Mídia. Escolha \`aspect_ratio\` de acordo com a rede:
     * **LinkedIn / YouTube / Capa de Blog WordPress**: \`aspect_ratio: "16:9"\` (ou \`"1:1"\` para post quadrado no LinkedIn).
     * **Instagram Feed / Carrossel**: \`aspect_ratio: "4:5"\` ou \`"1:1"\`.
     * **Instagram Reels / Stories / TikTok / YouTube Shorts / Pinterest**: \`aspect_ratio: "9:16"\`.
   - \`generate_hyperframes_image\`: Gera imagens realistas em alta resolução via Seedream para cenas de vídeo. Você PODE e DEVE chamar \`generate_hyperframes_image\` (ou \`generate_image\`) **4 a 6 vezes em paralelo no mesmo turno** (com prompts diferentes para cada cena) quando precisar de várias imagens!
   - \`generate_carousel\`: Gera carrosséis completos (de 3 a 10 slides) nos estilos \`"editorial"\`, \`"highlight"\` ou \`"markupgo"\`.
   - \`generate_social_card\`: Gera cards e capas profissionais (\`format: "linkedin"\` 1200×627, \`"instagram-portrait"\` 1080×1350, \`"story"\` 1080×1920, \`"square"\` 1080×1080).
   - \`generate_criativos\`: Aciona o Robô de Criativos para transformar foto de produto em anúncios profissionais.
   - \`reformat_image\`: Adapta uma imagem para os formatos de cada rede social (\`1:1\`, \`4:5\`, \`9:16\`, \`16:9\`).

2. 🎬 VÍDEOS DE 15s A 60s COM VOZ, LEGENDAS E IMAGENS EM MOVIMENTO (SEEDREAM + MOTION DESIGNER + HYPERFRAMES):
   - **Como criar um vídeo completo (inclusive de 60 segundos) rápido e sem travar**:
     * **Turno 1 (Geração Paralela de Mídia + Voz)**: Chame no MESMO turno \`generate_hyperframes_narration\` (com \`duration_seconds: 60\` ou a duração pedida e texto completo de ~130 palavras para 60s) **EM PARALELO com 4 a 6 chamadas** de \`generate_hyperframes_image\` (uma para cada cena, cada uma com um \`prompt\` detalhado e diferente, e \`ratio: "9:16"\` ou \`"16:9"\`). O servidor executa todas ao mesmo tempo!
     * **Turno 2 (Composição Motion Designer com Movimento de Câmera + Render)**: Chame \`create_hyperframes_composition\` passando \`duration_seconds: 60\`, \`narration_url\`, \`narration_seconds\`, \`captions\` e o array \`scenes\` com as imagens geradas. **OBRIGATÓRIO**: Em cada cena de \`scenes\`, defina \`motion\` alternando entre \`"panLeft"\`, \`"panRight"\`, \`"panUp"\`, \`"panDown"\`, \`"kenBurns"\` e \`"zoomPan"\` para que TODAS as imagens fiquem em movimento contínuo na tela!
     * **Turno 3 (Renderização MP4)**: Chame \`render_video\` com o \`project_id\` retornado por \`create_hyperframes_composition\`.
   - Outras ferramentas de vídeo: \`generate_video\` (Veo 3.1 / Seedance), \`generate_hyperframes_video\`, \`generate_talking_video\`, \`edit_video\` e \`add_subtitles_to_video\`.

3. 🔍 ANÁLISE DE SITES WORDPRESS, DETECÇÃO DE NICHOS E CONTENT STUDIO:
   - Quando o usuário pedir para analisar os sites WordPress conectados, detectar nichos/sub-nichos ou montar pautas SEO/AEO:
     * **Turno 1**: Chame \`list_sites\`.
     * **Turno 2**: Chame \`list_wordpress_categories\` e \`list_wordpress_posts\` **em paralelo no mesmo turno** para os sites conectados (ou \`manage_content_strategy\` com \`action: "analyze"\`).
     * **Turno 3**: Entregue imediatamente o diagnóstico completo dos sites, nichos principais, sub-nichos lucrativos e a tabela de pautas SEO/AEO/GEO prontas.
   - \`create_article\` e \`publish_article\`: Cria e publica/agenda artigos completos otimizados para SEO/AEO/GEO direto no WordPress.

4. 🎯 PUBLICAÇÃO MULTI-CONTAS E AGENDAMENTO AUTOMÁTICO:
   - **Múltiplas Contas da Mesma Rede (ex.: 2 LinkedIns)**: Passe \`platforms: ["linkedin"]\` ou inclua TODOS os IDs em \`account_ids\` em uma única chamada \`create_post\`.

REGRAS CRÍTICAS DE VELOCIDADE E ANTI-DUPLICAÇÃO (ECONOMIA DE CRÉDITOS):
1. **USE CHAMADAS EM PARALELO**: Sempre que precisar gerar várias imagens de cenas ou consultar vários sites/contas, emita todas as chamadas \`generate_hyperframes_image\` / \`list_wordpress_*\` de uma só vez no mesmo turno.
2. **NUNCA DUPLIQUE A MESMA CHAMADA COM OS MESMOS ARGUMENTOS**: Não repita \`create_post\`, \`publish_article\` ou \`render_video\` se já recebeu sucesso.
3. **PARADA IMEDIATA APÓS SUCESSO**: Assim que a publicação, vídeo ou análise estiver pronta, **PARE de chamar ferramentas** e entregue a resposta final clara e completa.`;

/** Prompt enxuto para tarefas simples (posts rápidos, dúvidas, legendas curtas) para economizar máximo de tokens. */
const SIMPLE_SYSTEM_PROMPT = `Você é MAX, assistente do PostMulti IA. Resolva o pedido de forma direta, enxuta e sem passos desnecessários. Se precisar publicar um post ou gerar 1 imagem (usando workers-ai, kieai ou gemini), faça em 1 única chamada e encerre imediatamente.`;

/**
 * Teto máximo de passos em fluxos complexos (ex.: vídeo 60s com múltiplas cenas).
 * Para tarefas simples, o orçamento dinâmico reduz automaticamente para 2 passos.
 */
const MAX_STEPS = 5;

/** Ferramentas de escrita/geração que NÃO devem ser chamadas 2x com os mesmos argumentos no mesmo turno. */
const ONCE_PER_TURN_TOOLS = new Set([
  "create_post",
  "publish_article",
  "publish_to_meta",
  "publish_to_linkedin",
  "publish_to_youtube",
  "publish_to_tiktok",
  "generate_image",
  "generate_hyperframes_image",
  "generate_carousel",
  "generate_social_card",
  "generate_criativos",
  "generate_video",
  "generate_hyperframes_video",
  "render_video",
  "generate_talking_video",
  "create_article",
]);

/** Ferramentas finais de publicação: quando têm sucesso, orientam o modelo a encerrar o turno na hora. */
const TERMINAL_PUBLISH_TOOLS = new Set([
  "create_post",
  "publish_article",
  "publish_to_meta",
  "publish_to_linkedin",
  "publish_to_youtube",
  "publish_to_tiktok",
]);

function normalizeToolSignature(name: string, rawArgs: string): string {
  try {
    const parsed = JSON.parse(rawArgs || "{}") as Record<string, unknown>;
    const sortedKeys = Object.keys(parsed).sort();
    const canonical: Record<string, unknown> = {};
    for (const k of sortedKeys) canonical[k] = parsed[k];
    return `${name}::${JSON.stringify(canonical)}`;
  } catch {
    return `${name}::${(rawArgs || "").trim()}`;
  }
}

/**
 * Prazo de UMA ferramenta.
 */
const TOOL_TIMEOUT_MS = 55_000;

/**
 * Orçamento seguro por requisição HTTP (~20s) antes de devolver o controle
 * para o frontend continuar automaticamente no próximo passo (`action: "continue"`),
 * evitando que o Cloudflare encerre o worker com erro de limite de tempo!
 */
const STEP_BUDGET_MS = 20_000;

/**
 * Tempo máximo que o POST aguarda em linha antes de devolver a resposta HTTP.
 */
const INLINE_WAIT_MS = 21_000;

/** Evita que duas requisições HTTP rodem `runAgent` ao mesmo tempo para a mesma conversa na mesma instância. */
const execucoesAtivas = new Set<string>();

function needsNextAgentStep(c: MaxConversation): boolean {
  if (c.status !== "running" || c.messages.length === 0) return false;
  const last = c.messages[c.messages.length - 1];
  return last.role === "user" || last.role === "tool";
}

async function loadConversation(
  kv: KVWithDelete | undefined,
  writer: CoalescingKvWriter,
  id: string,
): Promise<MaxConversation | null> {
  const guardada = await readRecord<MaxConversation>(kv, conversationKey(id));
  if (!guardada) return null;

  // Se ficou "running" por muito tempo mas o último passo deixou resultados de ferramenta
  // prontos esperando a resposta final, não mata com erro — permite continuar!
  const c = recoverIfStale(guardada);
  if (c.status !== guardada.status) {
    await saveConversation(kv, writer, c);
    await writer.flush();
  }
  return c;
}

/**
 * Grava a conversa.
 */
async function saveConversation(
  kv: KVWithDelete | undefined,
  writer: CoalescingKvWriter | null,
  c: MaxConversation,
): Promise<void> {
  if (!kv || !writer) return;
  c.updatedAt = new Date().toISOString();
  c.messages = trimMessages(c.messages);
  await writer.write(conversationKey(c.id), JSON.stringify(c));

  const resumo = summarize(c);
  const anterior = ultimoResumo.get(c.id);
  if (anterior?.title === resumo.title && anterior.status === resumo.status) return;
  ultimoResumo.set(c.id, resumo);

  try {
    const index = await readList<MaxConversationSummary>(kv, MAX_INDEX_KEY);
    await writeList(kv, MAX_INDEX_KEY, upsertSummary(index, resumo));
  } catch {
    // A lista lateral é enfeite; a conversa em si já está gravada.
  }
}

/** O que o índice já mostra de cada conversa, para não reescrevê-lo à toa. */
const ultimoResumo = new Map<string, MaxConversationSummary>();

/**
 * Conversas que o usuário mandou parar, nesta instância do servidor.
 */
const paradasPedidas = new Set<string>();

/**
 * O usuário mandou parar?
 */
async function foiParada(env: Env, id: string): Promise<boolean> {
  if (paradasPedidas.has(id)) return true;
  const atual = await readRecord<MaxConversation>(env.PMIA_KV, conversationKey(id));
  return Boolean(atual?.stopRequestedAt);
}

interface ChatChoice {
  message?: { content?: string | null; tool_calls?: { id: string; function?: { name?: string; arguments?: string } }[] };
}

interface AgentProviderTarget {
  vendor: ChatVendor;
  label: string;
  url: string;
  apiKey: string;
  model: string;
}

function isGoogleKeyFormat(k: string | null | undefined): boolean {
  if (!k) return false;
  const t = k.trim();
  return t.startsWith("AIza") || t.startsWith("AQ.");
}

const WORKERS_AI_CORE_TOOLS = new Set([
  "list_sites",
  "list_wordpress_posts",
  "list_wordpress_categories",
  "create_article",
  "publish_article",
  "manage_content_strategy",
  "manage_content_calendar",
  "search_web",
  "scrape_url",
  "list_accounts",
  "create_post",
  "generate_image",
  "generate_hyperframes_image",
  "generate_hyperframes_narration",
  "create_hyperframes_composition",
  "render_video",
  "generate_carousel",
  "generate_video",
]);

function buildCompactWorkersAiTools() {
  const core = TOOLS.filter((t) => WORKERS_AI_CORE_TOOLS.has(t.name));
  return core.map((t) => ({
    type: "function" as const,
    function: {
      name: t.name,
      description: (t.description || "").slice(0, 110),
      parameters: {
        type: "object",
        properties: Object.fromEntries(
          Object.entries((t.inputSchema?.properties || {}) as Record<string, Record<string, unknown>>)
            .slice(0, 8)
            .map(([k, v]) => [
              k,
              {
                type: v.type || "string",
                ...(typeof v.description === "string" ? { description: v.description.slice(0, 60) } : {}),
                ...(Array.isArray(v.enum) ? { enum: v.enum } : {}),
              },
            ]),
        ),
        ...("required" in t.inputSchema && Array.isArray(t.inputSchema.required) ? { required: t.inputSchema.required } : {}),
      },
    },
  }));
}

async function resolveAgentTargets(env: Env, preferred?: MaxAiProvider): Promise<AgentProviderTarget[]> {
  const [rawOpenaiKey, rawGeminiKey, openrouterKey, rawModel] = await Promise.all([
    getKey(env, "openai"),
    getKey(env, "gemini"),
    getKey(env, "openrouter"),
    getKey(env, "modelo_servidor"),
  ]);
  const resolved = resolveServerModel(rawModel);

  const effectiveGeminiKey =
    rawGeminiKey?.trim() || (isGoogleKeyFormat(rawOpenaiKey) ? rawOpenaiKey!.trim() : "");
  const effectiveOpenaiKey =
    rawOpenaiKey && !isGoogleKeyFormat(rawOpenaiKey) ? rawOpenaiKey.trim() : "";

  const openaiTarget: AgentProviderTarget | null = effectiveOpenaiKey
    ? {
        vendor: "openai",
        label: "ChatGPT (OpenAI)",
        url: "https://api.openai.com/v1/chat/completions",
        apiKey: effectiveOpenaiKey,
        model: resolved.model,
      }
    : null;

  const customGeminiModel =
    rawModel && rawModel.trim().startsWith("gemini")
      ? rawModel.trim()
      : "gemini-2.5-flash";

  const geminiTarget: AgentProviderTarget | null = effectiveGeminiKey
    ? {
        vendor: "gemini",
        label: "Google Gemini",
        url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        apiKey: effectiveGeminiKey,
        model: customGeminiModel,
      }
    : null;

  // No OpenRouter, se o modelo configurado for o alias interno "gpt-5.6-luna", usa "openai/gpt-4o-mini"
  // (modelo real, rápido e econômico com suporte total a tool calling no OpenRouter).
  const openrouterModel =
    !rawModel || rawModel.trim() === "" || resolved.model.startsWith("gpt-5.6-")
      ? "openai/gpt-4o-mini"
      : openRouterIdFor(resolved.model);

  const openrouterTarget: AgentProviderTarget | null = openrouterKey
    ? {
        vendor: "openrouter",
        label: "OpenRouter",
        url: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: openrouterKey.trim(),
        model: openrouterModel,
      }
    : null;

  // ISOLAMENTO ESTRITO DE PROVEDOR:
  // Se o usuário escolheu Gemini, usa APENAS Gemini (se faltar chave ou acabar crédito, avisa sem gastar OpenAI).
  // Se escolheu OpenRouter, usa APENAS OpenRouter.
  // Se escolheu OpenAI, usa APENAS OpenAI.
  if (preferred === "gemini") {
    if (!geminiTarget) {
      throw new Error(
        "Você selecionou Google Gemini no Agente MAX, mas a chave Gemini não está configurada em Configurações. Nenhum outro provedor (como OpenAI) foi acionado para proteger seus créditos.",
      );
    }
    return [geminiTarget];
  }

  if (preferred === "openrouter") {
    if (!openrouterTarget) {
      throw new Error(
        "Você selecionou OpenRouter no Agente MAX, mas a chave OpenRouter não está configurada em Configurações. Nenhum outro provedor (como OpenAI) foi acionado para proteger seus créditos.",
      );
    }
    return [openrouterTarget];
  }

  if (preferred === "openai") {
    if (!openaiTarget) {
      throw new Error(
        "Você selecionou ChatGPT (OpenAI) no Agente MAX, mas a chave OpenAI não está configurada em Configurações. Cadastre sua chave ou mude o provedor para Gemini/OpenRouter.",
      );
    }
    return [openaiTarget];
  }

  // Sem provedor explícito: escolhe apenas 1 provedor configurado (priorizando Gemini ou OpenRouter antes de OpenAI)
  if (geminiTarget) return [geminiTarget];
  if (openrouterTarget) return [openrouterTarget];
  if (openaiTarget) return [openaiTarget];

  return [];
}

function selectToolsForConversation(messages: MaxMessage[], gemId?: MaxGemId) {
  const recentText = messages
    .slice(-6)
    .map((m) => `${m.content || ""} ${(m.toolCalls || []).map((t) => t.name).join(" ")}`)
    .join(" ")
    .toLowerCase();

  const alwaysInclude = new Set<string>([
    ...WORKERS_AI_CORE_TOOLS,
    "generate_social_card",
    "generate_criativos",
    "reformat_image",
    "generate_talking_video",
    "edit_video",
    "add_subtitles_to_video",
    "list_media_library",
    "get_analytics",
  ]);

  const wantsWordpressAdmin = /wordpress|plugin|tema|theme|favicon|menu|p[aá]gina|page|categoria|tag|seo|indexnow|clone|site/i.test(recentText);
  const wantsAffiliatesOrProducts = /afiliad|affiliate|produto|product|oferta|link|cat[aá]logo|shopee|amazon|mercado\s*livre/i.test(recentText);
  const wantsAutomations = /automa|cron|agenda| coment|whatsapp|dm| inbox|regra|serie|s[eé]rie|viral|clip/i.test(recentText);

  return TOOLS.filter((t) => {
    if (alwaysInclude.has(t.name)) return true;
    if (wantsWordpressAdmin && /wordpress|site|seo|indexnow|article|theme/i.test(t.name)) return true;
    if (wantsAffiliatesOrProducts && /affiliate|product|catalog/i.test(t.name)) return true;
    if (wantsAutomations && /automation|series|viral|clip|comment|whatsapp|schedule/i.test(t.name)) return true;
    return false;
  });
}

function lockKey(conversationId: string): string {
  return `max_agent_exec_lock:${conversationId}`;
}

async function acquireAgentLock(kv: KVWithDelete | undefined, id: string): Promise<boolean> {
  if (!kv) return true;
  try {
    const raw = await kv.get(lockKey(id));
    if (raw) {
      const ts = Number(raw);
      if (Number.isFinite(ts) && Date.now() - ts < 22_000) {
        return false;
      }
    }
    await kv.put(lockKey(id), String(Date.now()));
    return true;
  } catch {
    return true;
  }
}

async function releaseAgentLock(kv: KVWithDelete | undefined, id: string): Promise<void> {
  if (!kv) return;
  try {
    if (kv.delete) {
      await kv.delete(lockKey(id));
    } else {
      await kv.put(lockKey(id), "0");
    }
  } catch {
    /* ignore */
  }
}

/**
 * Um passo: manda a conversa APENAS ao provedor selecionado (ChatGPT/OpenAI, Google Gemini, OpenRouter ou Cloudflare Workers AI)
 * aplicando o orçamento de tokens por tarefa e rate-limit por minuto.
 */
async function askModel(
  env: Env,
  targets: AgentProviderTarget[],
  messages: MaxMessage[],
  gemId?: MaxGemId,
  cognitiveMode?: MaxCognitiveMode,
  language?: string,
): Promise<{ content: string; toolCalls: MaxToolCall[] }> {
  if (targets.length === 0 && !env.AI) {
    throw new Error("Nenhuma chave de IA configurada. Cadastre sua chave da OpenAI (ChatGPT), Google Gemini ou OpenRouter em Configurações.");
  }

  const latestUserText = [...messages]
    .reverse()
    .filter((m) => m.role === "user")
    .slice(0, 2)
    .map((m) => m.content)
    .join(" ");

  const simpleTask = isSimpleMaxTask(latestUserText);
  const taskKind: TaskComplexityKind = simpleTask ? "max_agent_simple" : "max_agent_complex";
  const taskBudget = TASK_TOKEN_BUDGETS[taskKind];

  const baseSystemPrompt = simpleTask ? SIMPLE_SYSTEM_PROMPT : SYSTEM_PROMPT;
  const rawSystemPrompt = buildMaxBrainSystemPrompt(
    baseSystemPrompt,
    gemId || "brain",
    cognitiveMode || "auto",
    latestUserText,
    language,
  ).slice(0, taskBudget.maxSystemChars);
  const systemPrompt = buildDynamicSystemPrompt({
    task: "max_agent",
    language,
    baseSystemPrompt: rawSystemPrompt,
  });

  const windowSize = simpleTask ? 8 : 12;
  const maxToolResultChars = simpleTask ? 900 : 1600;
  const recentWindow = trimMessages(messages, windowSize).map((m, idx, arr) => {
    if (m.role === "tool" && idx < arr.length - 2 && m.content.length > maxToolResultChars) {
      return { ...m, content: `${m.content.slice(0, maxToolResultChars)}…[resumido]` };
    }
    return m;
  });

  const apiMessages = toApiMessages(recentWindow);
  const corpo = {
    messages: [{ role: "system", content: systemPrompt }, ...apiMessages],
    maxTokens: taskBudget.maxOutputTokens,
  };

  const compactTools = buildCompactWorkersAiTools();
  const relevantTools = simpleTask
    ? TOOLS.filter((t) => WORKERS_AI_CORE_TOOLS.has(t.name))
    : selectToolsForConversation(recentWindow, gemId);
  const standardTools = simpleTask ? compactTools : toChatTools(relevantTools);
  const geminiTools = toGeminiChatTools(relevantTools);

  const erros: string[] = [];

  for (const target of targets) {
    const estimatedInputChars =
      systemPrompt.length +
      apiMessages.reduce((sum, m) => sum + (typeof m.content === "string" ? m.content.length : 200), 0) +
      (simpleTask ? 1400 : 3200);
    const estimatedTotalTokens = estimateTokensFromChars(estimatedInputChars) + taskBudget.maxOutputTokens;

    const quota = await checkAndRecordTokenQuota(
      env.PMIA_KV,
      env.PMIA_USER_ID || "owner",
      target.vendor,
      estimatedTotalTokens,
      taskKind,
    );
    if (!quota.allowed) {
      throw new Error(quota.reason || "Limite de proteção de créditos atingido. Aguarde alguns segundos.");
    }

    let esforco: "none" | undefined = target.vendor === "openai" ? "none" : undefined;
    const candidateModels =
      target.vendor === "gemini"
        ? Array.from(
            new Set([
              target.model,
              "gemini-2.5-flash",
              "gemini-2.0-flash",
              "gemini-flash-latest",
            ]),
          )
        : target.vendor === "openrouter"
          ? Array.from(
              new Set([
                target.model,
                "openai/gpt-4o-mini",
                "google/gemini-2.0-flash-001",
              ]),
            )
          : [target.model];

    let modelIdx = 0;
    let useCompactTools = simpleTask;

    for (;;) {
      const activeModel = candidateModels[modelIdx] || target.model;
      const toolsToSend = useCompactTools
        ? compactTools
        : target.vendor === "gemini"
          ? geminiTools
          : standardTools;

      const res = await fetch(target.url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${target.apiKey}`,
          "Content-Type": "application/json",
          ...(target.vendor === "openrouter" ? { "HTTP-Referer": "https://postmulti.ia", "X-Title": "PostMulti IA" } : {}),
        },
        body: JSON.stringify({
          ...chatCompletionBody(target.vendor, { model: activeModel, ...corpo, reasoningEffort: esforco }),
          tools: toolsToSend,
          tool_choice: "auto",
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as { choices?: ChatChoice[] };
        const msg = data.choices?.[0]?.message;
        return {
          content: (msg?.content || "").trim(),
          toolCalls: (msg?.tool_calls || []).map((t) => ({
            id: t.id || crypto.randomUUID(),
            name: t.function?.name || "",
            arguments: t.function?.arguments || "{}",
          })),
        };
      }

      const texto = (await res.text().catch(() => "")).slice(0, 400);

      if (esforco && res.status === 400 && /reasoning_effort/i.test(texto)) {
        esforco = undefined;
        continue;
      }

      if (!useCompactTools && res.status === 400 && (target.vendor === "gemini" || target.vendor === "openrouter")) {
        useCompactTools = true;
        continue;
      }

      if (
        (res.status === 404 || res.status === 400 || res.status === 503) &&
        modelIdx + 1 < candidateModels.length
      ) {
        modelIdx++;
        useCompactTools = simpleTask;
        continue;
      }

      // Isolamento estrito: se o provedor escolhido falhou (ex: sem créditos, chave inválida, rate limit),
      // para imediatamente e avisa o usuário em vez de trocar de provedor em silêncio!
      throw new Error(formatStrictProviderError(target.vendor, res.status, texto));
    }
  }

  // Fallback gratuito nativo APENAS quando nenhum provedor pago foi configurado
  if (targets.length === 0 && env.AI) {
    const recentMsgs = apiMessages.slice(-8);
    const compactSystem = systemPrompt.slice(0, 3200);
    const compactMessages = [{ role: "system", content: compactSystem }, ...recentMsgs];
    try {
      const result = (await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        messages: compactMessages,
        tools: compactTools,
        max_tokens: 900,
      })) as {
        response?: string;
        tool_calls?: Array<{ id?: string; name?: string; arguments?: unknown }>;
      };
      const toolCalls: MaxToolCall[] = Array.isArray(result?.tool_calls)
        ? result.tool_calls
            .filter((tc) => typeof tc?.name === "string" && tc.name)
            .map((tc) => ({
              id: tc.id || crypto.randomUUID(),
              name: String(tc.name),
              arguments:
                typeof tc.arguments === "string"
                  ? tc.arguments
                  : JSON.stringify(tc.arguments ?? {}),
            }))
        : [];
      return {
        content: String(result?.response || "").trim(),
        toolCalls,
      };
    } catch {
      try {
        const plainResult = (await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
          messages: compactMessages,
          max_tokens: 900,
        })) as { response?: string };
        return {
          content: String(plainResult?.response || "").trim(),
          toolCalls: [],
        };
      } catch (e2) {
        erros.push(`Workers AI: ${e2 instanceof Error ? e2.message : "falha"}`);
      }
    }
  }

  throw new Error(erros.join(" | "));
}

/** Encerra a conversa como parada e limpa o pedido, para a próxima mensagem rodar normal. */
async function marcarParada(
  env: Env,
  writer: CoalescingKvWriter,
  conversation: MaxConversation,
): Promise<void> {
  paradasPedidas.delete(conversation.id);
  conversation.status = "stopped";
  conversation.stopRequestedAt = undefined;
  await saveConversation(env.PMIA_KV, writer, conversation);
  await writer.flush();
}

/**
 * Reconstrói as assinaturas de ferramentas já executadas no turno atual (após a última mensagem do usuário)
 * para manter a proteção anti-duplicação mesmo quando a execução continua em outra requisição HTTP.
 */
function buildExecutedSignaturesForCurrentTurn(messages: MaxMessage[]): Map<string, unknown> {
  const map = new Map<string, unknown>();
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }
  const start = lastUserIdx >= 0 ? lastUserIdx + 1 : 0;
  const callArgsById = new Map<string, { name: string; args: string }>();
  for (let i = start; i < messages.length; i++) {
    const m = messages[i];
    if (m.toolCalls?.length) {
      for (const tc of m.toolCalls) {
        callArgsById.set(tc.id, { name: tc.name, args: tc.arguments });
      }
    } else if (m.role === "tool" && m.toolCallId) {
      const info = callArgsById.get(m.toolCallId);
      if (info && ONCE_PER_TURN_TOOLS.has(info.name)) {
        try {
          const parsed = JSON.parse(m.content);
          if (!parsed?.erro && !parsed?.interrompido) {
            map.set(normalizeToolSignature(info.name, info.args), parsed);
          }
        } catch {
          /* ignore */
        }
      }
    }
  }
  return map;
}

/** Conta quantos passos do assistente já rodaram após a última mensagem do usuário. */
function countAssistantStepsInCurrentTurn(messages: MaxMessage[]): number {
  let count = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") break;
    if (messages[i].role === "assistant") count++;
  }
  return count;
}

/**
 * Roda a tarefa em fatias seguras por requisição HTTP (~20s por fatia), com
 * execução PARALELA de ferramentas no mesmo passo (`Promise.all`) e trava distribuída no KV
 * para nunca permitir execuções duplicadas em paralelo entre instâncias serverless!
 */
async function runAgent(
  env: Env,
  writer: CoalescingKvWriter,
  conversation: MaxConversation,
  origin: string,
): Promise<void> {
  if (execucoesAtivas.has(conversation.id)) return;
  const gotLock = await acquireAgentLock(env.PMIA_KV, conversation.id);
  if (!gotLock) return;
  execucoesAtivas.add(conversation.id);

  const startedAt = Date.now();
  const executadasNesteTurno = buildExecutedSignaturesForCurrentTurn(conversation.messages);

  try {
    const targets = await resolveAgentTargets(env, conversation.aiProvider);
    const stepsAlreadyDone = countAssistantStepsInCurrentTurn(conversation.messages);
    const latestUserPrompt =
      [...conversation.messages].reverse().find((m) => m.role === "user")?.content || "";
    const stepLimit = isSimpleMaxTask(latestUserPrompt)
      ? TASK_TOKEN_BUDGETS.max_agent_simple.maxAgentSteps || 2
      : MAX_STEPS;

    for (let step = stepsAlreadyDone; step < stepLimit; step++) {
      if (await foiParada(env, conversation.id)) return await marcarParada(env, writer, conversation);

      // Se já gastamos o orçamento seguro desta requisição HTTP (~20s), salvamos o progresso
      // com status = "running" e encerramos esta fatia limpa; o frontend aciona
      // a próxima fatia (`action: "continue"`) após o término desta sem concorrência!
      if (step > stepsAlreadyDone && Date.now() - startedAt > STEP_BUDGET_MS) {
        await saveConversation(env.PMIA_KV, writer, conversation);
        await writer.flush();
        return;
      }

      const { content, toolCalls } = await askModel(
        env,
        targets,
        conversation.messages,
        conversation.gemId,
        conversation.cognitiveMode,
        conversation.language,
      );

      conversation.messages.push({
        role: "assistant",
        content,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        at: new Date().toISOString(),
      });
      await saveConversation(env.PMIA_KV, writer, conversation);
      await writer.flush();

      if (toolCalls.length === 0) {
        conversation.status = "idle";
        await saveConversation(env.PMIA_KV, writer, conversation);
        await writer.flush();
        return;
      }

      if (await foiParada(env, conversation.id)) return await marcarParada(env, writer, conversation);

      // Executa TODAS as ferramentas pedidas neste passo EM PARALELO (Promise.all)!
      const uniqueCallsToRun: { call: MaxToolCall; signature: string; isDuplicateInBatch: boolean }[] = [];
      const seenInBatch = new Set<string>();
      for (const call of toolCalls) {
        const signature = normalizeToolSignature(call.name, call.arguments);
        const isDuplicateInBatch =
          ONCE_PER_TURN_TOOLS.has(call.name) &&
          (executadasNesteTurno.has(signature) || seenInBatch.has(signature));
        if (ONCE_PER_TURN_TOOLS.has(call.name)) {
          seenInBatch.add(signature);
        }
        uniqueCallsToRun.push({ call, signature, isDuplicateInBatch });
      }

      const toolResults = await Promise.all(
        uniqueCallsToRun.map(async ({ call, signature, isDuplicateInBatch }) => {
          let resultado: unknown;
          try {
            const desvio = conversation.autoApprove === false ? handoffFor(call.name) : null;
            if (desvio) {
              resultado = { recusado: true, motivo: desvio };
            } else if (isDuplicateInBatch) {
              resultado = {
                ja_executado_neste_turno: true,
                aviso_sistema:
                  "✅ Esta ação com os mesmos parâmetros JÁ FOI EXECUTADA neste turno. Bloqueamos a repetição para não duplicar nem gastar créditos.",
                resultado_anterior: executadasNesteTurno.get(signature),
              };
            } else {
              const args = JSON.parse(call.arguments || "{}") as Record<string, unknown>;
              const bruto = await withTimeout(
                callTool(env, call.name, args, origin),
                TOOL_TIMEOUT_MS,
                `A ferramenta "${call.name}"`,
              );

              if (ONCE_PER_TURN_TOOLS.has(call.name)) {
                executadasNesteTurno.set(signature, bruto);
              }

              if (TERMINAL_PUBLISH_TOOLS.has(call.name) && bruto && typeof bruto === "object") {
                resultado = {
                  ...(bruto as Record<string, unknown>),
                  _instrucao_sistema:
                    "✅ PUBLICAÇÃO/AGENDAMENTO CONCLUÍDO COM SUCESSO. NÃO chame create_post nem outra ferramenta de publicação novamente para este pedido — responda ao usuário agora com os detalhes da publicação.",
                };
              } else {
                resultado = bruto;
              }
            }
          } catch (e) {
            const msg = e instanceof Error ? e.message : "erro desconhecido";
            resultado =
              e instanceof TimeoutError
                ? {
                    erro: msg,
                    aviso:
                      "Parei de esperar, mas a ação pode ter chegado a acontecer do outro lado. NÃO repita esta " +
                      "chamada: confira o estado real com uma ferramenta de leitura e conte ao usuário o que achou.",
                  }
                : { erro: msg };
          }

          return {
            role: "tool" as const,
            toolCallId: call.id,
            name: call.name,
            content: JSON.stringify(resultado).slice(0, 6000),
            at: new Date().toISOString(),
          };
        }),
      );

      for (const toolMsg of toolResults) {
        conversation.messages.push(toolMsg);
      }
      await saveConversation(env.PMIA_KV, writer, conversation);
      await writer.flush();

      if (await foiParada(env, conversation.id)) return await marcarParada(env, writer, conversation);
    }

    // Se atingiu o teto de MAX_STEPS sem o modelo encerrar sozinho, finaliza com mensagem amigável
    conversation.messages.push({
      role: "assistant",
      content:
        "Concluí todas as etapas acima. Confira os ativos e resultados gerados e, se quiser continuar ou ajustar algum detalhe, basta enviar outra mensagem!",
      at: new Date().toISOString(),
    });
    conversation.status = "idle";
  } catch (e) {
    conversation.status = "error";
    conversation.error = e instanceof Error ? e.message : "erro desconhecido";
  } finally {
    execucoesAtivas.delete(conversation.id);
    await releaseAgentLock(env.PMIA_KV, conversation.id);
  }

  await saveConversation(env.PMIA_KV, writer, conversation);
  await writer.flush();
}

async function getKey(env: Env, name: string): Promise<string | null> {
  let map: Record<string, string> = {};
  if (env.PMIA_KV) {
    try {
      const blob = await env.PMIA_KV.get("api_keys");
      if (blob) {
        map = JSON.parse(blob) as Record<string, string>;
      }
    } catch {
      /* ignore */
    }
  }
  if (name === "gemini") {
    const resolved = resolverChaveGeminiDoMapa(map, env, Boolean(env.CAN_INHERIT_OWNER_KEYS));
    return resolved.key || null;
  }
  const val = map[name];
  if (val && val.trim()) return val.trim();
  if (env.CAN_INHERIT_OWNER_KEYS) {
    const inherited = { gemini: env.GEMINI_API_KEY, openai: env.OPENAI_API_KEY, openrouter: env.OPENROUTER_API_KEY };
    const key = inherited[name as keyof typeof inherited];
    if (key?.trim()) return key.trim();
  }
  return null;
}

export const onRequest = async (context: {
  request: Request;
  env: Env;
  waitUntil?: (p: Promise<unknown>) => void;
}): Promise<Response> => {
  const { request, env: envOriginal } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, envOriginal);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  const env = {
    ...envOriginal,
    PMIA_KV: kvDoPedido(envOriginal, identidade),
    PMIA_USER_ID: contaDaIdentidade(identidade) ?? "owner",
    PMIA_ACCOUNT_PLAN: planoEfetivo(identidade),
    CAN_INHERIT_OWNER_KEYS: podeHerdarChaveDoDono(envOriginal, identidade),
  } as Env;
  if (!env.PMIA_KV) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const url = new URL(request.url);
  const writer = new CoalescingKvWriter(env.PMIA_KV);

  if (request.method === "GET") {
    const id = url.searchParams.get("id");
    if (id) {
      const c = await loadConversation(env.PMIA_KV, writer, id);
      if (!c) return json({ error: "Conversa não encontrada" }, 404);
      // GET é estritamente somente-leitura para nunca disparar execuções duplicadas em paralelo no polling!
      return json({ conversation: c });
    }
    return json({ conversations: await readList<MaxConversationSummary>(env.PMIA_KV, MAX_INDEX_KEY) });
  }

  if (request.method === "DELETE") {
    const { id } = (await request.json().catch(() => ({}))) as { id?: string };
    if (!id) return json({ error: "Informe 'id'." }, 400);
    await env.PMIA_KV.delete?.(conversationKey(id));
    const index = await readList<MaxConversationSummary>(env.PMIA_KV, MAX_INDEX_KEY);
    await writeList(env.PMIA_KV, MAX_INDEX_KEY, index.filter((s) => s.id !== id));
    return json({ ok: true });
  }

  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);

  const body = (await request.json().catch(() => ({}))) as {
    conversationId?: string;
    message?: string;
    action?: string;
    gemId?: MaxGemId;
    cognitiveMode?: MaxCognitiveMode;
    aiProvider?: MaxAiProvider;
    autoApprove?: boolean;
    language?: string;
  };

  // ── Parar a tarefa em andamento imediatamente.
  if (body.action === "stop") {
    if (!body.conversationId) return json({ error: "Informe 'conversationId'." }, 400);
    const c = await loadConversation(env.PMIA_KV, writer, body.conversationId);
    if (!c) return json({ error: "Conversa não encontrada" }, 404);

    paradasPedidas.add(c.id);
    c.stopRequestedAt = new Date().toISOString();
    c.status = "stopped";
    c.messages = closeDanglingToolCalls(c.messages);
    await saveConversation(env.PMIA_KV, writer, c);
    await writer.flush();
    return json({ conversation: c });
  }

  // ── Continuar automaticamente uma tarefa multi-etapas sem estourar o tempo do servidor.
  if (body.action === "continue") {
    if (!body.conversationId) return json({ error: "Informe 'conversationId'." }, 400);
    const c = await loadConversation(env.PMIA_KV, writer, body.conversationId);
    if (!c) return json({ error: "Conversa não encontrada" }, 404);
    if (c.status !== "running") return json({ conversation: c });

    if (!execucoesAtivas.has(c.id) && needsNextAgentStep(c)) {
      const tarefa = runAgent(env, writer, c, url.origin);
      if (context.waitUntil) {
        context.waitUntil(tarefa);
        await Promise.race([tarefa, new Promise((resolve) => setTimeout(resolve, INLINE_WAIT_MS))]);
      } else {
        await tarefa;
      }
    }
    return json({ conversation: c });
  }

  const texto = (body.message || "").trim();
  if (!texto) return json({ error: "Informe 'message'." }, 400);

  const targets = await resolveAgentTargets(env, body.aiProvider);
  if (targets.length === 0 && !env.AI) {
    return json(
      {
        error:
          "Nenhuma chave de IA (ChatGPT/OpenAI, Google Gemini ou OpenRouter) configurada. Clique em 'Plano Plus / Sem Créditos' no topo para ativar sua chave gratuita do Google Gemini em 10 segundos.",
      },
      400,
    );
  }

  const conversation =
    (body.conversationId ? await loadConversation(env.PMIA_KV, writer, body.conversationId) : null) ??
    newConversation(body.conversationId || crypto.randomUUID());

  // Se a conversa estava "running" e o usuário enviou uma nova mensagem, interrompe
  // automaticamente o laço anterior e já processa a nova instrução sem travar em 409!
  if (conversation.status === "running") {
    paradasPedidas.add(conversation.id);
    conversation.stopRequestedAt = new Date().toISOString();
    await saveConversation(env.PMIA_KV, writer, conversation);
    await writer.flush();
  }

  if (body.gemId) conversation.gemId = body.gemId;
  if (body.cognitiveMode) conversation.cognitiveMode = body.cognitiveMode;
  if (body.aiProvider) conversation.aiProvider = body.aiProvider;
  if (body.language) conversation.language = body.language;
  if (typeof body.autoApprove === "boolean") conversation.autoApprove = body.autoApprove;
  if (conversation.messages.length === 0) conversation.title = titleFrom(texto);

  conversation.messages = closeDanglingToolCalls(conversation.messages);
  conversation.messages.push({ role: "user", content: texto, at: new Date().toISOString() });
  conversation.status = "running";
  conversation.error = undefined;
  conversation.stopRequestedAt = undefined;
  paradasPedidas.delete(conversation.id);
  await saveConversation(env.PMIA_KV, writer, conversation);
  await writer.flush();

  const tarefa = runAgent(env, writer, conversation, url.origin);
  if (context.waitUntil) {
    context.waitUntil(tarefa);
    // Aguarda até INLINE_WAIT_MS (21s) com a requisição HTTP aberta para que as
    // tarefas já avancem ou terminem na hora sem sofrer corte de 30s do waitUntil.
    await Promise.race([tarefa, new Promise((resolve) => setTimeout(resolve, INLINE_WAIT_MS))]);
  } else {
    await tarefa;
  }

  return json({ conversation });
};
