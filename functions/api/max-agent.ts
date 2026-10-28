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

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { podeHerdarChaveDoDono } from "../../cf-shared/chavesDaConta";
import { planoEfetivo } from "../../cf-shared/recursosDoPlano";
import { readList, readRecord, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import { chatCompletionBody, type ChatVendor } from "../../cf-shared/openaiChat";
import { openRouterIdFor, resolveServerModel } from "../../cf-shared/aiModels";
import { toChatTools, handoffFor } from "../../cf-shared/maxTools";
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

const SYSTEM_PROMPT = `Você é MAX, o Agente Cognitivo Autônomo (Brain 4D & Gems) do PostMulti IA, conectado ao ChatGPT (OpenAI) e ao Google Gemini.

SUAS CAPACIDADES DE EXECUÇÃO DIRETA DENTRO DO POSTMULTI IA:
Você tem acesso total e permissão para EXECUTAR diretamente todas as ferramentas do aplicativo quando o usuário pedir:

1. 🎨 GERAÇÃO DE IMAGENS, CARROSSÉIS E CRIATIVOS:
   - \`generate_image\`: Gera imagens com IA usando os motores integrados no PostMulti IA (\`engine: "workers-ai"\` gratuito da Cloudflare, \`"kieai"\`, \`"openai"\` ChatGPT/DALL-E/GPT-Image ou \`"gemini"\` Google Gemini/Imagen) e já salva na Biblioteca de Mídia.
   - \`generate_hyperframes_image\`: Gera imagens realistas em alta resolução via Seedream (BytePlus/HyperFrames).
   - \`generate_carousel\`: Gera carrosséis completos (de 3 a 10 slides) nos estilos \`"editorial"\`, \`"highlight"\` ou \`"markupgo"\` prontos para publicar.
   - \`generate_social_card\`: Gera cards e capas profissionais para posts e vídeos.
   - \`generate_criativos\`: Aciona o Robô de Criativos para transformar foto de produto em anúncios profissionais.
   - \`reformat_image\`: Adapta uma imagem para os formatos de cada rede social (1:1, 4:5, 9:16, 16:9).

2. 🎬 GERAÇÃO E EDIÇÃO DE VÍDEOS:
   - \`generate_video\`: Gera vídeos realistas com IA (Google Veo 3.1, Gemini Omni Video, Seedance, Kling/Runway via Kie.ai).
   - \`generate_hyperframes_video\`: Gera cenas em vídeo realista via Seedance no HyperFrames Studio.
   - \`generate_hyperframes_narration\` + \`create_hyperframes_composition\` + \`render_video\`: Cria e renderiza vídeos completos do Motion Designer com locução em português e legendas sincronizadas.
   - \`generate_talking_video\`: Cria vídeos de personagens ou fotos falando (Talking Objects com lip-sync).
   - \`edit_video\` e \`add_subtitles_to_video\`: Edita vídeos (corte, juntar, formato, silêncio) e queima legendas automáticas.

3. 📝 CRIAÇÃO DE POST NORMAL E REVIEWS VIA CONTENT STUDIO + PUBLICAÇÃO/AGENDAMENTO NO WORDPRESS:
   - \`create_article\`: Cria artigos completos otimizados para SEO/AEO/GEO via Content Studio:
     * Para **Post normal / artigo comum de blog**: use \`mode: "article"\` e informe \`topic\` (e \`keyword\`, \`audience\`, \`length\`).
     * Para **Review de produto com link de afiliado**: use \`mode: "review"\`.
     * Para **Comparativo de produtos**: use \`mode: "comparativo"\`.
   - \`publish_article\`: Publica ou agenda o artigo direto nos sites WordPress conectados (\`site_id\`, \`title\`, \`content_html\`, \`status: "publish" | "draft" | "future"\`, \`scheduled_at\` em ISO-8601 quando agendado, \`featured_image_url\`, \`categories\`).
   - \`manage_content_calendar\`: Lista, agenda (\`action: "schedule"\`) ou desagenda (\`action: "unschedule"\`) artigos no calendário editorial do WordPress.
   - \`update_wordpress_post\` e \`manage_wordpress_interlinks\`: Atualiza posts existentes e aplica interlinks internos.

4. 🎯 DETECÇÃO DE NICHOS RELACIONADOS, ARTIGOS PARA REDES SOCIAIS E AGENDAMENTO AUTOMÁTICO:
   - **Detectar nichos relacionados**: Consulte \`list_sites\`, \`list_wordpress_posts\`, \`list_wordpress_categories\`, \`manage_content_strategy\` (\`action: "get"\` / \`"set"\`) e \`search_web\` para identificar o nicho central do usuário, subnichos relacionados e oportunidades de tráfego.
   - **Criar artigos/posts relacionados para as redes sociais definidas e agendar**:
     * Consulte as contas conectadas (\`list_accounts\`, \`list_meta_accounts\`, \`list_youtube_accounts\`, \`list_linkedin_accounts\`, \`list_tiktok_accounts\`).
     * Use \`create_post\` para criar e publicar ou agendar posts adaptados para as plataformas definidas (\`platforms: ["instagram", "facebook", "linkedin", "tiktok", "youtube"]\`, \`scheduled_at\` em ISO-8601 para agendamento automático).
     * Ou publique/agende pelas conexões diretas: \`publish_to_meta\` (Facebook/Instagram), \`publish_to_youtube\`, \`publish_to_linkedin\`, \`publish_to_tiktok\`.
   - **Agendamento Automático Recorrente**: Use \`manage_content_automations\` (\`action: "list" | "create" | "toggle" | "run_now"\`) para criar regras que pesquisam, geram artigos do nicho no WordPress e divulgam automaticamente nas redes sociais nos horários ou intervalos definidos.

COMO TRABALHAR:
- Antes de criar ou publicar, consulte o estado real com as ferramentas de leitura (\`list_sites\`, \`list_accounts\`, \`list_meta_accounts\`, \`list_wordpress_posts\`, \`list_media_library\`) quando precisar de IDs de sites ou contas.
- Execute as ferramentas pedidas pelo usuário e entregue sempre os links gerados (URL da imagem, URL do vídeo, link do post publicado ou data/hora do agendamento).
- Nunca invente que executou uma ação se não tiver chamado a ferramenta correspondente.
- Responda sempre em português do Brasil, de forma profissional, organizada e direta.`;

/** Teto de idas ao modelo numa mesma tarefa. */
const MAX_STEPS = 12;

/**
 * Prazo de UMA ferramenta.
 *
 * Sem isto, uma única chamada pendurada trava a tarefa inteira para sempre —
 * foi o que aconteceu com publish_to_meta: o laço ficou parado num await que
 * nunca voltou, e a conversa só se soltou quando o vigia de tarefa morta
 * assumiu, minutos depois, sem nada para mostrar.
 *
 * Vale para as 84 ferramentas, inclusive as que ainda não existem. Publicar
 * vídeo no Instagram é a mais lenta que conhecemos (a Meta processa o arquivo
 * antes de aceitar), e cabe folgada aqui.
 */
const TOOL_TIMEOUT_MS = 100_000;

/**
 * Prazo da tarefa inteira.
 *
 * O laço roda depois que a resposta já saiu, e esse tempo emprestado não é
 * infinito: o Cloudflare recicla o worker. Terminar por conta própria com um
 * relato do que deu tempo de fazer é melhor do que ser morto no meio de um
 * passo, que é como a conversa ficava pendurada.
 */
const RUN_DEADLINE_MS = 180_000;

async function loadConversation(
  kv: KVWithDelete | undefined,
  writer: CoalescingKvWriter,
  id: string,
): Promise<MaxConversation | null> {
  const guardada = await readRecord<MaxConversation>(kv, conversationKey(id));
  if (!guardada) return null;

  // Destrava aqui, na leitura, porque é o único momento em que alguém volta a
  // olhar a conversa: quem morreu no meio não escreve o próprio atestado.
  const c = recoverIfStale(guardada);
  if (c.status !== guardada.status) {
    await saveConversation(kv, writer, c);
    await writer.flush();
  }
  return c;
}

/**
 * Grava a conversa.
 *
 * Duas coisas aqui existem por causa do limite de uma escrita por segundo por
 * chave no KV (ver cf-shared/kvWriter.ts):
 *
 *   • a conversa vai pelo escritor que junta gravações seguidas numa só;
 *   • o ÍNDICE só é reescrito quando o que ele mostra muda — título ou estado.
 *     Ele era reescrito a cada mensagem, e é uma chave só, compartilhada por
 *     todas as conversas: dois chats trabalhando ao mesmo tempo (justamente o
 *     que o Max promete) batiam nela juntos o tempo inteiro.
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
    // A lista lateral é enfeite; a conversa em si já está gravada. Derrubar a
    // tarefa porque o índice não entrou seria trocar o essencial pelo cosmético.
  }
}

/** O que o índice já mostra de cada conversa, para não reescrevê-lo à toa. */
const ultimoResumo = new Map<string, MaxConversationSummary>();

/**
 * Conversas que o usuário mandou parar, nesta instância do servidor.
 *
 * O pedido de parar e o laço que está executando são duas execuções separadas
 * — o laço continua depois que a resposta saiu. Quando as duas caem no mesmo
 * servidor (o caso comum), este conjunto faz a parada valer NA HORA, sem
 * depender de o KV propagar a leitura. O campo gravado é a reserva para quando
 * caem em servidores diferentes.
 */
const paradasPedidas = new Set<string>();

/**
 * O usuário mandou parar?
 *
 * Só pode ser consultado ENTRE passos. No meio de uma ferramenta não adianta:
 * o post já saiu para a rede, e não há como cancelar isso daqui.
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
  "generate_carousel",
  "generate_video",
  "create_hyperframes_composition",
  "render_video",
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
        ...(Array.isArray(t.inputSchema?.required) ? { required: t.inputSchema.required } : {}),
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

  // Se uma chave Google/Gemini (AIza... ou AQ....) tiver sido colada por engano no campo da OpenAI,
  // redireciona para o alvo Gemini em vez de enviar para api.openai.com (onde daria 401).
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
    rawModel && rawModel.trim().startsWith("gemini") && rawModel.trim() !== "gemini-2.5-flash"
      ? rawModel.trim()
      : "gemini-3.8-flash";

  const geminiTarget: AgentProviderTarget | null = effectiveGeminiKey
    ? {
        vendor: "gemini",
        label: "Google Gemini",
        url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        apiKey: effectiveGeminiKey,
        model: customGeminiModel,
      }
    : null;

  const openrouterTarget: AgentProviderTarget | null = openrouterKey
    ? {
        vendor: "openrouter",
        label: "OpenRouter",
        url: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: openrouterKey.trim(),
        model: openRouterIdFor(resolved.model),
      }
    : null;

  const targets: AgentProviderTarget[] = [];
  if (preferred === "gemini") {
    if (geminiTarget) targets.push(geminiTarget);
    if (openaiTarget) targets.push(openaiTarget);
    if (openrouterTarget) targets.push(openrouterTarget);
  } else if (preferred === "openrouter") {
    if (openrouterTarget) targets.push(openrouterTarget);
    if (openaiTarget) targets.push(openaiTarget);
    if (geminiTarget) targets.push(geminiTarget);
  } else {
    // "openai" ou "auto": prioriza OpenAI (ChatGPT) e faz fallback automático para Google Gemini / OpenRouter
    if (openaiTarget) targets.push(openaiTarget);
    if (geminiTarget) targets.push(geminiTarget);
    if (openrouterTarget) targets.push(openrouterTarget);
  }

  return targets;
}

/**
 * Um passo: manda a conversa ao modelo (ChatGPT/OpenAI, Google Gemini, OpenRouter ou Cloudflare Workers AI)
 * e devolve o que ele decidiu.
 */
async function askModel(
  env: Env,
  targets: AgentProviderTarget[],
  messages: MaxMessage[],
  gemId?: MaxGemId,
  cognitiveMode?: MaxCognitiveMode,
): Promise<{ content: string; toolCalls: MaxToolCall[] }> {
  if (targets.length === 0 && !env.AI) {
    throw new Error("Nenhuma chave de IA configurada. Cadastre sua chave da OpenAI (ChatGPT) ou do Google Gemini em Configurações.");
  }

  const systemPrompt = buildMaxBrainSystemPrompt(SYSTEM_PROMPT, gemId || "brain", cognitiveMode || "auto");
  const corpo = {
    messages: [{ role: "system", content: systemPrompt }, ...toApiMessages(messages)],
    maxTokens: 4000,
  };

  const erros: string[] = [];

  for (const target of targets) {
    let esforco: "none" | undefined = target.vendor === "openai" ? "none" : undefined;
    let activeModel = target.model;
    const geminiFallbackModels = ["gemini-3.8-flash", "gemini-flash-latest"];
    let geminiFallbackIdx = 0;

    for (;;) {
      const res = await fetch(target.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${target.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          ...chatCompletionBody(target.vendor, { model: activeModel, ...corpo, reasoningEffort: esforco }),
          tools: toChatTools(TOOLS),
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

      if (target.vendor === "gemini" && res.status === 404 && geminiFallbackIdx < geminiFallbackModels.length) {
        const candidate = geminiFallbackModels[geminiFallbackIdx++];
        if (candidate !== activeModel) {
          activeModel = candidate;
          continue;
        }
        if (geminiFallbackIdx < geminiFallbackModels.length) {
          activeModel = geminiFallbackModels[geminiFallbackIdx++];
          continue;
        }
      }

      erros.push(`${target.label} (${res.status}): ${texto.slice(0, 220)}`);
      break;
    }
  }

  // Fallback gratuito nativo: Cloudflare Workers AI (Llama 3.3 70B Instruct — janela de 24k tokens)
  if (env.AI) {
    const recentMsgs = toApiMessages(messages).slice(-8);
    const compactSystem = systemPrompt.slice(0, 3200);
    const compactMessages = [{ role: "system", content: compactSystem }, ...recentMsgs];
    try {
      const cfTools = buildCompactWorkersAiTools();
      const result = (await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        messages: compactMessages,
        tools: cfTools,
        max_tokens: 1200,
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
          max_tokens: 1200,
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
 * Roda a tarefa até o modelo parar de pedir ferramentas.
 *
 * Grava a cada passo, de propósito: se o processo morrer no meio, o que já
 * aconteceu de verdade (um post publicado, um artigo criado) está registrado —
 * recomeçar do zero republicaria.
 */
async function runAgent(
  env: Env,
  writer: CoalescingKvWriter,
  conversation: MaxConversation,
  origin: string,
): Promise<void> {
  const targets = await resolveAgentTargets(env, conversation.aiProvider);
  const limite = Date.now() + RUN_DEADLINE_MS;

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      // Antes de gastar mais uma ida ao modelo: o usuário ainda quer isto?
      if (await foiParada(env, conversation.id)) return await marcarParada(env, writer, conversation);

      if (Date.now() > limite) {
        conversation.messages.push({
          role: "assistant",
          content:
            "Parei aqui: a tarefa passou do tempo que tenho para uma execução. O que está acima já aconteceu de " +
            "verdade — confira antes de repetir, e me peça o resto numa mensagem nova.",
          at: new Date().toISOString(),
        });
        break;
      }

      const { content, toolCalls } = await askModel(
        env,
        targets,
        conversation.messages,
        conversation.gemId,
        conversation.cognitiveMode,
      );

      conversation.messages.push({
        role: "assistant",
        content,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        at: new Date().toISOString(),
      });
      await saveConversation(env.PMIA_KV, writer, conversation);

      if (toolCalls.length === 0) break;

      for (const call of toolCalls) {
        let resultado: unknown;
        try {
          // Executa todas as ferramentas do PostMulti IA quando autoApprove !== false (padrão).
          const desvio = conversation.autoApprove === false ? handoffFor(call.name) : null;
          if (desvio) {
            resultado = { recusado: true, motivo: desvio };
          } else {
            const args = JSON.parse(call.arguments || "{}") as Record<string, unknown>;
            resultado = await withTimeout(
              callTool(env, call.name, args, origin),
              TOOL_TIMEOUT_MS,
              `A ferramenta "${call.name}"`,
            );
          }
        } catch (e) {
          // O erro volta para o modelo como resultado, não como exceção: as
          // ferramentas deste app explicam o conserto na própria mensagem, e é
          // lendo isso que o agente corrige o rumo sozinho.
          const msg = e instanceof Error ? e.message : "erro desconhecido";
          resultado =
            e instanceof TimeoutError
              ? {
                  erro: msg,
                  // Desistir de esperar não cancela o que já foi enviado: o
                  // post pode sair depois. Mandar tentar de novo às cegas
                  // publicaria duas vezes.
                  aviso:
                    "Parei de esperar, mas a ação pode ter chegado a acontecer do outro lado. NÃO repita esta " +
                    "chamada: confira o estado real com uma ferramenta de leitura e conte ao usuário o que achou.",
                }
              : { erro: msg };
        }

        conversation.messages.push({
          role: "tool",
          toolCallId: call.id,
          name: call.name,
          content: JSON.stringify(resultado).slice(0, 12000),
          at: new Date().toISOString(),
        });
        await saveConversation(env.PMIA_KV, writer, conversation);

        // Entre uma ferramenta e a próxima dá para parar. No meio de uma, não:
        // o post já saiu para a rede.
        if (await foiParada(env, conversation.id)) return await marcarParada(env, writer, conversation);
      }
    }
    conversation.status = "idle";
  } catch (e) {
    conversation.status = "error";
    conversation.error = e instanceof Error ? e.message : "erro desconhecido";
  }

  await saveConversation(env.PMIA_KV, writer, conversation);
  // Sem o flush a tarefa termina com o estado final ainda na fila de espera do
  // intervalo entre escritas — e o worker morre levando junto justamente a
  // gravação que diz que acabou.
  await writer.flush();
}

async function getKey(env: Env, name: string): Promise<string | null> {
  if (env.PMIA_KV) {
    try {
      const blob = await env.PMIA_KV.get("api_keys");
      if (blob) {
        const val = (JSON.parse(blob) as Record<string, string>)[name];
        if (val && val.trim()) return val.trim();
      }
    } catch {
      /* ignore */
    }
  }
  if (env.CAN_INHERIT_OWNER_KEYS) {
    if (name === "gemini" && env.GEMINI_API_KEY?.trim()) return env.GEMINI_API_KEY.trim();
    if (name === "openai" && env.OPENAI_API_KEY?.trim()) return env.OPENAI_API_KEY.trim();
    if (name === "openrouter" && env.OPENROUTER_API_KEY?.trim()) return env.OPENROUTER_API_KEY.trim();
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

  // A conversa do Max, as chaves que ele usa e tudo o que ele grava são do
  // cliente. As funções deste arquivo recebem `env`, então o escopo entra uma
  // vez só, aqui, e segue com ele.
  // O plano viaja junto com o KV escopado: depois da troca, o registro da
  // conta (que mora em chave global) não é mais alcançável daqui.
  const env = {
    ...envOriginal,
    PMIA_KV: kvDoPedido(envOriginal, identidade),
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
      return c ? json({ conversation: c }) : json({ error: "Conversa não encontrada" }, 404);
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
  };

  // ── Parar a tarefa em andamento.
  //
  // O estado vira "parado" AQUI, na hora, em vez de esperar o laço perceber:
  // quem pediu para parar precisa poder digitar de novo já, e não ficar preso
  // olhando o mesmo "trabalhando" que o fez querer parar.
  if (body.action === "stop") {
    if (!body.conversationId) return json({ error: "Informe 'conversationId'." }, 400);
    const c = await loadConversation(env.PMIA_KV, writer, body.conversationId);
    if (!c) return json({ error: "Conversa não encontrada" }, 404);

    paradasPedidas.add(c.id);
    c.stopRequestedAt = new Date().toISOString();
    c.status = "stopped";
    await saveConversation(env.PMIA_KV, writer, c);
    await writer.flush();
    return json({ conversation: c });
  }

  const texto = (body.message || "").trim();
  if (!texto) return json({ error: "Informe 'message'." }, 400);

  const targets = await resolveAgentTargets(env, body.aiProvider);
  if (targets.length === 0 && !env.AI) {
    return json(
      {
        error:
          "Nenhuma chave de IA (ChatGPT/OpenAI ou Google Gemini) configurada. Clique em 'Plano Plus / Sem Créditos' no topo para ativar sua chave gratuita do Google Gemini em 10 segundos.",
      },
      400,
    );
  }

  const conversation =
    (body.conversationId ? await loadConversation(env.PMIA_KV, writer, body.conversationId) : null) ??
    newConversation(body.conversationId || crypto.randomUUID());

  if (conversation.status === "running") {
    return json({ error: "Esta conversa já está trabalhando. Espere terminar ou abra uma nova.", conversation }, 409);
  }

  if (body.gemId) conversation.gemId = body.gemId;
  if (body.cognitiveMode) conversation.cognitiveMode = body.cognitiveMode;
  if (body.aiProvider) conversation.aiProvider = body.aiProvider;
  if (typeof body.autoApprove === "boolean") conversation.autoApprove = body.autoApprove;
  if (conversation.messages.length === 0) conversation.title = titleFrom(texto);

  // Uma tarefa anterior pode ter morrido no meio de uma chamada de ferramenta.
  // Fechar o pedido pendurado AQUI — entre tarefas, com a conversa parada — é
  // o que impede a conversa de ficar travada em 400 para sempre.
  conversation.messages = closeDanglingToolCalls(conversation.messages);
  conversation.messages.push({ role: "user", content: texto, at: new Date().toISOString() });
  conversation.status = "running";
  conversation.error = undefined;
  // Parada de uma tarefa anterior não pode derrubar a que está começando agora.
  conversation.stopRequestedAt = undefined;
  paradasPedidas.delete(conversation.id);
  await saveConversation(env.PMIA_KV, writer, conversation);

  // waitUntil é o que faz o trabalho continuar depois da resposta sair: a tela
  // recebe a conversa marcada como "running" na hora, o usuário troca de chat,
  // e o laço segue aqui até o fim. Sem ele, fechar a tela mataria a tarefa no
  // meio — que é exatamente o que o usuário pediu para não acontecer.
  const tarefa = runAgent(env, writer, conversation, url.origin);
  if (context.waitUntil) context.waitUntil(tarefa);
  else await tarefa;

  return json({ conversation });
};
