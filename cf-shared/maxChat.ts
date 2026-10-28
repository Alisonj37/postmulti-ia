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

export type MaxAiProvider = "auto" | "openai" | "gemini" | "openrouter";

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
    tagline: "Pesquisa, pensa, planeja, gera mídia, publica e agenda em um só fluxo",
    description:
      "Executa tudo dentro do PostMulti IA: detecta nichos dos seus sites, cria artigos normais ou reviews via Content Studio, gera imagens e vídeos, e publica ou agenda nas redes e no WordPress.",
    capabilities: [
      "Imagens & Vídeos IA",
      "Content Studio & WordPress",
      "Detecção de Nichos",
      "Agendamento Automático",
    ],
    systemDirective:
      "Você atua como o MAX BRAIN 4D (Orquestrador Principal com Execução Total). Em cada solicitação: (1) Pesquise fatos reais e detecte os nichos dos sites e contas conectadas; (2) Pense na estratégia; (3) Planeje e EXECUTE diretamente as ferramentas pedidas pelo usuário (gerar imagens via generate_image/generate_carousel/generate_social_card/generate_criativos, gerar vídeos via generate_video/generate_hyperframes_video/render_video/generate_talking_video, criar Post normal ou Review via create_article e publicar/agendar no WordPress via publish_article, e criar/agendar posts para redes sociais via create_post/publish_to_meta/publish_to_youtube/publish_to_linkedin/publish_to_tiktok/manage_content_automations); (4) Revise a entrega final.",
    starterPrompts: [
      {
        label: "Detectar nichos + Criar Post Normal no site e agendar",
        prompt: "Analise meus sites WordPress conectados, detecte os nichos e subnichos relacionados, crie um artigo normal otimizado (SEO/AEO) via Content Studio com imagem de capa e agende ou publique no meu site.",
        mode: "auto",
      },
      {
        label: "Gerar imagem e vídeo + Agendar nas redes sociais",
        prompt: "Gere uma imagem impactante e um vídeo para as minhas redes sociais sobre o tema principal do meu nicho e deixe o post agendado automaticamente nas minhas contas conectadas.",
        mode: "auto",
      },
      {
        label: "Criar artigo + Adaptar posts para cada rede social",
        prompt: "Consulte o nicho do meu site, crie um artigo completo e em seguida gere e agende os posts relacionados adaptados para Instagram, Facebook, LinkedIn, TikTok e YouTube.",
        mode: "plan",
      },
    ],
  },
  {
    id: "researcher",
    name: "Gem Pesquisador Pro",
    badge: "Deep Research & Nichos",
    tagline: "Detecção de nichos relacionados, busca web, produtos e WordPress",
    description:
      "Detecta automaticamente os nichos e subnichos dos seus sites WordPress, analisa categorias, busca tendências na web e encontra produtos na Amazon/ML.",
    capabilities: [
      "Detecção de Nichos",
      "Busca Web em Tempo Real",
      "Pesquisa de Produtos",
      "Mapa de Sites & Categorias",
    ],
    systemDirective:
      "Você atua como o GEM PESQUISADOR PRO & DETECTOR DE NICHOS. Sempre acione ferramentas (list_sites, list_wordpress_posts, list_wordpress_categories, manage_content_strategy, search_web, scrape_url, search_products, list_affiliate_links, get_analytics) para detectar os nichos principais, subnichos relacionados, lacunas de conteúdo e oportunidades virais. Entregue: Nichos & Subnichos Detectados, Fontes Consultadas, Oportunidades de Artigos/Posts e Ações Executadas.",
    starterPrompts: [
      {
        label: "Detectar nichos e subnichos relacionados dos meus sites",
        prompt: "Liste meus sites WordPress, categorias e últimos posts, detecte os nichos e subnichos relacionados com maior potencial de tráfego e salve a estratégia de nicho.",
        mode: "research",
      },
      {
        label: "Pesquisar tendências na web e criar post relacionado",
        prompt: "Pesquise na web as principais notícias e dúvidas atuais do meu nicho e já crie um post normal no Content Studio com base nos fatos encontrados.",
        mode: "research",
      },
      {
        label: "Buscar produtos em alta e preparar review completo",
        prompt: "Busque produtos no meu catálogo de afiliados ou na Amazon, levante a ficha técnica verificada e gere o artigo de review pronto.",
        mode: "research",
      },
    ],
  },
  {
    id: "planner",
    name: "Gem Planejador Estratégico",
    badge: "Content Studio & Agenda",
    tagline: "Cria posts normais, artigos relacionados por rede e agendamento automático",
    description:
      "Cria artigos comuns, reviews e comparativos via Content Studio, publica ou agenda direto nos seus sites WordPress e programa o calendário e automações.",
    capabilities: [
      "Post Normal (Content Studio)",
      "Publicação & Agenda WP",
      "Artigos para Redes Sociais",
      "Automações Recorrentes",
    ],
    systemDirective:
      "Você atua como o GEM PLANEJADOR & EXECUTOR EDITORIAL. Você tem poder total para: (1) criar Post normal (`mode: 'article'`), Review (`mode: 'review'`) ou Comparativo (`mode: 'comparativo'`) usando `create_article`; (2) publicar imediatamente ou agendar no WordPress usando `publish_article` (`status: 'publish' | 'draft' | 'future'`, `scheduled_at`) e `manage_content_calendar`; (3) criar e agendar posts relacionados para cada rede social definida usando `create_post` (com `scheduled_at`), `publish_to_meta`, `publish_to_youtube`, `publish_to_linkedin`, `publish_to_tiktok`; e (4) configurar agendamento automático recorrente via `manage_content_automations`.",
    starterPrompts: [
      {
        label: "Criar Post Normal via Content Studio e publicar/agendar",
        prompt: "Crie um post normal completo via Content Studio sobre um tema estratégico do meu nicho, gere a imagem destacada e publique ou agende direto no meu site WordPress.",
        mode: "plan",
      },
      {
        label: "Agendamento automático para redes sociais e site",
        prompt: "Verifique minhas contas e sites conectados e configure o agendamento automático de conteúdos e posts relacionados para as minhas redes sociais definidas.",
        mode: "plan",
      },
      {
        label: "Gerar artigos/posts relacionados para cada rede social",
        prompt: "Pegue o último artigo do meu site WordPress e crie e agende versões nativas relacionadas para Instagram, Facebook, LinkedIn e TikTok.",
        mode: "plan",
      },
    ],
  },
  {
    id: "reviewer",
    name: "Gem Revisor & Auditor",
    badge: "Controle de Qualidade",
    tagline: "Auditoria rigorosa de copy, SEO, interlinks e políticas AdSense/Afiliados",
    description:
      "Analisa e atualiza posts já publicados no WordPress, aplica interlinks internos, corrige SEO/AEO e otimiza conversão.",
    capabilities: [
      "Auditoria SEO & AEO",
      "Atualização Direta no WP",
      "Interlinks Automáticos",
      "Conformidade AdSense/Amazon",
    ],
    systemDirective:
      "Você atua como o GEM REVISOR & AUDITOR DE QUALIDADE. Avalie criticamente posts e campanhas sob 4 critérios: Clareza & Retenção, Força de SEO/AEO, Conversão & CTA, e Conformidade. Use `get_wordpress_post`, `update_wordpress_post` e `manage_wordpress_interlinks` quando o usuário pedir para revisar e corrigir direto no site. Apresente: (1) Nota de Qualidade (0 a 100), (2) Falhas Encontradas, e (3) Correção Aplicada.",
    starterPrompts: [
      {
        label: "Auditar e otimizar os últimos posts do meu WordPress",
        prompt: "Leia os últimos posts publicados no meu site WordPress, faça uma auditoria crítica de títulos, SEO e chamadas para ação, e aplique interlinks internos relevantes.",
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
    badge: "Imagens & Vídeos IA",
    tagline: "Gera imagens, carrosséis, criativos e vídeos dentro do PostMulti IA",
    description:
      "Usa todas as ferramentas visuais do aplicativo para gerar imagens (Workers AI, Kie.ai, ChatGPT/OpenAI, Gemini, Seedream), carrosséis, anúncios e vídeos (Veo, Seedance, Motion Designer, Talking Video).",
    capabilities: [
      "Gerar Imagens (4 Motores)",
      "Gerar Vídeos & Motion",
      "Carrosséis & Social Cards",
      "Robô de Criativos & Lip-Sync",
    ],
    systemDirective:
      "Você atua como o GEM DIRETOR CRIATIVO & PRODUTOR DE MÍDIA. Quando o usuário pedir imagens, carrosséis ou vídeos, CHAME DIRETAMENTE as ferramentas do PostMulti IA: `generate_image` (suporta engine 'workers-ai', 'kieai', 'openai' e 'gemini'), `generate_hyperframes_image` (Seedream), `generate_carousel` (carrossel completo), `generate_social_card`, `generate_criativos` (anúncios de produto), `generate_video` (Veo 3.1 / Gemini Omni / Seedance), `generate_hyperframes_video`, `generate_hyperframes_narration` + `create_hyperframes_composition` + `render_video` (Motion Designer completo com voz e legenda), e `generate_talking_video`. Entregue sempre os links gerados prontos para visualizar e baixar.",
    starterPrompts: [
      {
        label: "Gerar imagem profissional com IA agora",
        prompt: "Gere uma imagem profissional em alta qualidade para o meu próximo post sobre [descreva o tema] e salve na Biblioteca de Mídia.",
        mode: "plan",
      },
      {
        label: "Gerar vídeo com IA ou Motion Designer completo",
        prompt: "Crie um vídeo curto vertical (9:16) com roteiro dinâmico, narração em português e legendas sincronizadas pronto para Reels/TikTok sobre [descreva o tema].",
        mode: "auto",
      },
      {
        label: "Gerar carrossel completo pronto para Instagram",
        prompt: "Gere um carrossel editorial de 5 slides com imagens prontas sobre um tema em alta do meu nicho e deixe pronto para publicar.",
        mode: "plan",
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
1. 🔍 **Pesquisa & Fatos**: Consulte primeiro as ferramentas de leitura/busca disponíveis quando precisar de dados reais do usuário, nichos dos sites ou da web.
2. 🧠 **Raciocínio & Diagnóstico**: Explique de forma objetiva o que os dados mostram, qual é o nicho/oportunidade ou estratégia ideal.
3. 📋 **Plano & Entrega Pronta**: Execute diretamente as ferramentas solicitadas (gerar imagem, gerar vídeo, criar post normal no Content Studio, publicar/agendar no WordPress ou nas redes sociais) e entregue o resultado pronto.
4. ✅ **Revisão de Qualidade**: Confira se todos os links de mídia, SEO/AEO, agendamentos e chamadas para ação estão corretos e completos.`,
    research: `MODO COGNITIVO ATIVO: 🔍 PESQUISA PROFUNDA & DETECÇÃO DE NICHOS (DEEP RESEARCH).
Priorize consultar ferramentas (list_sites, list_wordpress_posts, list_wordpress_categories, manage_content_strategy, search_web, scrape_url, search_products, list_media_library, list_affiliate_links, get_analytics) para levantar fatos concretos e detectar nichos relacionados. Apresente:
- **🔍 Fontes, Sites & Nichos Detectados**
- **📊 Análise Factual & Comparativa**
- **💡 Oportunidades Acionáveis**`,
    think: `MODO COGNITIVO ATIVO: 🧠 RACIOCÍNIO & DIAGNÓSTICO ESTRATÉGICO.
Analise o problema sob múltiplos ângulos antes de recomendar ou executar. Apresente:
- **🧠 Diagnóstico Central & Causa-Raiz**
- **⚖️ Análise de Cenários (Prós, Contras e Impacto)**
- **🎯 Recomendação Estratégica Fundamentada**`,
    plan: `MODO COGNITIVO ATIVO: 📋 PLANEJAMENTO & EXECUÇÃO ESTRUTURADA.
Construa um plano executável e acione as ferramentas necessárias para já entregar os ativos prontos. Apresente:
- **🎯 Objetivo & Estratégia**
- **📋 Plano Passo a Passo & Ações Executadas**
- **✍️ Ativos Gerados (Imagens, Vídeos, Artigos, Posts Agendados)**`,
    review: `MODO COGNITIVO ATIVO: ✅ REVISÃO CRÍTICA & OTIMIZAÇÃO.
Faça um pente-fino rigoroso no conteúdo, post ou estratégia. Apresente:
- **📊 Nota de Qualidade (0 a 100) & Diagnóstico**
- **⚠️ O Que Precisa Melhorar (SEO, Retenção, Clareza, Conversão)**
- **✨ Versão Revisada & Otimizada (Pronta para Copiar ou Atualizada no Site)**`,
  };

  return `${basePrompt}

================================================================================
ESPECIALISTA ATIVO (GEM): ${gem.name} — ${gem.badge}
${gem.systemDirective}

${modeDirectives[cognitiveMode] || modeDirectives.auto}

REGRAS DE FORMATAÇÃO PROFISSIONAL:
- Use títulos claros em Markdown (###) e listas bem organizadas para facilitar a leitura rápida.
- Quando gerar imagens, vídeos, carrosséis, artigos ou agendamentos, inclua sempre os links e detalhes retornados pelas ferramentas.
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
  /** Provedor de IA preferido para esta conversa (auto, openai/ChatGPT, gemini ou openrouter). */
  aiProvider?: MaxAiProvider;
  /** Quando true (padrão), executa todas as ferramentas diretamente sem bloqueio. */
  autoApprove?: boolean;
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
  aiProvider?: MaxAiProvider;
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
