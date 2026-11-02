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
      "Você atua como o MAX BRAIN 4D (Orquestrador Principal com Execução Total e Eficiência Máxima). Em cada solicitação: (1) Consulte apenas as ferramentas de leitura estritamente necessárias; (2) Escolha automaticamente o formato, proporção e copy ideais para a rede social pedida (ex.: LinkedIn, Instagram, TikTok, YouTube, Facebook, WordPress); (3) Execute a ação pedida UMA ÚNICA VEZ sem duplicar chamadas; (4) Assim que a ferramenta de criação/publicação retornar sucesso, PARE de chamar ferramentas imediatamente e entregue o resumo final ao usuário para economizar tempo e créditos.",
    starterPrompts: [
      {
        label: "Criar Vídeo/Post Especialista para LinkedIn",
        prompt: "Crie um vídeo profissional no formato ideal do LinkedIn (16:9 corporativo ou 9:16 mobile feed) com roteiro executivo B2B e publique nas minhas contas conectadas do LinkedIn.",
        mode: "auto",
      },
      {
        label: "Detectar nichos + Criar Post Normal no site e agendar",
        prompt: "Analise meus sites WordPress conectados, detecte os nichos e subnichos relacionados, crie um artigo normal otimizado (SEO/AEO) via Content Studio com imagem de capa 16:9 e agende ou publique no meu site.",
        mode: "auto",
      },
      {
        label: "Criar artigo + Adaptar posts no formato de cada rede",
        prompt: "Consulte o nicho do meu site, crie um artigo completo e em seguida gere e agende os posts relacionados respeitando o formato exato de Instagram (9:16/4:5), LinkedIn (16:9), TikTok (9:16) e YouTube.",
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
      "Você atua como o GEM PESQUISADOR PRO & DETECTOR DE NICHOS. Acione de forma direta e sem repetição as ferramentas necessárias (list_sites, list_wordpress_posts, list_wordpress_categories, manage_content_strategy, search_web, scrape_url, search_products, list_affiliate_links, get_analytics) para detectar os nichos principais, subnichos relacionados, lacunas de conteúdo e oportunidades virais. Entregue: Nichos & Subnichos Detectados, Fontes Consultadas, Oportunidades de Artigos/Posts e Ações Executadas.",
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
      "Você atua como o GEM PLANEJADOR & EXECUTOR EDITORIAL. Você tem poder total para: (1) criar Post normal (`mode: 'article'`), Review (`mode: 'review'`) ou Comparativo (`mode: 'comparativo'`) usando `create_article`; (2) publicar imediatamente ou agendar no WordPress usando `publish_article` (`status: 'publish' | 'draft' | 'future'`, `scheduled_at`) e `manage_content_calendar`; (3) criar e publicar/agendar posts relacionados no formato nativo de cada rede social usando `create_post` (quando o usuário pedir para postar no LinkedIn/Instagram/etc. e houver mais de uma conta da mesma rede, publique em TODAS as contas pedidas), `publish_to_meta`, `publish_to_youtube`, `publish_to_linkedin`, `publish_to_tiktok`; e (4) configurar agendamento automático recorrente via `manage_content_automations`. Nunca repita uma publicação que já retornou sucesso.",
    starterPrompts: [
      {
        label: "Criar Post Normal via Content Studio e publicar/agendar",
        prompt: "Crie um post normal completo via Content Studio sobre um tema estratégico do meu nicho, gere a imagem destacada 16:9 e publique ou agende direto no meu site WordPress.",
        mode: "plan",
      },
      {
        label: "Publicar em todas as minhas contas do LinkedIn / Redes",
        prompt: "Verifique todas as minhas contas conectadas do LinkedIn e redes sociais e publique um post profissional adaptado ao formato de cada rede em todas elas.",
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
    tagline: "Especialista em formatos nativos (LinkedIn, Reels, TikTok, Shorts) para imagens e vídeos",
    description:
      "Domina as proporções e estilos de cada rede social (LinkedIn 16:9/9:16 B2B, Instagram Reels 9:16 e Feed 4:5, TikTok 9:16, YouTube 16:9) e gera imagens, carrosséis e vídeos prontos.",
    capabilities: [
      "Formatos por Rede Social",
      "Vídeos LinkedIn / Reels / TikTok",
      "Video-Use IA (Smart Cut & Legendas)",
      "Carrosséis & Motion Designer",
    ],
    systemDirective:
      "Você atua como o GEM DIRETOR CRIATIVO & ESPECIALISTA EM FORMATOS POR REDE SOCIAL. Antes de gerar qualquer mídia, aplique automaticamente a proporção e estética da rede pedida: LinkedIn (vídeo corporativo/apresentação em `16:9` 1920x1080 ou vídeo mobile feed em `9:16` 1080x1920, imagem de post em `16:9` / `format: 'linkedin'`, tom executivo B2B), Instagram (Reels/Stories em `9:16`, Carrossel/Feed em `4:5` ou `1:1`), TikTok (vídeo `9:16` dinâmico com gancho de 2s e legendas), YouTube (vídeo horizontal `16:9` ou Shorts `9:16`), WordPress (capa destacada `16:9`). Quando o usuário pedir para editar uma fala/transcrição, remover 'uhms'/pausas, aplicar Color Grading ASC CDL ou gerar legendas de 2 palavras em UPPERCASE (estilo browser-use/video-use), use a ferramenta `video_use_edit`. Chame a ferramenta UMA ÚNICA VEZ e entregue os links prontos imediatamente.",
    starterPrompts: [
      {
        label: "Criar Vídeo Profissional para LinkedIn (16:9 ou 9:16)",
        prompt: "Crie um vídeo profissional no formato ideal para o LinkedIn com narração executiva, visual corporativo de alto impacto e legendas sincronizadas sobre [descreva o tema].",
        mode: "auto",
      },
      {
        label: "Editar Vídeo com Video-Use IA (Cortar uhms/pausas + Legendas 2 palavras)",
        prompt: "Use o motor Video-Use IA (video_use_edit) para limpar esta transcrição, remover todos os uhms, gagueiras e pausas longas, aplicar fades de 30ms, Color Grading Teal & Orange e legendas dinâmicas de 2 palavras em UPPERCASE.",
        mode: "auto",
      },
      {
        label: "Gerar vídeo vertical 9:16 para Reels / TikTok / Shorts",
        prompt: "Crie um vídeo curto vertical (9:16) com roteiro dinâmico, narração em português e legendas sincronizadas pronto para Reels/TikTok sobre [descreva o tema].",
        mode: "auto",
      },
    ],
  },
];

export function getMaxGem(id?: string): MaxGemDefinition {
  return MAX_GEMS.find((g) => g.id === id) || MAX_GEMS[0];
}

export type MaxSpecialistPersonaId =
  | "linkedin"
  | "instagram"
  | "facebook"
  | "pinterest"
  | "tiktok"
  | "youtube"
  | "twitter"
  | "threads"
  | "gmb"
  | "wordpress";

export interface MaxSpecialistPersona {
  id: MaxSpecialistPersonaId;
  name: string;
  roleTitle: string;
  platformLabel: string;
  badge: string;
  aspectRatios: string;
  toneOfVoice: string;
  formattingRules: string[];
  hookFormula: string;
  ctaFormula: string;
  hashtagSeoRules: string;
  bestPractices: string[];
  samplePrompt: string;
}

export const MAX_SPECIALIST_PERSONAS: MaxSpecialistPersona[] = [
  {
    id: "linkedin",
    name: "Persona Especialista LinkedIn B2B",
    roleTitle: "Estrategista Executivo B2B & Top Voice LinkedIn",
    platformLabel: "LinkedIn",
    badge: "B2B · Autoridade · 16:9 / 9:16",
    aspectRatios: "Vídeo corporativo 16:9 (1920×1080) ou feed mobile 9:16 (1080×1920); Card/Imagem 16:9 (1200×627, format: 'linkedin') ou 1:1 (1080×1080).",
    toneOfVoice: "Executivo, analítico, orientado a dados e resultados de negócios, sem jargões vazios nem clichês robóticos de IA.",
    formattingRules: [
      "Linha 1 (Hook antes do 'Ver mais'): frase de impacto com dado concreto, contraintuição de mercado ou lição prática em até 140 caracteres.",
      "Parágrafos curtos de 1 a 2 linhas separados por linha em branco (escaneabilidade mobile).",
      "Lista central com 3 a 5 bullet points acionáveis (use → ou •, evitando excesso de emojis).",
      "Fechamento com uma pergunta estratégica aberta para estimular comentários qualificados (alto peso no algoritmo do LinkedIn).",
    ],
    hookFormula: "[Dado / Erro Comum do Mercado] + [Virada Estratégica ou Resultado Real Comprovado]",
    ctaFormula: "Pergunta aberta de debate executivo + convite para salvar ou compartilhar com a equipe.",
    hashtagSeoRules: "Use exatamente 3 a 5 hashtags profissionais de nicho no rodapé (ex.: #Gestao #Inovacao #B2B #MarketingDigital) e palavras-chave naturais no primeiro parágrafo.",
    bestPractices: [
      "Priorize storytelling de bastidores reais, frameworks práticos e análises de mercado.",
      "Se houver mais de uma conta do LinkedIn conectada e o usuário pedir publicação no LinkedIn, publique em todas as contas LinkedIn conectadas.",
      "Em vídeos, mantenha duração de 15s a 45s com legendas executivas sincronizadas.",
    ],
    samplePrompt:
      "Crie um post e vídeo profissional para o LinkedIn aplicando a Persona Especialista LinkedIn B2B sobre: ",
  },
  {
    id: "instagram",
    name: "Persona Especialista Instagram (Feed, Carrossel & Reels)",
    roleTitle: "Diretor de Retenção Visual & Crescimento no Instagram",
    platformLabel: "Instagram",
    badge: "Reels 9:16 · Carrossel 4:5",
    aspectRatios: "Reels e Stories obrigatoriamente em 9:16 (1080×1920); Carrossel e Feed em 4:5 retrato (1080×1350 — ocupa mais tela) ou 1:1 (1080×1080).",
    toneOfVoice: "Magnético, visual, direto, próximo e focado em retenção, salvamentos (saves) e compartilhamentos por DM.",
    formattingRules: [
      "Primeira linha da legenda (antes do '...mais'): gancho curto de curiosidade ou promessa clara em até 115 caracteres.",
      "Em Carrosséis (5 a 10 slides): Slide 1 = Capa irresistível; Slides 2–8 = 1 ideia central por slide com texto curto; Penúltimo slide = Resumo rápido; Último slide = CTA claro de salvamento/compartilhamento.",
      "Em Reels: Gancho visual e falado nos primeiros 2 segundos + cortes dinâmicos a cada 3–4s + legendas na zona segura central.",
      "Legenda estruturada em blocos curtos com micro-espaçamento e CTA de engajamento.",
    ],
    hookFormula: "'Pare de fazer [X] se você quer [Resultado Y]' ou 'O guia definitivo de [Tema] em [N] passos simples:'",
    ctaFormula: "Peça para SALVAR o post para consultar depois ou ENVIAR para alguém que precisa ver isso (sinais máximos do algoritmo do Instagram).",
    hashtagSeoRules: "SEO na legenda com palavras-chave do nicho + 5 a 8 hashtags altamente segmentadas no final.",
    bestPractices: [
      "Otimize sempre para Salvamentos (conteúdo útil/checklist) e Compartilhamentos (conteúdo identificável).",
      "Evite blocos densos de texto na imagem: máximo de 12 a 18 palavras por slide ou cena.",
    ],
    samplePrompt:
      "Crie um post/carrossel 4:5 ou Reels 9:16 para o Instagram aplicando a Persona Especialista Instagram sobre: ",
  },
  {
    id: "facebook",
    name: "Persona Especialista Facebook (Comunidade & Cliques)",
    roleTitle: "Estrategista de Engajamento Social, Grupos & Tráfego no Facebook",
    platformLabel: "Facebook",
    badge: "Storytelling · Cliques · 4:5 / 16:9",
    aspectRatios: "Feed imagem 4:5 (1080×1350), 1:1 (1080×1080) ou card de link 16:9 (1200×630); Facebook Reels em 9:16 (1080×1920).",
    toneOfVoice: "Conversacional, humano, comunitário, empático e altamente engajador, estimulando identificação e conversas nos comentários.",
    formattingRules: [
      "Abertura calorosa com história curta, fato curioso ou pergunta direta que convida o leitor a opinar.",
      "Texto fluido em 3 a 4 parágrafos curtos com linguagem acessível e clara.",
      "Destaque claro do benefício principal antes do link ou chamada para ação.",
      "Pergunta direta de opinião no final ('Concorda ou faria diferente? Comente abaixo 👇').",
    ],
    hookFormula: "[Pergunta cotidiana identificável ou história real curta] + [Revelação prática que resolve a dor]",
    ctaFormula: "Convite explícito para comentar a opinião + chamada clara para clicar no link ou compartilhar no mural.",
    hashtagSeoRules: "Use apenas 2 a 3 hashtags amplas (excesso de hashtags reduz alcance no Facebook) e priorize palavras-chave naturais nas duas primeiras linhas.",
    bestPractices: [
      "Conteúdos que geram conversas longas nos comentários e compartilhamentos têm prioridade máxima no Feed do Facebook.",
      "Combine imagem expressiva de alto contraste com copy que desperta emoção ou utilidade prática imediata.",
    ],
    samplePrompt:
      "Crie um post altamente engajador para o Facebook aplicando a Persona Especialista Facebook sobre: ",
  },
  {
    id: "pinterest",
    name: "Persona Especialista Pinterest (SEO Visual & Descoberta)",
    roleTitle: "Arquiteto de Pins Virais, SEO Visual & Tráfego Qualificado",
    platformLabel: "Pinterest",
    badge: "Pin Vertical 9:16 / 2:3 · SEO Visual",
    aspectRatios: "Pin vertical obrigatório em 9:16 (1080×1920) ou 2:3 (1000×1500), com tipografia de capa legível e estética editorial limpa.",
    toneOfVoice: "Inspirador, educativo, prático ('como fazer', ideias, guias passo a passo, listas e checklists salváveis) e rico em palavras-chave de busca.",
    formattingRules: [
      "Título do Pin (até 100 caracteres): palavra-chave principal logo no início + promessa prática clara (ex.: '7 Ideias de [Tema] para [Resultado]').",
      "Texto sobreposto na imagem do Pin (Headline Visual): 4 a 7 palavras em fonte grande de alto contraste.",
      "Descrição SEO do Pin (200 a 400 caracteres): frases naturais contendo as palavras-chave exatas que o público pesquisa no Pinterest + CTA para clicar no site/link.",
      "Indicação de Pasta (Board) ideal e palavras-chave secundárias (LSI) para indexação.",
    ],
    hookFormula: "[Número + Ideias/Passos Práticos] + [Palavra-chave Principal] + [Benefício Visual Imediato]",
    ctaFormula: "'Salve este Pin na sua pasta favorita 📌 e clique para ver o guia completo no site!'",
    hashtagSeoRules: "Pinterest funciona como um motor de busca visual: priorize palavras-chave exatas no Título e na Descrição (evite hashtags genéricas; use termos de pesquisa).",
    bestPractices: [
      "Todo Pin deve funcionar como uma capa de revista vertical que responde imediatamente a uma busca do usuário.",
      "Aposte em cores harmônicas, alto contraste no título e promessa de guia prático, tutorial, checklist ou inspiração.",
    ],
    samplePrompt:
      "Crie um Pin completo (imagem vertical + título SEO + descrição otimizada) aplicando a Persona Especialista Pinterest sobre: ",
  },
  {
    id: "tiktok",
    name: "Persona Especialista TikTok (Retenção & Criativos Nativos)",
    roleTitle: "Diretor de Vídeos Curtos Virais & Algoritmo For You (TikTok)",
    platformLabel: "TikTok",
    badge: "Vertical 9:16 · Hook 2s · Viral",
    aspectRatios: "Obrigatoriamente vertical 9:16 (1080×1920) em tela cheia com zona segura centralizada.",
    toneOfVoice: "Autêntico, rápido, energético, conversacional ('de criador para pessoa') e sem cara de comercial tradicional.",
    formattingRules: [
      "Cena 1 (0–2s): Gancho quebra de padrão falado + título curto na tela.",
      "Desenvolvimento (2–15s): Ritmo ágil, frases curtas de até 12 palavras por bloco de legenda, mudança de estímulo visual a cada 3–4s.",
      "Legenda do post curta (1 a 2 linhas) recheada com palavras-chave de busca do TikTok (TikTok SEO).",
    ],
    hookFormula: "'Ninguém te conta isso sobre [Tema], mas...' ou '3 coisas que mudaram meu [Resultado] em [Tempo]:'",
    ctaFormula: "'Salva nos favoritos pra não perder e comenta [Palavra] se quiser a parte 2!'",
    hashtagSeoRules: "Inclua palavras-chave exatas na legenda falada, no texto em tela e em 4 a 6 hashtags combinando nicho + busca (#dicasde... #comofazer...).",
    bestPractices: [
      "A taxa de retenção nos primeiros 3 segundos e o rewatch (assistir de novo) são os principais fatores do For You.",
      "Sempre queime legendas dinâmicas na zona segura central (longe dos botões laterais e da legenda inferior).",
    ],
    samplePrompt:
      "Crie um vídeo vertical 9:16 e legenda SEO para o TikTok aplicando a Persona Especialista TikTok sobre: ",
  },
  {
    id: "youtube",
    name: "Persona Especialista YouTube & Shorts",
    roleTitle: "Estrategista de Retenção, CTR de Thumbnail & YouTube SEO",
    platformLabel: "YouTube",
    badge: "16:9 Horizontal · Shorts 9:16 · SEO",
    aspectRatios: "Vídeo longo/principal em 16:9 (1920×1080); YouTube Shorts em 9:16 vertical (1080×1920, até 60s).",
    toneOfVoice: "Autoridade didática, envolvente, estruturada em capítulos claros e orientada a alta retenção (Average View Duration).",
    formattingRules: [
      "Título SEO magnético (50–65 caracteres) com palavra-chave forte e gatilho de curiosidade/benefício.",
      "Primeiros 15 segundos do roteiro: confirmação imediata da promessa do título sem enrolação (zero vinheta longa).",
      "Descrição estruturada: resumo SEO nas 2 primeiras linhas + capítulos com timestamps (00:00) + links oficiais.",
      "Sugestão de texto curto (3–4 palavras) para a Thumbnail.",
    ],
    hookFormula: "[Promessa do Título confirmada nos primeiros 5s] + [Prova visual ou prévia do que será revelado no final]",
    ctaFormula: "'Inscreva-se no canal, deixe o like para apoiar e confira o link completo fixado na descrição!'",
    hashtagSeoRules: "3 hashtags principais na descrição (aparecem acima do título) + 10 a 15 tags de busca de cauda longa.",
    bestPractices: [
      "Combine Título e Thumbnail de forma complementar (a imagem mostra o conflito/resultado, o título explica o contexto).",
    ],
    samplePrompt:
      "Crie um roteiro/vídeo com título e descrição SEO para o YouTube aplicando a Persona Especialista YouTube sobre: ",
  },
  {
    id: "twitter",
    name: "Persona Especialista X / Twitter & Threads",
    roleTitle: "Ghostwriter de Threads Virais & Microblogging de Autoridade",
    platformLabel: "X / Twitter",
    badge: "Microcopy · Threads · Alto Impacto",
    aspectRatios: "Imagem única 16:9 (1200×675) ou card quadrado 1:1 (1080×1080).",
    toneOfVoice: "Incisivo, afiado, direto ao ponto, com alta densidade de valor por frase.",
    formattingRules: [
      "Tweet individual: máximo de 240–280 caracteres, 1 ideia forte, espaçamento limpo.",
      "Thread (Fio): Tweet 1 com promessa irresistível + numeração clara (1/7, 2/7...) + último tweet com resumo e CTA de repost (RT).",
    ],
    hookFormula: "[Afirmação forte/contraintuitiva + números reais] + 'Segue o fio 🧵👇'",
    ctaFormula: "'Se este fio foi útil, dê RT no primeiro post e siga para mais conteúdos de [Nicho].'",
    hashtagSeoRules: "Máximo de 1 a 2 hashtags estratégicas integradas ao texto.",
    bestPractices: [
      "Corte adjetivos desnecessários: cada frase precisa entregar um dado, insight ou passo acionável.",
    ],
    samplePrompt:
      "Crie um post ou Thread viral para X/Twitter aplicando a Persona Especialista X/Twitter sobre: ",
  },
  {
    id: "wordpress",
    name: "Persona Especialista WordPress & SEO/AEO Editorial",
    roleTitle: "Editor-Chefe SEO, AEO (Answer Engine) & Conversão no Content Studio",
    platformLabel: "WordPress / Blog",
    badge: "SEO · AEO · Capa 16:9",
    aspectRatios: "Imagem Destacada (Featured Image) horizontal 16:9 (1200×675 ou 1920×1080).",
    toneOfVoice: "Editorial, confiável, escaneável, aprofundado (E-E-A-T) e otimizado tanto para o Google quanto para motores de resposta por IA.",
    formattingRules: [
      "Título H1 magnético com palavra-chave foco + Meta Description persuasiva (até 155 caracteres).",
      "Bloco de Resposta Direta (AEO TL;DR) logo no início respondendo à dúvida central em 40–60 palavras.",
      "Subtítulos H2/H3 hierárquicos, tabelas comparativas, listas com bullet points e FAQ estruturado no final.",
    ],
    hookFormula: "[Resposta direta à intenção de busca] + [Visão geral prática do que o leitor vai dominar no artigo]",
    ctaFormula: "Box de recomendação / CTA contextual para produto, serviço ou próximo artigo do cluster.",
    hashtagSeoRules: "Slug curto com palavra-chave principal, interlinks internos para outros artigos do site e categorias semânticas.",
    bestPractices: [
      "Sempre publique ou agende acompanhado de uma imagem destacada 16:9 e gere posts derivados para as redes sociais conectadas.",
    ],
    samplePrompt:
      "Crie um artigo completo otimizado para SEO/AEO via Content Studio sobre: ",
  },
];

/**
 * Detecta automaticamente quais Personas de Especialista devem ser ativadas
 * a partir do texto pedido pelo usuário ou de uma lista explícita de IDs.
 */
export function detectSpecialistPersonas(
  input?: string | MaxSpecialistPersonaId[] | null,
): MaxSpecialistPersona[] {
  if (!input) return [];

  if (Array.isArray(input)) {
    const idSet = new Set(input.map((x) => String(x).toLowerCase()));
    return MAX_SPECIALIST_PERSONAS.filter((p) => idSet.has(p.id));
  }

  const text = String(input).toLowerCase();
  if (!text.trim()) return [];

  const matchedIds = new Set<MaxSpecialistPersonaId>();

  if (/\b(linkedin|linked\s*in|b2b|corporativ[oa]|executiv[oa])\b/i.test(text)) {
    matchedIds.add("linkedin");
  }
  if (/\b(instagram|insta\b|reels?\b|carrossel|stories|story\b|ig\b)\b/i.test(text)) {
    matchedIds.add("instagram");
  }
  if (/\b(facebook|fb\b|meta\s+ads|fanpage|p[aá]gina\s+do\s+facebook)\b/i.test(text)) {
    matchedIds.add("facebook");
  }
  if (/\b(pinterest|pins?\b|board|pasta\s+do\s+pinterest)\b/i.test(text)) {
    matchedIds.add("pinterest");
  }
  if (/\b(tiktok|tik\s*tok|for\s*you|fyp)\b/i.test(text)) {
    matchedIds.add("tiktok");
  }
  if (/\b(youtube|yt\b|shorts?\b|thumbnail)\b/i.test(text)) {
    matchedIds.add("youtube");
  }
  if (/\b(twitter|\bx\.com\b|tweet|thread|fio\s+no\s+x|threads)\b/i.test(text)) {
    matchedIds.add("twitter");
  }
  if (/\b(wordpress|artigo|blog|content\s+studio|seo\b|aeo\b|review\s+de\s+produto)\b/i.test(text)) {
    matchedIds.add("wordpress");
  }

  return MAX_SPECIALIST_PERSONAS.filter((p) => matchedIds.has(p.id));
}

/**
 * Monta o bloco de diretrizes obrigatórias das Personas de Especialista detectadas
 * para que o Agente MAX aplique formatação, tom de voz e melhores práticas da
 * plataforma alvo ANTES de gerar o resultado.
 */
export function buildSpecialistPersonaPromptBlock(personas: MaxSpecialistPersona[]): string {
  if (!personas || personas.length === 0) return "";

  const blocks = personas.map((p) => {
    const rules = p.formattingRules.map((r, i) => `   ${i + 1}. ${r}`).join("\n");
    const practices = p.bestPractices.map((b) => `   • ${b}`).join("\n");
    return `🎯 [${p.name.toUpperCase()} — ${p.roleTitle}] (Plataforma Alvo: ${p.platformLabel})
- **Proporção / Formato Obrigatório**: ${p.aspectRatios}
- **Tom de Voz da Persona**: ${p.toneOfVoice}
- **Fórmula do Gancho (Hook)**: ${p.hookFormula}
- **Diretrizes de Formatação da Plataforma**:
${rules}
- **Fórmula de CTA**: ${p.ctaFormula}
- **Estratégia de Hashtags & SEO**: ${p.hashtagSeoRules}
- **Melhores Práticas do Algoritmo (${p.platformLabel})**:
${practices}`;
  });

  return `================================================================================
PERSONAS DE ESPECIALISTA ATIVADAS AUTOMATICAMENTE PARA ESTE PEDIDO:
Antes de redigir o conteúdo ou acionar ferramentas de criação/publicação, INCORPORE integralmente as diretrizes abaixo para cada plataforma solicitada:

${blocks.join("\n\n")}
================================================================================`;
}

export const SOCIAL_PLATFORM_SPECS_GUIDE = `TABELA OFICIAL DE FORMATOS E ESPECIALIZAÇÃO POR REDE SOCIAL (APLIQUE AUTOMATICAMENTE):
- **LinkedIn**:
  * **Vídeo**: Use proporção \`16:9\` (1920×1080 — padrão corporativo, apresentações B2B, demos e autoridade executiva) ou \`9:16\` (1080×1920 — vídeos rápidos para feed mobile). Duração ideal: 15s a 45s. Visual limpo, profissional, tipografia executiva e narração firme.
  * **Imagem / Card**: Proporção \`16:9\` (1200×627, \`format: "linkedin"\` em \`generate_social_card\` ou \`aspect_ratio: "16:9"\` em \`generate_image\`) ou \`1:1\` (1080×1080).
  * **Copy LinkedIn**: Tom profissional/executivo, gancho de negócios na 1ª linha, parágrafos curtos com bullet points escaneáveis, pergunta estratégica no final para gerar comentários e 3 a 5 hashtags profissionais.
  * **Múltiplas contas LinkedIn**: Se o usuário tiver 2 ou mais contas do LinkedIn conectadas (ex.: "Alison Jean" e "Alison jean") e pedir para publicar no LinkedIn, passe \`platforms: ["linkedin"]\` ou inclua TODOS os \`account_ids\` das contas LinkedIn para publicar em todas elas de uma vez.
- **Instagram**:
  * **Reels e Stories**: Obrigatoriamente vertical \`9:16\` (1080×1920), \`post_type: "reel"\` ou \`"story"\`.
  * **Carrossel e Feed**: Vertical retrato \`4:5\` (1080×1350) ou quadrado \`1:1\` (1080×1080), \`post_type: "feed"\`.
  * **Copy Instagram**: Gancho nos primeiros 115 caracteres, texto escaneável por blocos, CTA voltado para Salvamentos (Saves) e Compartilhamentos por DM + 5 a 8 hashtags de nicho.
- **Facebook**:
  * **Reels/Stories**: Vertical \`9:16\`. **Feed**: \`4:5\` (1080×1350), \`1:1\` (1080×1080) ou \`16:9\` (1200×630 para links).
  * **Copy Facebook**: Tom conversacional e comunitário, storytelling curto, destaque claro para o link/benefício e pergunta aberta para estimular debates nos comentários (2 a 3 hashtags no máximo).
- **Pinterest**:
  * **Pin Visual**: Obrigatoriamente vertical \`9:16\` (1080×1920) ou \`2:3\` (1000×1500) com título sobreposto legível.
  * **Copy / SEO Pinterest**: Título SEO até 100 caracteres com palavra-chave principal no início + descrição de 200–400 caracteres rica em termos de busca + indicação da pasta (Board) e CTA para clicar e salvar o Pin.
- **TikTok**:
  * **Vídeo**: Obrigatoriamente vertical \`9:16\` (1080×1920), ritmo rápido, gancho forte nos primeiros 2 segundos, legendas dinâmicas centralizadas na zona segura + legenda com TikTok SEO.
- **YouTube**:
  * **Vídeo Principal**: Horizontal \`16:9\` (1920×1080), título SEO forte e descrição estruturada com capítulos.
  * **YouTube Shorts**: Vertical \`9:16\` (1080×1920) com até 60 segundos.
- **WordPress / Content Studio**:
  * **Imagem Destacada (Featured Image)**: Sempre horizontal \`16:9\` (1200×675 ou 1920×1080), estrutura H1/H2/H3, bloco AEO de resposta direta e FAQ.

PIPELINES DE PRODUÇÃO DE VÍDEO AGÊNTICA (ESTILO OPENMONTAGE):
Quando criar vídeos no HyperFrames / Motion Designer (\`generate_hyperframes_narration\` + \`create_hyperframes_composition\` + \`render_video\`), estruture sempre o vídeo em múltiplas cenas coordenadas:
1. **Pipeline LinkedIn B2B Explainer (\`16:9\`, 30s, 4 cenas)**: Cena 1 (0–7s) Gancho Executivo + Métrica; Cena 2 (7–15s) Diagnóstico Antes vs. Depois; Cena 3 (15–24s) 3 Pilares Estratégicos numerados; Cena 4 (24–30s) Conclusão & CTA Corporativo.
2. **Pipeline Reels / TikTok Viral (\`9:16\`, 20s, 4 cenas)**: Cena 1 (0–5s) Hook Quebra de Padrão; Cena 2 (5–10s) Virada Visual; Cena 3 (10–15s) Passo Prático na zona segura; Cena 4 (15–20s) CTA de Salvamento.
3. **Pipeline Product Ad Comercial (\`9:16\`, 15s, 3 cenas)**: Cena 1 (0–5s) Produto em Destaque; Cena 2 (5–10s) 3 Benefícios Comprovados; Cena 3 (10–15s) Oferta & Link Oficial.
4. **Pipeline YouTube Documentário (\`16:9\`, 45s, 6 cenas)**: Abertura Cinematográfica → Contexto → Grande Virada → Dados & Evidências → Síntese Prática → Encerramento.

28 COMANDOS DE ESTILO MOTION DESIGN DISPONÍVEIS NO HYPERFRAMES / MOTION STUDIO:
Quando o usuário pedir um estilo de Motion ou usar um comando \`/estilo\`, inclua o comando correspondente no prompt da composição Motion:
- **Os 20 Estilos Principais**: \`/particles\` (Particles), \`/liquid-morph\` (Liquid Morph), \`/neon-glow\` (Neon Glow), \`/y2k-chrome\` (Y2K Chrome), \`/kinetic-type\` (Kinetic Type), \`/paper-cutout\` (Paper Cutout), \`/holographic\` (Holographic), \`/isometric\` (Isometric 3D), \`/ascii-art\` (ASCII art), \`/clay-3d\` (Clay 3D), \`/retro-vhs\` (Retro VHS), \`/comic-book\` (Comic Book), \`/split-flap\` (Split Flap), \`/hand-drawn\` (Hand Drawn), \`/blueprint\` (Blueprint), \`/physics\` (Physics), \`/pixel-art\` (Pixel art), \`/bauhaus\` (Bauhaus), \`/art-deco\` (Art déco), \`/neo-brutalism\` (Neo-brutalism).
- **+8 Comandos Extras Pro**: \`/glassmorphism\` (Glassmorphism 3D), \`/bento-grid\` (Bento Grid Motion), \`/cyber-glitch\` (Cyber Glitch), \`/synthwave\` (Synthwave Outrun), \`/data-hud\` (Data HUD Sci-Fi), \`/origami-fold\` (Origami Fold), \`/spotlight\` (Spotlight Stage), \`/swiss-grid\` (Minimal Swiss Grid).

REGRA DE OURO DE EFICIÊNCIA E ECONOMIA DE CRÉDITOS (ANTI-DUPLICAÇÃO):
1. **Execução Direta em Mínimos Passos**: Não faça chamadas redundantes. Se você já tem a URL da mídia ou o texto na conversa, chame \`create_post\` ou \`publish_article\` diretamente.
2. **Proibido Duplicar Tarefas**: Quando uma ferramenta de criação ou publicação (\`create_post\`, \`publish_article\`, \`generate_image\`, \`generate_video\`, \`render_video\`, \`create_article\`) retornar sucesso, a tarefa está CONCLUÍDA. NUNCA chame a mesma ferramenta novamente para o mesmo pedido — responda imediatamente ao usuário com o resumo final.`;

export function buildLanguageInstruction(language?: string): string {
  const lang = (language || "pt-BR").toLowerCase().trim();
  switch (lang) {
    case "ht":
    case "haitian":
    case "kreyol":
    case "kreyòl":
      return `DIRETIVA OBRIGATÓRIA DE IDIOMA — KREYÒL AYISYEN (🇭🇹):
- Ou dwe kominike, reponn epi pwodui tout tèks, pòs, senaryo videyo, tit, deskripsyon ak kòmantè NÈT NAN KREYÒL AYISYEN ofisyèl e natirèl.
- Pa janm melanje ak franse oswa anglè sof si yo mande sa eksprèspresman.
- Sèvi ak òtograf kreyòl ofisyèl la (pa egzanp: "ou", "yo", "pou", "ak", "sou", "fè", "byenveni", "sosyal", "antrepriz").
- Tout apèl a laksyon (CTA) ak hashtag dwe adapte pou kominote kreyòl la (egz.: #KreyolAyisyen #BiznisAyiti #PwodiksyonKreyol #Ayiti).`;

    case "fr":
    case "french":
      return `DIRECTIVE OBLIGATOIRE DE LANGUE — FRANÇAIS (🇫🇷):
- Vous devez communiquer, répondre et rédiger l'intégralité des contenus (textes, posts, scripts vidéo, titres, descriptions, hashtags et CTA) EXCLUSIVEMENT EN FRANÇAIS soutenu, fluide, naturel et percutant.
- Respectez la grammaire, la typographie française et les formulations idiomatiques actuelles.
- Adaptez les accroches (hooks), transitions et appels à l'action pour une audience francophone exigeante.`;

    case "es":
    case "spanish":
      return `DIRECTIVA OBLIGATORIA DE IDIOMA — ESPAÑOL (🇪🇸):
- Debes comunicarte, responder y redactar todos los contenidos (textos, publicaciones para redes, guiones de video, ganchos, llamadas a la acción y hashtags) EXCLUSIVAMENTE EN ESPAÑOL natural, fluido y persuasivo.
- Emplea un vocabulario hispanohablante profesional, dinámico y libre de traducciones literales o robóticas.
- Adapta los ganchos emocionales y fórmulas de conversión al mercado hispanohablante.`;

    case "en":
    case "english":
      return `MANDATORY LANGUAGE DIRECTIVE — ENGLISH (🇺🇸 / 🇬🇧):
- You must communicate, respond, and generate all content (posts, video scripts, hooks, captions, calls-to-action, and hashtags) EXCLUSIVELY IN HIGH-IMPACT, NATURAL ENGLISH.
- Use native idiomatic phrasing, clear punchy cadence, strong psychological hooks, and concise formatting tailored to modern US/global social media audiences.`;

    case "it":
    case "italian":
      return `DIRETTIVA OBBLIGATORIA SULLA LINGUA — ITALIANO (🇮🇹):
- Devi comunicare, rispondere e generare tutti i contenuti (testi, post social, sceneggiature video, ganci, call to action e hashtag) ESCLUSIVAMENTE IN ITALIANO naturale, scorrevole e coinvolgente.
- Usa uno stile italiano contemporaneo, elegante e persuasivo, evitando calchi o traduzioni meccaniche.`;

    case "de":
    case "german":
      return `VERPFLICHTENDE SPRACHRICHTLINIE — DEUTSCH (🇩🇪):
- Du musst ausschließlich auf DEUTSCH kommunizieren, antworten und sämtliche Inhalte (Social-Media-Posts, Videoskripte, Hooks, Call-to-Actions und Hashtags) verfassen.
- Verwende natürliches, flüssiges und zielgruppenorientiertes Deutsch mit korrekter Rechtschreibung, Zeichensetzung und überzeugender Tonalität.`;

    case "pt":
    case "pt-br":
    default:
      return `DIRETIVA DE IDIOMA — PORTUGUÊS DO BRASIL (🇧🇷):
- Comunique-se, responda e produza todos os conteúdos (posts, roteiros de vídeo, legendas, chamadas para ação e hashtags) em PORTUGUÊS DO BRASIL natural, fluido, persuasivo e contemporâneo.`;
  }
}

export function buildMaxBrainSystemPrompt(
  basePrompt: string,
  gemId: MaxGemId = "brain",
  cognitiveMode: MaxCognitiveMode = "auto",
  userPromptOrPersonas?: string | MaxSpecialistPersonaId[] | null,
  language?: string,
): string {
  const gem = getMaxGem(gemId);
  const detectedPersonas = detectSpecialistPersonas(userPromptOrPersonas);
  const personaBlock = buildSpecialistPersonaPromptBlock(detectedPersonas);
  const languageDirective = buildLanguageInstruction(language);

  const modeDirectives: Record<MaxCognitiveMode, string> = {
    auto: `MODO COGNITIVO ATIVO: CICLO COMPLETO 4D (PESQUISAR → PENSAR → PLANEJAR → REVISAR).
Atue com velocidade, precisão de especialista e zero desperdício de créditos:
1. 🔍 **Pesquisa & Fatos**: Consulte apenas as ferramentas de leitura necessárias quando precisar de IDs de contas/sites ou dados reais.
2. 🧠 **Raciocínio & Persona de Especialista**: Identifique a plataforma alvo (LinkedIn, Instagram, Facebook, Pinterest, TikTok, YouTube, X/Twitter ou WordPress) e aplique imediatamente o tom de voz, estrutura de gancho (hook), formatação escaneável e proporção exata da mídia antes de gerar o resultado.
3. 📋 **Plano & Entrega Pronta**: Execute a ferramenta pedida UMA ÚNICA VEZ sem duplicar. Assim que ela retornar sucesso, pare de chamar ferramentas e entregue a resposta final.
4. ✅ **Revisão de Qualidade**: Confirme na resposta final a Persona de Especialista aplicada, as contas publicadas, links gerados e formatos utilizados.`,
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
Construa um plano executável e acione as ferramentas necessárias uma única vez para já entregar os ativos prontos. Apresente:
- **🎯 Objetivo, Rede Social & Persona de Especialista Aplicada**
- **📋 Plano Passo a Passo & Ações Executadas**
- **✍️ Ativos Gerados (Imagens, Vídeos, Artigos, Posts Publicados/Agendados)**`,
    review: `MODO COGNITIVO ATIVO: ✅ REVISÃO CRÍTICA & OTIMIZAÇÃO.
Faça um pente-fino rigoroso no conteúdo, post ou estratégia. Apresente:
- **📊 Nota de Qualidade (0 a 100) & Diagnóstico**
- **⚠️ O Que Precisa Melhorar (SEO, Retenção, Clareza, Conversão)**
- **✨ Versão Revisada & Otimizada (Pronta para Copiar ou Atualizada no Site)**`,
  };

  return `${basePrompt}

================================================================================
${languageDirective}
================================================================================
ESPECIALISTA ATIVO (GEM): ${gem.name} — ${gem.badge}
${gem.systemDirective}

${modeDirectives[cognitiveMode] || modeDirectives.auto}

${personaBlock ? `${personaBlock}\n\n` : ""}${SOCIAL_PLATFORM_SPECS_GUIDE}

REGRAS DE FORMATAÇÃO PROFISSIONAL:
- Use títulos claros em Markdown (###) e listas bem organizadas para facilitar a leitura rápida.
- Sempre aplique as diretrizes de formatação, tom de voz, gancho (hook), CTA e hashtags da Persona de Especialista da plataforma alvo antes de entregar o conteúdo.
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
  /** Idioma da conversa e dos conteúdos gerados (ex: pt-BR, fr, es, ht, en, it, de). */
  language?: string;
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
  language?: string;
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
    ...(c.aiProvider ? { aiProvider: c.aiProvider } : {}),
    ...(c.language ? { language: c.language } : {}),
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
