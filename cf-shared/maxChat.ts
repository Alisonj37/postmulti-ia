// Conversas do agente Max: memória, várias ao mesmo tempo, e o estado de
// quem está trabalhando.
//
// POR QUE UMA CHAVE POR CONVERSA, E NÃO UMA LISTA ÚNICA:
//
// O resto do aplicativo guarda cada acervo como um array só no KV (contas,
// links, mídia) porque nada ali é escrito ao mesmo tempo por dois lugares
// diferentes. Conversa é o oposto: o pedido é justamente poder deixar um chat
// trabalhando e abrir outro. Com uma lista única, o chat B leria a lista,
// gravaria de volta, e apagaria o que o chat A escreveu enquanto isso — a
// perda seria silenciosa e só apareceria como "o Max esqueceu o que estava
// fazendo".
//
// Uma chave por conversa elimina a disputa: dois chats nunca escrevem no mesmo
// lugar. O índice existe só para a lista da barra lateral, e é o único ponto
// que ainda pode competir — por isso ele guarda o MÍNIMO (id, título, data,
// estado), e é reconstruível a partir das conversas.

export type MaxRole = "system" | "user" | "assistant" | "tool";

/** Uma chamada de ferramenta pedida pelo modelo. */
export interface MaxToolCall {
  id: string;
  name: string;
  /** Argumentos como JSON — guardados como texto porque é assim que a API devolve. */
  arguments: string;
}

export interface MaxMessage {
  role: MaxRole;
  content: string;
  /** Presente quando o assistente pediu ferramentas nesta mensagem. */
  toolCalls?: MaxToolCall[];
  /** Presente numa mensagem de resultado: a qual chamada ela responde. */
  toolCallId?: string;
  /** Nome da ferramenta, nas mensagens de resultado. */
  name?: string;
  at?: string;
}

/**
 * "running" é o que permite sair do chat sem parar o trabalho: a tarefa segue
 * no servidor e a tela sabe que precisa voltar para buscar o resultado.
 */
export type MaxStatus = "idle" | "running" | "error" | "stopped";

export interface MaxConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  status: MaxStatus;
  /** Motivo, quando status = "error". */
  error?: string;
  /**
   * Quando o usuário mandou parar.
   *
   * Fica gravado, e não só na memória do servidor, porque quem manda parar e
   * quem está executando podem ser processos diferentes — o laço roda em
   * segundo plano depois que a resposta já saiu.
   */
  stopRequestedAt?: string;
  messages: MaxMessage[];
}

/** Resumo para a lista lateral — sem as mensagens, que são o volume. */
export interface MaxConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  status: MaxStatus;
}

export const MAX_INDEX_KEY = "max_conversations";
export const conversationKey = (id: string) => `max_conv:${id}`;

/**
 * Teto de mensagens guardadas por conversa.
 *
 * A conversa inteira é um valor só no KV e vai inteira para o modelo; sem teto
 * ela cresce até estourar o limite de contexto e o custo por turno sobe sem
 * parar. As mais antigas saem primeiro.
 */
export const MAX_MESSAGES = 120;

/** Conversas na lista. Acima disso, as mais antigas somem do índice. */
export const MAX_CONVERSATIONS = 50;

export function newConversation(id: string, now = new Date()): MaxConversation {
  const iso = now.toISOString();
  return { id, title: "Nova conversa", createdAt: iso, updatedAt: iso, status: "idle", messages: [] };
}

/**
 * Título a partir da primeira coisa que o usuário pediu.
 *
 * É o que faz a lista lateral ser navegável: dez conversas chamadas "Nova
 * conversa" não ajudam ninguém a achar aquela que está publicando no
 * Instagram.
 */
export function titleFrom(text: string, max = 48): string {
  const limpo = text.replace(/\s+/g, " ").trim();
  if (!limpo) return "Nova conversa";
  return limpo.length <= max ? limpo : `${limpo.slice(0, max - 1).trimEnd()}…`;
}

/** Mantém a conversa dentro do teto, preservando as mensagens mais recentes. */
export function trimMessages(messages: MaxMessage[], limit = MAX_MESSAGES): MaxMessage[] {
  if (messages.length <= limit) return messages;
  const cortado = messages.slice(messages.length - limit);

  // Uma mensagem de resultado sem a chamada que a originou faz a API recusar o
  // pedido inteiro ("tool message without preceding tool_calls"). Se o corte
  // caiu no meio de um par, descarta os resultados órfãos do começo.
  let inicio = 0;
  while (inicio < cortado.length && cortado[inicio].role === "tool") inicio++;
  return cortado.slice(inicio);
}

/**
 * O que fica no lugar de um resultado que a tarefa não chegou a registrar.
 *
 * Diz "não sei" de propósito. A chamada pode ter chegado a acontecer — um post
 * publicado, um arquivo gravado — e escrever "falhou" faria o agente refazer e
 * publicar duas vezes; escrever "deu certo" faria ele seguir em cima de algo
 * que talvez não exista.
 */
export const INTERRUPTED_RESULT = JSON.stringify({
  interrompido: true,
  aviso:
    "A tarefa parou antes de registrar o resultado desta chamada. NÃO presuma que deu certo nem que falhou: " +
    "confira o estado real com uma ferramenta de leitura antes de tentar de novo.",
});

/**
 * Fecha pedidos de ferramenta que ficaram sem resposta.
 *
 * A API exige que toda mensagem com tool_calls venha seguida do resultado de
 * CADA chamada. Se a tarefa morreu no meio — erro da OpenAI, worker reciclado,
 * gravação que não completou —, sobra um pedido pendurado e a conversa fica
 * INUTILIZÁVEL: toda mensagem nova depois disso volta 400, e para o usuário
 * parece que aquele chat quebrou de vez.
 *
 * Só pode rodar entre tarefas, nunca durante: no meio do laço um pedido sem
 * resposta é o estado NORMAL de uma ferramenta que ainda está executando.
 */
export function closeDanglingToolCalls(messages: MaxMessage[]): MaxMessage[] {
  const saida: MaxMessage[] = [];

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    saida.push(m);
    if (!m.toolCalls?.length) continue;

    // Os resultados vêm logo depois da chamada, sempre — é assim que o laço
    // grava.
    const respondidas = new Set<string>();
    let j = i + 1;
    for (; j < messages.length && messages[j].role === "tool"; j++) {
      respondidas.add(messages[j].toolCallId || "");
      saida.push(messages[j]);
    }

    for (const t of m.toolCalls) {
      if (!respondidas.has(t.id)) {
        saida.push({ role: "tool", toolCallId: t.id, name: t.name, content: INTERRUPTED_RESULT });
      }
    }
    i = j - 1;
  }

  return saida;
}

/**
 * Quanto tempo sem sinal de vida até dar a tarefa por morta.
 *
 * O laço grava a cada passo, então updatedAt é o batimento. O prazo é longo
 * porque UMA chamada pode demorar de verdade — escrever um artigo é uma
 * sequência de idas ao modelo — e matar uma tarefa viva é pior do que esperar.
 */
export const STALE_MS = 5 * 60 * 1000;

/**
 * Destrava a conversa que ficou marcada como "trabalhando" sem estar.
 *
 * O worker do Cloudflare tem prazo para terminar. Quando ele morre no meio,
 * ninguém volta para escrever o estado final — e "running" é gravado, não
 * calculado. Resultado: a conversa fica trabalhando para sempre, a tela bloqueia
 * a digitação, e aquele chat morre sem nada indicando o motivo.
 *
 * Como o estado real não dá para saber daqui, o aviso diz o que checar em vez
 * de afirmar que nada aconteceu: a tarefa pode ter publicado antes de morrer.
 */
export function recoverIfStale(c: MaxConversation, now = Date.now()): MaxConversation {
  if (c.status !== "running") return c;
  if (now - new Date(c.updatedAt).getTime() < STALE_MS) return c;

  return {
    ...c,
    status: "error",
    error:
      "A tarefa parou sem terminar — o servidor tem prazo para concluir cada execução e este foi excedido. " +
      "Parte do trabalho pode ter sido feita: confira no site antes de repetir, para não duplicar. " +
      "Pode mandar outra mensagem nesta conversa normalmente.",
  };
}

export function summarize(c: MaxConversation): MaxConversationSummary {
  return { id: c.id, title: c.title, updatedAt: c.updatedAt, status: c.status };
}

/** Insere/atualiza o resumo no índice, mantendo o mais recente no topo. */
export function upsertSummary(
  index: MaxConversationSummary[],
  summary: MaxConversationSummary,
): MaxConversationSummary[] {
  const outros = index.filter((s) => s.id !== summary.id);
  return [summary, ...outros]
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
    .slice(0, MAX_CONVERSATIONS);
}

/**
 * As mensagens no formato da API de chat.
 *
 * A conversa guarda a forma do PostMulti (toolCalls/toolCallId em camelCase,
 * legível no KV); a API quer tool_calls/tool_call_id. A tradução fica aqui
 * para o formato guardado não ficar refém do formato de um fornecedor.
 */
export function toApiMessages(messages: MaxMessage[]): Record<string, unknown>[] {
  return messages.map((m) => {
    if (m.role === "tool") {
      return { role: "tool", content: m.content, tool_call_id: m.toolCallId, name: m.name };
    }
    if (m.toolCalls?.length) {
      return {
        role: m.role,
        content: m.content || null,
        tool_calls: m.toolCalls.map((t) => ({
          id: t.id,
          type: "function",
          function: { name: t.name, arguments: t.arguments },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });
}
