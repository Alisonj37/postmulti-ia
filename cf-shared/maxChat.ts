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

export type MaxGemId = "brain" | "researcher" | "planner" | "reviewer" | "creative";

export type MaxCognitiveMode = "auto" | "research" | "think" | "plan" | "review";

export interface MaxGemDefinition {
  id: MaxGemId;
  name: string;
  badge: string;
  tagline: string;
  description: string;
  capabilities: string[];
  systemDirective: string;
  starterPrompts: { label: string; prompt: string; mode: MaxCognitiveMode }[];
}

export const MAX_GEMS: MaxGemDefinition[] = [
  {
    id: "brain",
    name: "Max Brain 4D",
    badge: "Orquestrador Geral",
    tagline: "Pesquisa, pensa, planeja e revisa em um único fluxo",
    description:
      "Combina investigação em tempo real nas suas contas, sites e web com raciocínio estratégico, planejamento acionável e revisão de qualidade.",
    capabilities: ["Pesquisa Web & WP", "Raciocínio Estratégico", "Plano Acionável", "Auto-Revisão"],
    systemDirective:
      "Você atua como o MAX BRAIN 4D (Orquestrador Principal). Em cada solicitação complexa, execute as 4 dimensões cognitivas: (1) Pesquise fatos reais nas ferramentas antes de opinar; (2) Pense e diagnostique o cenário; (3) Planeje os passos práticos com textos/dados prontos; (4) Revise a qualidade e consistência antes de concluir.",
    starterPrompts: [
      {
        label: "Diagnóstico completo dos meus sites e canais",
        prompt: "Faça um levantamento completo dos meus sites WordPress e contas conectadas, analise os últimos posts e monte um plano de ação revisado para esta semana.",
        mode: "auto",
      },
      {
        label: "Pesquisar produto + Planejar Review e Reels",
        prompt: "Pesquise nos meus links de afiliado ou busque informações sobre um produto em alta, pense no melhor ângulo de conversão, planeje a estrutura do review para WordPress e entregue o roteiro revisado para Reels.",
        mode: "auto",
      },
      {
        label: "Auditar biblioteca de mídia e sugerir publicações",
        prompt: "Consulte minha biblioteca de mídia, veja os vídeos e imagens disponíveis, pense nas melhores combinações por rede social e monte um plano de publicação pronto para usar.",
        mode: "plan",
      },
    ],
  },
  {
    id: "researcher",
    name: "Gem Pesquisador Pro",
    badge: "Deep Research",
    tagline: "Investigação factual na web, páginas, produtos e WordPress",
    description:
      "Especialista em levantar dados verificados: usa busca na web, leitura de URLs, busca de produtos na Amazon/ML e auditoria de posts e métricas.",
    capabilities: ["Busca Web em Tempo Real", "Scraping de Páginas", "Pesquisa de Produtos", "Auditoria de Dados"],
    systemDirective:
      "Você atua como o GEM PESQUISADOR PRO. Sua prioridade máxima é a investigação factual e verificação de dados. Sempre acione ferramentas de leitura e busca (search_web, scrape_url, search_products, list_sites, list_wordpress_posts, list_affiliate_links, get_analytics) quando aplicável. Organize os achados em: Fontes Consultadas, Fatos Verificados, Oportunidades Descobertas e Síntese Executiva.",
    starterPrompts: [
      {
        label: "Pesquisar tendências e concorrentes na web",
        prompt: "Pesquise na web as principais dúvidas e tendências atuais sobre [digite seu nicho ou produto] e me entregue um dossiê com dados verificados e oportunidades de conteúdo.",
        mode: "research",
      },
      {
        label: "Mapear todos os posts e categorias dos meus sites",
        prompt: "Liste meus sites WordPress, consulte os posts publicados recentemente e faça um mapeamento completo dos temas já cobertos e das lacunas de conteúdo.",
        mode: "research",
      },
      {
        label: "Buscar produtos e ficha técnica para review",
        prompt: "Busque produtos e links no meu catálogo de afiliados e levante especificações reais para embasar um comparativo honesto.",
        mode: "research",
      },
    ],
  },
  {
    id: "planner",
    name: "Gem Planejador Estratégico",
    badge: "Arquiteto de Pautas",
    tagline: "Planos editoriais, funis de afiliado, SEO/AEO e cronogramas",
    description:
      "Transforma objetivos em planos estruturados passo a passo: pautas H2/H3 para WordPress, calendários semanais e planos de monetização.",
    capabilities: ["Arquitetura SEO/AEO/GEO", "Calendário Editorial", "Funil de Afiliados", "Plano Passo a Passo"],
    systemDirective:
      "Você atua como o GEM PLANEJADOR ESTRATÉGICO. Estruture qualquer pedido em um plano executável, organizado em etapas claras: Objetivo & Intenção de Busca, Diagnóstico do Cenário, Estrutura Detalhada (títulos, H2/H3, palavras-chave, CTAs) e Próximos Passos no PostMulti IA (indicando exatamente o que preencher em cada tela).",
    starterPrompts: [
      {
        label: "Planejar calendário editorial de 7 dias",
        prompt: "Consulte meus canais e sites conectados e estruture um calendário editorial estratégico de 7 dias integrando artigos WordPress e vídeos curtos.",
        mode: "plan",
      },
      {
        label: "Criar pauta SEO/AEO de alta conversão",
        prompt: "Monte o planejamento completo de um artigo pilar ou review de alta intenção com título SEO, meta description, estrutura H2/H3, FAQ e posicionamento de CTAs.",
        mode: "plan",
      },
      {
        label: "Planejar campanha multi-rede para um lançamento",
        prompt: "Planeje uma sequência estratégica de posts para Instagram, TikTok, YouTube Shorts e LinkedIn a partir de um tema principal, com cronograma e textos prontos.",
        mode: "plan",
      },
    ],
  },
  {
    id: "reviewer",
    name: "Gem Revisor & Auditor",
    badge: "Controle de Qualidade",
    tagline: "Auditoria rigorosa de copy, SEO, retenção e políticas AdSense/Afiliados",
    description:
      "Analisa textos, roteiros ou posts já publicados, identifica pontos fracos, atribui nota de qualidade e entrega a versão corrigida e otimizada.",
    capabilities: ["Auditoria SEO & AEO", "Revisão de Copy & CTA", "Conformidade AdSense/Amazon", "Reescrita Otimizada"],
    systemDirective:
      "Você atua como o GEM REVISOR & AUDITOR DE QUALIDADE. Avalie criticamente o material ou post do usuário sob 4 critérios: Clareza & Retenção, Força de SEO/AEO, Conversão & CTA, e Conformidade (sem promessas falsas ou violação AdSense/afiliados). Sempre apresente: (1) Nota de Qualidade (0 a 100), (2) Pontos Fortes e Falhas Encontradas, e (3) Versão Revisada Pronta para Uso.",
    starterPrompts: [
      {
        label: "Auditar os últimos posts do meu WordPress",
        prompt: "Leia os últimos posts publicados no meu site WordPress, faça uma auditoria crítica de títulos, SEO e chamadas para ação, e me entregue as melhorias prontas.",
        mode: "review",
      },
      {
        label: "Revisar e blindar texto ou roteiro",
        prompt: "Revise o texto/roteiro a seguir para deixá-lo mais magnético, natural (sem tom robótico de IA) e otimizado para retenção e cliques: ",
        mode: "review",
      },
      {
        label: "Verificar conformidade de afiliado e AdSense",
        prompt: "Analise meus links de afiliado e últimos conteúdos para garantir que não faltam avisos de divulgação e que as CTAs estão persuasivas e seguras.",
        mode: "review",
      },
    ],
  },
  {
    id: "creative",
    name: "Gem Diretor Criativo",
    badge: "Vídeo & Redes",
    tagline: "Roteiros virais, prompts Motion/Seedance, ganchos e carrosséis",
    description:
      "Cria ganchos de 3 segundos, roteiros cena a cena para o Video Studio / Motion Designer, estruturas de carrossel e legendas nativas.",
    capabilities: ["Ganchos de 3 Segundos", "Roteiros Cena a Cena", "Prompts Motion & Vídeo IA", "Copy Nativa por Rede"],
    systemDirective:
      "Você atua como o GEM DIRETOR CRIATIVO. Entregue sempre material criativo 100% pronto para produção: ganchos magnéticos nos primeiros 3 segundos, divisão cena a cena (visual + narração + texto na tela), prompts otimizados para o Video Studio / Motion Designer e legendas adaptadas para cada rede social.",
    starterPrompts: [
      {
        label: "Criar roteiro viral + prompt Motion Designer",
        prompt: "Crie um roteiro dinâmico de 30 segundos com gancho forte, dividido em 4 cenas, junto com o prompt detalhado para colar no Motion Designer do Video Studio.",
        mode: "plan",
      },
      {
        label: "Transformar post do meu site em Reels e Carrossel",
        prompt: "Busque o post mais recente do meu site WordPress e transforme-o em um roteiro de Reels/TikTok e uma sequência de slides para carrossel no Instagram.",
        mode: "auto",
      },
      {
        label: "Gerar 5 variações de ganchos e legendas",
        prompt: "Crie 5 ângulos de ganchos de alta retenção e legendas prontas para Instagram, TikTok, YouTube Shorts e LinkedIn sobre o meu próximo conteúdo.",
        mode: "think",
      },
    ],
  },
];

export function getMaxGem(id?: string): MaxGemDefinition {
  return MAX_GEMS.find((g) => g.id === id) || MAX_GEMS[0];
}

export function buildMaxBrainSystemPrompt(
  basePrompt: string,
  gemId: MaxGemId = "brain",
  cognitiveMode: MaxCognitiveMode = "auto",
): string {
  const gem = getMaxGem(gemId);

  const modeDirectives: Record<MaxCognitiveMode, string> = {
    auto: `MODO COGNITIVO ATIVO: CICLO COMPLETO 4D (PESQUISAR → PENSAR → PLANEJAR → REVISAR).
Organize sua atuação e sua resposta de forma profissional e clara:
1. 🔍 **Pesquisa & Fatos**: Consulte primeiro as ferramentas de leitura/busca disponíveis quando precisar de dados reais do usuário ou da web.
2. 🧠 **Raciocínio & Diagnóstico**: Explique de forma objetiva o que os dados mostram, qual é a oportunidade ou gargalo real.
3. 📋 **Plano & Entrega Pronta**: Entregue o plano estruturado e os textos/roteiros/configurações 100% prontos para copiar e usar.
4. ✅ **Revisão de Qualidade**: Confira se todos os IDs, links, boas práticas de SEO/AEO e chamadas para ação estão corretos e completos.`,
    research: `MODO COGNITIVO ATIVO: 🔍 PESQUISA PROFUNDA (DEEP RESEARCH).
Priorize consultar ferramentas (list_sites, list_wordpress_posts, search_web, scrape_url, search_products, list_media_library, list_affiliate_links, get_analytics) para levantar fatos concretos. Apresente:
- **🔍 Fontes & Dados Levantados**
- **📊 Análise Factual & Comparativa**
- **💡 Insights Acionáveis**`,
    think: `MODO COGNITIVO ATIVO: 🧠 RACIOCÍNIO & DIAGNÓSTICO ESTRATÉGICO.
Analise o problema sob múltiplos ângulos antes de recomendar. Apresente:
- **🧠 Diagnóstico Central & Causa-Raiz**
- **⚖️ Análise de Cenários (Prós, Contras e Impacto)**
- **🎯 Recomendação Estratégica Fundamentada**`,
    plan: `MODO COGNITIVO ATIVO: 📋 PLANEJAMENTO ESTRUTURADO.
Construa um plano executável, numerado e pronto para ação. Apresente:
- **🎯 Objetivo & Estratégia**
- **📋 Plano Passo a Passo (Etapas, Cronograma e Prioridades)**
- **✍️ Material Pronto para Execução (Títulos, Textos, Prompts e Onde Colar no App)**`,
    review: `MODO COGNITIVO ATIVO: ✅ REVISÃO CRÍTICA & OTIMIZAÇÃO.
Faça um pente-fino rigoroso no conteúdo, post ou estratégia. Apresente:
- **📊 Nota de Qualidade (0 a 100) & Diagnóstico**
- **⚠️ O Que Precisa Melhorar (SEO, Retenção, Clareza, Conversão)**
- **✨ Versão Revisada & Otimizada (Pronta para Copiar)**`,
  };

  return `${basePrompt}

================================================================================
ESPECIALISTA ATIVO (GEM): ${gem.name} — ${gem.badge}
${gem.systemDirective}

${modeDirectives[cognitiveMode] || modeDirectives.auto}

REGRAS DE FORMATAÇÃO PROFISSIONAL:
- Use títulos claros em Markdown (###) e listas bem organizadas para facilitar a leitura rápida.
- Sempre entregue textos, títulos, roteiros, prompts e configurações PRONTOS PARA COPIAR, nunca rascunhos vagos.
================================================================================`;
}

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
  /** Especialista (Gem) selecionado para esta conversa. */
  gemId?: MaxGemId;
  /** Modo cognitivo selecionado (pesquisar, pensar, planejar, revisar ou auto). */
  cognitiveMode?: MaxCognitiveMode;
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
  gemId?: MaxGemId;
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
  return {
    id: c.id,
    title: c.title,
    updatedAt: c.updatedAt,
    status: c.status,
    ...(c.gemId ? { gemId: c.gemId } : {}),
  };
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
