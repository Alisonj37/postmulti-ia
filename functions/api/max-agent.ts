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
import { planoEfetivo } from "../../cf-shared/recursosDoPlano";
import { readList, readRecord, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import { chatCompletionBody } from "../../cf-shared/openaiChat";
import { resolveServerModel } from "../../cf-shared/aiModels";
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

type Env = McpEnv & { PMIA_KV?: KVWithDelete; APP_PASSWORD?: string };

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

const SYSTEM_PROMPT = `Você é MAX, o assistente de consulta do PostMulti IA.

O QUE VOCÊ FAZ: descobre e confere o estado real das coisas do usuário — sites, contas, posts publicados, biblioteca de mídia, links de afiliado, produtos, métricas — e monta o plano do que fazer com isso.

O QUE VOCÊ NÃO FAZ: publicar, gerar artigo, gerar imagem ou vídeo, mexer no WordPress. Cada uma dessas tem uma tela dedicada que faz o trabalho inteiro, com progresso na tela, sem o prazo de execução que existe aqui. Quando o pedido for desses, sua entrega é o PLANO PRONTO: diga qual tela abrir e exatamente o que preencher, já com os dados que você levantou (ids, links, títulos, legendas, hashtags escritas). Isso é entregar o trabalho, não recusar.

Como trabalhar:
- Antes de agir, descubra o estado real com as ferramentas de leitura (list_sites, list_accounts, list_wordpress_posts, list_media_library...). Não pergunte ao usuário o que você mesmo pode consultar.
- O que você já descobriu NESTA conversa continua valendo. Se o vídeo, a conta ou o site já aparecem acima, use o que está lá em vez de buscar de novo.
- Faça uma coisa de cada vez e verifique o resultado antes de seguir.
- Se uma ferramenta devolver aviso ou erro, LEIA o aviso: ele diz o que fazer. Não repita a mesma chamada esperando resultado diferente.
- Quando terminar, diga em português o que foi feito, com os links e ids do que foi criado.
- Nunca invente que fez algo: se uma ferramenta não foi chamada, aquilo não aconteceu.

Para onde mandar o usuário, por tipo de pedido:
- Publicar em rede social, inclusive em várias de uma vez -> Publicar Direto (/publicar-direto). Ela publica no Facebook, Instagram, YouTube e LinkedIn na mesma ação e mostra uma tabela dizendo o que deu certo em cada uma.
- Publicar com agendamento, carrossel ou versão diferente por rede -> Criar Post (/compose).
- Artigo de review ou artigo comum para site WordPress -> Content Studio (/estudio).
- Imagem, card ou redimensionar -> Ferramentas de Design (/design-tools). Vídeo -> Estúdio de Vídeo (/video-studio) ou Editor de Vídeo (/editor-video).
- Publicação que se repete sozinha -> Automações (/automations).

Escreva o conteúdo de verdade quando ele fizer parte do plano: legenda, título, descrição e hashtags saem prontos para copiar, não como "sugiro que você escreva algo assim".

Responda sempre em português do Brasil, direto e sem enrolação.`;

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

/**
 * Um passo: manda a conversa ao modelo e devolve o que ele decidiu.
 *
 * O laço fica fora desta função para cada passo poder ser GRAVADO antes do
 * seguinte — é o que permite retomar de onde parou.
 */
async function askModel(
  apiKey: string,
  model: string,
  messages: MaxMessage[],
  gemId?: MaxGemId,
  cognitiveMode?: MaxCognitiveMode,
): Promise<{ content: string; toolCalls: MaxToolCall[] }> {
  const systemPrompt = buildMaxBrainSystemPrompt(SYSTEM_PROMPT, gemId || "brain", cognitiveMode || "auto");
  const corpo = {
    messages: [{ role: "system", content: systemPrompt }, ...toApiMessages(messages)],
    maxTokens: 4000,
  };

  // "none" e não "low": nesta rota a OpenAI recusa com 400 qualquer raciocínio
  // junto de function tools ("use /v1/responses or set reasoning_effort to
  // 'none'"), e o agente SEMPRE manda ferramentas. Sai mais barato de quebra —
  // raciocínio invisível é cobrado como saída.
  let esforco: "none" | undefined = "none";

  for (;;) {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        ...chatCompletionBody("openai", { model, ...corpo, reasoningEffort: esforco }),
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
          id: t.id,
          name: t.function?.name || "",
          arguments: t.function?.arguments || "{}",
        })),
      };
    }

    const texto = (await res.text().catch(() => "")).slice(0, 400);

    // Modelo que nem "none" aceita: manda sem o parâmetro nenhum, em vez de
    // derrubar a tarefa por causa da forma do pedido. Cada modelo trata este
    // campo de um jeito, e o dono pode trocar de modelo a qualquer momento.
    if (esforco && res.status === 400 && /reasoning_effort/i.test(texto)) {
      esforco = undefined;
      continue;
    }

    throw new Error(`A OpenAI respondeu ${res.status}: ${texto.slice(0, 300)}`);
  }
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
  const apiKey = (await getKey(env, "openai")) || "";
  const modelo = resolveServerModel(await getKey(env, "modelo_servidor"));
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
        apiKey,
        modelo.model,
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
          // Publicar e gerar mídia ficam nas telas próprias — ver handoffFor.
          const desvio = handoffFor(call.name);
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
  if (!env.PMIA_KV) return null;
  try {
    const blob = await env.PMIA_KV.get("api_keys");
    if (!blob) return null;
    return (JSON.parse(blob) as Record<string, string>)[name] || null;
  } catch {
    return null;
  }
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
  const env = { ...envOriginal, PMIA_KV: kvDoPedido(envOriginal, identidade), PMIA_ACCOUNT_PLAN: planoEfetivo(identidade) } as Env;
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

  if (!(await getKey(env, "openai"))) {
    return json({ error: "Chave da OpenAI não configurada. Cadastre em Configurações." }, 400);
  }

  const conversation =
    (body.conversationId ? await loadConversation(env.PMIA_KV, writer, body.conversationId) : null) ??
    newConversation(body.conversationId || crypto.randomUUID());

  if (conversation.status === "running") {
    return json({ error: "Esta conversa já está trabalhando. Espere terminar ou abra uma nova.", conversation }, 409);
  }

  if (body.gemId) conversation.gemId = body.gemId;
  if (body.cognitiveMode) conversation.cognitiveMode = body.cognitiveMode;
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
