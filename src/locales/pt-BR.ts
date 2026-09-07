// O dicionário em português — a FONTE DA VERDADE do aplicativo.
//
// POR QUE ESTE ARQUIVO MANDA NOS OUTROS:
//
// O tipo `Dicionario` sai daqui, e todo outro idioma é obrigado a satisfazê-lo.
// Isso transforma "esqueci de traduzir uma frase" — que numa lista solta só
// aparece quando um cliente estrangeiro abre a tela e vê português no meio do
// inglês — num erro de compilação no `npm run typecheck`, antes do deploy.
//
// A regra prática: chave nova entra AQUI primeiro; o TypeScript então cobra a
// tradução nos demais idiomas.
//
// Nomes de chave descrevem ONDE o texto aparece, não o que ele diz. Uma chave
// como `auth.botao.entrar` continua certa quando o texto muda; uma chave como
// `auth.entrar` obriga a renomear tudo quando a frase vira outra.

export const pt = {
  // ── Menu lateral ──────────────────────────────────────────────────────────
  "nav.secao.publicar": "Publicar",
  "nav.secao.conteudo": "Conteúdo",
  "nav.secao.video": "Vídeo",
  "nav.secao.automacao": "Automação",
  "nav.secao.conta": "Conta",
  "nav.secao.dono": "Dono",

  "nav.painel": "Painel",
  "nav.criarPost": "Criar Post",
  "nav.agenda": "Agenda da Semana",
  "nav.contentStudio": "Content Studio",
  "nav.scraping": "Central de Scraping",
  "nav.biblioteca": "Biblioteca de Mídia",
  "nav.designTools": "Design Tools",
  "nav.videoStudio": "Estúdio de Vídeo",
  "nav.editorVideo": "Editor de Vídeo",
  "nav.max": "MAX — Agente IA",
  "nav.automacoes": "Automações",
  "nav.comentarioDm": "Comentário vira DM",
  "nav.canais": "Canais",
  "nav.perfis": "Perfis",
  "nav.status": "Painel de Status",
  "nav.configuracoes": "Configurações",
  "nav.clientes": "Clientes",
  "nav.mcp": "Conectar por MCP",

  // ── Entrar e criar conta ──────────────────────────────────────────────────
  "auth.subtitulo.criar": "Crie sua conta para começar",
  "auth.subtitulo.entrar": "Entre na sua conta",
  "auth.subtitulo.dono": "Entrada do dono, com a senha do aplicativo",
  "auth.subtitulo.senha": "Entre com sua senha",
  "auth.subtitulo.aberto": "App aberto — nenhuma senha configurada",

  "auth.aba.entrar": "Entrar",
  "auth.aba.criar": "Criar conta",

  "auth.campo.nome": "Seu nome",
  "auth.campo.nomePlaceholder": "Como quer ser chamado",
  "auth.campo.email": "E-mail",
  "auth.campo.emailPlaceholder": "voce@seudominio.com",
  "auth.campo.senha": "Senha",

  "auth.botao.criar": "Criar conta →",
  "auth.botao.entrar": "Entrar →",

  "auth.rodape.criar": "Depois de criar a conta, o acesso é liberado quando o plano é confirmado.",
  "auth.rodape.dono":
    "A senha é a da variável APP_PASSWORD do Cloudflare. Esta entrada nunca é bloqueada por plano.",
  "auth.rodape.esqueceu": "Esqueceu a senha? Fale com o suporte — a troca é feita por lá.",
  "auth.rodape.senhaCloudflare": "A senha é definida na variável APP_PASSWORD do Cloudflare.",

  "auth.porta.entrar": "Sou o dono — entrar com a senha do aplicativo",
  "auth.porta.voltar": "Voltar para entrar na minha conta",

  "auth.erro.preenchaEmailSenha": "Preencha e-mail e senha",
  "auth.erro.digiteSenha": "Digite a senha",
  "auth.erro.naoEntrou": "Não foi possível entrar",
  "auth.erro.senhaIncorreta": "Senha incorreta",

  "auth.ok.contaCriada": "Conta criada! 🎉",
  "auth.ok.bemVindoDeVolta": "Bem-vindo de volta! 👋",
  "auth.ok.bemVindo": "Bem-vindo! 👋",

  // ── Tela de acesso bloqueado ──────────────────────────────────────────────
  //
  // O texto do motivo é escrito AQUI, e não copiado do servidor: o servidor
  // responde num idioma só, e esta é justamente a primeira tela que um cliente
  // novo vê. A nota do dono (quando existe) vem do servidor e aparece à parte,
  // porque foi ele quem escreveu — traduzir a frase de outra pessoa seria
  // inventar o que ela quis dizer.
  "bloqueio.aguardando.titulo": "Sua conta está quase pronta",
  "bloqueio.aguardando.texto":
    "Sua conta foi criada e está aguardando a liberação do acesso. Assim que o plano for confirmado, tudo é liberado.",
  "bloqueio.aguardando.ajuda":
    "Assim que o pagamento do plano for confirmado, o acesso é liberado e tudo aparece aqui.",

  "bloqueio.vencida.titulo": "Seu plano venceu",
  "bloqueio.vencida.texto": "Seu plano venceu. Renove para voltar a usar o PostMulti IA.",
  "bloqueio.vencida.ajuda": "Seus dados continuam guardados. Renovando, tudo volta exatamente como estava.",

  "bloqueio.suspensa.titulo": "Conta suspensa",
  "bloqueio.suspensa.texto": "Sua conta está suspensa. Fale com o suporte do PostMulti IA.",
  "bloqueio.suspensa.ajuda": "Fale com o suporte para entender e resolver.",

  "bloqueio.indisponivel.titulo": "Acesso indisponível",
  "bloqueio.ola": "Olá, {nome}.",
  "bloqueio.venceuEm": "Venceu em {data}.",
  "bloqueio.conferir": "Já paguei, conferir",
  "bloqueio.conferindo": "Conferindo...",
  "bloqueio.sair": "Sair",

  // ── Documentos legais (rodapé) ────────────────────────────────────────────
  "legal.sobre": "Sobre",
  "legal.faq": "FAQ",
  "legal.privacidade": "Privacidade",
  "legal.termos": "Termos",
  "legal.cookies": "Cookies",
  "legal.exclusao": "Exclusão de dados",
  "legal.contato": "Contato",

  // ── Menu da pessoa e barra superior ───────────────────────────────────────
  "menu.criarConta": "Criar minha conta",
  "menu.planos": "Planos & Cobrança",
  "menu.configuracoes": "Configurações",
  "menu.sair": "Sair",
  "menu.upgrade": "Upgrade para Pro",
  "menu.upgradeDescricao": "Posts ilimitados e IA avançada",
  "menu.verPlanos": "Ver planos",

  // ── Painel ────────────────────────────────────────────────────────────────
  "painel.titulo": "Painel",
  "painel.subtitulo": "Acompanhe sua rotina de publicação e aprofunde os resultados no mesmo lugar.",
  "painel.abas": "Seções do painel",
  "painel.visaoGeral": "Visão geral",
  "painel.visaoGeralDescricao": "Agenda, atividade e números principais",
  "painel.desempenho": "Desempenho",
  "painel.desempenhoDescricao": "Métricas detalhadas por rede e período",

  // ── Central de APIs ───────────────────────────────────────────────────────
  "apis.rotulo.markupgo_template_cover": "Template do carrossel — Capa",
  "apis.rotulo.markupgo_template_content": "Template do carrossel — Conteúdo",
  "apis.rotulo.markupgo_template_cta": "Template do carrossel — CTA",
  "apis.rotulo.rapidapi": "RapidAPI — busca de produto",
  "apis.rotulo.rapidapi_host": "RapidAPI — host (opcional)",
  "apis.rotulo.amazon_associate_tag": "Amazon — tag de associado",
  "apis.rotulo.ml_matt_word": "Mercado Livre — seu identificador (matt_word)",
  "apis.rotulo.ml_matt_tool": "Mercado Livre — id da ferramenta (matt_tool)",
  "apis.rotulo.modelo_servidor": "Modelo da IA no servidor (MCP e automações)",
  "apis.rotulo.amazon_scraped_images": "Amazon — publicar foto do produto vinda da busca",
  "apis.rotulo.ml_auto_link": "Mercado Livre — montar link automaticamente",
  "apis.rotulo.byteplus_image_model": "BytePlus — modelo de imagem (opcional)",
  "apis.rotulo.byteplus_video_model": "BytePlus — modelo de vídeo (opcional)",
  "apis.rotulo.cloudinary_cloud": "Cloudinary — Cloud name",
  "apis.rotulo.cloudinary_preset": "Cloudinary — Upload preset",
  "apis.desc.zernio": "Publicação e agendamento em redes sociais",
  "apis.desc.openai": "GPT-4.1, modelos de raciocínio o3/o4 e narração (Talking Objects)",
  "apis.desc.openrouter": "Acesso a Claude, Llama, DeepSeek, Gemini e +300 modelos com uma única chave",
  "apis.desc.markupgo": "Geração automática de capas e imagens",
  "apis.desc.markupgo_template": "ID do template para geração de capas ao publicar",
  "apis.desc.markupgo_template_cover": "Slide de capa. Em branco usa o padrão ({padrao})",
  "apis.desc.markupgo_template_content": "Slides do meio. Em branco usa o padrão ({padrao})",
  "apis.desc.markupgo_template_cta": "Slide final de chamada. Em branco usa o padrão ({padrao})",
  "apis.desc.meta_app_id": "Cadastre uma vez para o botão 'Conectar conta' do Meta Business Direto abrir o login do Facebook e ligar Páginas/Instagram sem colar token na mão",
  "apis.desc.meta_app_secret": "Fica só no servidor — nunca é enviado ao navegador. Configurações do app → Básico → Chave Secreta do App",
  "apis.desc.rapidapi": "Pesquisa produtos da Amazon por palavra no Content Studio. Sem ela, o review ainda funciona colando o link do produto",
  "apis.desc.rapidapi_host": "Só se a sua assinatura não for a Real-Time Amazon Data. Em branco usa real-time-amazon-data.p.rapidapi.com",
  "apis.desc.amazon_associate_tag": "Sua tag do programa de Associados, ex.: seusite-20. É ela que faz o link de review pagar comissão",
  "apis.desc.ml_matt_word": "Sai de um link que você gerou na Central de Afiliados. Só é usado quando a montagem automática estiver ligada",
  "apis.desc.ml_matt_tool": "O número que acompanha o matt_word no mesmo link da Central",
  "apis.desc.modelo_servidor": "Em branco usa gpt-5.6-luna ($0,20 entrada / $1,20 saída por 1M de tokens) — o mais barato. Só preencha para usar outro: gpt-5.6-terra custa 10x ($2 / $12) e gpt-5.6-sol mais ainda. O MCP NUNCA troca de modelo sozinho, nem quando o barato falha",
  "apis.desc.amazon_scraped_images": "Escreva 1 para ligar. ATENÇÃO: a foto vinda da busca (RapidAPI) NÃO é canal oficial, e o contrato de Associados exige canal oficial para imagem de produto — publicar assim é motivo de encerramento da conta. O caminho seguro é copiar a imagem pelo SiteStripe e colar no campo Foto do catálogo de links",
  "apis.desc.ml_auto_link": "Escreva 1 para ligar. Com isso, produto do ML fora do catálogo ganha link montado com os seus parâmetros — o que NÃO é o caminho documentado pelo programa. Antes de publicar em série, confirme no relatório do painel que o clique aparece",
  "apis.desc.kieai": "Geração de vídeo (Veo 3.1) e imagem com IA, e Talking Objects (InfiniteTalk)",
  "apis.desc.byteplus": "Seedream para imagens realistas e Seedance para vídeos no HyperFrames Studio",
  "apis.desc.byteplus_image_model": "Em branco usa o modelo Dola-Seedream 5.0 Pro padrão da integração. Preencha somente se sua conta mostrar outro ID.",
  "apis.desc.byteplus_video_model": "Em branco usa o modelo Dreamina-Seedance 2.5 padrão da integração. Preencha somente se sua conta mostrar outro ID.",
  "apis.desc.cloudinary_cloud": "Nome da sua conta Cloudinary (para remixar/republicar vídeos)",
  "apis.desc.cloudinary_preset": "Nome do upload preset UNSIGNED do Cloudinary",
  "apis.desc.jina": "Central de Scraping — extrair uma URL funciona sem chave (limite baixo); pesquisar na web exige chave",
  "apis.desc.firecrawl": "Central de Scraping — extração e busca na web",
  "apis.desc.tavily": "Central de Scraping — pesquisa e extração em tempo real",
  "apis.desc.exa": "Central de Scraping — busca semântica com renderização avançada",
  "apis.titulo": "Configurações",
  "apis.subtitulo": "Gerencie suas chaves de API para os provedores de IA",
  "apis.salva": "Salva",
  "apis.usandoAmbiente": "Usando variável de ambiente",
  "apis.digiteNova": "Digite nova chave para substituir...",
  "apis.obterChave": "Obter chave de API →",
  "apis.comoFunciona": "Como funciona",
  "apis.comoFunciona1": "As chaves ficam guardadas com segurança no servidor, e são só suas",
  "apis.comoFunciona2": "Elas nunca vão para o navegador nem para o pacote público do aplicativo",
  "apis.comoFunciona3": "Aparecem mascaradas — só os últimos 4 caracteres ficam visíveis",
  "apis.comoFunciona4": "O OpenRouter cobra por uso (créditos pré-pagos), mas dá acesso a Claude, Llama, DeepSeek, Gemini e outros com uma única chave",

  // ── Planos ────────────────────────────────────────────────────────────────
  "planos.titulo": "Escolha seu plano",
  "planos.subtitulo": "Sem contratos. Cancele quando quiser.",
  "planos.mensal": "Mensal",
  "planos.anual": "Anual",
  "planos.porMes": "/mês",
  "planos.cobradoAnual": "{total} cobrado anualmente",
  "planos.garantia": "Todos os planos incluem garantia de 7 dias. Pagamento seguro processado em moeda local.",
  "planos.emBreve": "Em breve: assinatura do plano {plano}",
  "planos.gratuito": "Gratuito",
  "planos.ctaAtual": "Plano atual",
  "planos.ctaPro": "Assinar Pro →",
  "planos.ctaAgency": "Assinar Agency →",
  "planos.free.posts": "10 posts/mês",
  "planos.free.redes": "2 redes sociais",
  "planos.free.agendamento": "Agendamento",
  "planos.free.ia": "5 posts IA/mês",
  "planos.free.analytics": "Analytics básico",
  "planos.free.suporte": "Suporte por email",
  "planos.pro.posts": "500 posts/mês",
  "planos.pro.redes": "7 redes sociais",
  "planos.pro.agendamento": "Agendamento ilimitado",
  "planos.pro.ia": "100 posts IA/mês",
  "planos.pro.analytics": "Analytics completo",
  "planos.pro.suporte": "Suporte por chat",
  "planos.agency.posts": "Posts ilimitados",
  "planos.agency.redes": "7 redes sociais",
  "planos.agency.agendamento": "Agendamento ilimitado",
  "planos.agency.ia": "IA ilimitada",
  "planos.agency.analytics": "Analytics + exportação",
  "planos.agency.suporte": "Suporte prioritário",
  "planos.marca.basico": "Básico",
  "planos.marca.email": "Email",
  "planos.marca.completo": "Completo",
  "planos.marca.chat": "Chat",
  "planos.marca.export": "+ Export",
  "planos.marca.prioritario": "Prioritário",

  // ── Movimento de camera ───────────────────────────────────────────────────
  "movimento.titulo": "Movimento de câmera",
  "movimento.still": "Sem movimento",
  "movimento.zoomIn": "Zoom in",
  "movimento.zoomOut": "Zoom out",
  "movimento.panLeft": "Pan à esquerda",
  "movimento.panRight": "Pan à direita",
  "movimento.panUp": "Pan para cima",
  "movimento.panDown": "Pan para baixo",
  "movimento.pushIn": "Aproximação (push-in)",
  "movimento.pullOut": "Afastamento (pull-out)",
  "movimento.kenBurns": "Ken Burns",
  "movimento.zoomPan": "Zoom + pan",
  "movimento.parallax": "Parallax",
  "movimento.drift": "Deriva suave",
  "movimento.handheld": "Câmera na mão",
  "movimento.shake": "Trepidação leve",
  "movimento.productFocus": "Foco no produto",
  "movimento.productSpin": "Giro do produto",
  "movimento.cinematicoAleatorio": "Cinematográfico (varia por cena)",

  // ── Direcao de cena (Cinema Controls) ─────────────────────────────────────
  "cinema.titulo": "Direção de cena",
  "cinema.ajuda": "Estes controles viram texto no prompt do modelo. Não custam crédito por si só — mudam o que o modelo entrega.",
  "cinema.nenhum": "Deixar a cargo do modelo",
  "cinema.grupo.plano": "Tipo de plano",
  "cinema.grupo.angulo": "Ângulo",
  "cinema.grupo.lente": "Lente",
  "cinema.grupo.abertura": "Abertura",
  "cinema.grupo.profundidade": "Profundidade de campo",
  "cinema.grupo.camera": "Movimento da câmera",
  "cinema.plano.extremeCloseup": "Primeiríssimo plano",
  "cinema.plano.closeup": "Primeiro plano",
  "cinema.plano.mediumCloseup": "Plano médio fechado",
  "cinema.plano.medium": "Plano médio",
  "cinema.plano.full": "Plano inteiro",
  "cinema.plano.wide": "Plano aberto",
  "cinema.plano.establishing": "Plano de apresentação",
  "cinema.plano.overShoulder": "Por cima do ombro",
  "cinema.plano.pov": "Ponto de vista",
  "cinema.angulo.eyeLevel": "Na altura dos olhos",
  "cinema.angulo.low": "Contra-plongée (de baixo)",
  "cinema.angulo.high": "Plongée (de cima)",
  "cinema.angulo.dutch": "Inclinado (dutch)",
  "cinema.angulo.aerial": "Aéreo",
  "cinema.lente.24": "24mm — grande angular",
  "cinema.lente.35": "35mm — natural",
  "cinema.lente.50": "50mm — olho humano",
  "cinema.lente.85": "85mm — retrato",
  "cinema.lente.135": "135mm — teleobjetiva",
  "cinema.abertura.f14": "f/1.4 — fundo bem borrado",
  "cinema.abertura.f18": "f/1.8 — fundo borrado",
  "cinema.abertura.f28": "f/2.8 — fundo suave",
  "cinema.abertura.f56": "f/5.6 — fundo nítido",
  "cinema.profundidade.shallow": "Rasa (fundo desfocado)",
  "cinema.profundidade.deep": "Profunda (tudo em foco)",
  "cinema.camera.static": "Câmera parada",
  "cinema.camera.dollyIn": "Aproximando (dolly in)",
  "cinema.camera.dollyOut": "Afastando (dolly out)",
  "cinema.camera.tracking": "Acompanhando",
  "cinema.camera.orbit": "Em órbita",
  "cinema.camera.crane": "Grua",
  "cinema.camera.handheld": "Câmera na mão",

  // ── Continuidade entre cenas ──────────────────────────────────────────────
  "continuidade.titulo": "Continuidade entre cenas",
  "continuidade.ajuda": "Cadastre quem e o que precisa continuar igual. A mesma descrição entra em todas as cenas — é a repetição que faz o personagem não mudar de rosto.",
  "continuidade.vazio": "Nada cadastrado. Sem isto, cada cena gera uma pessoa diferente.",
  "continuidade.adicionar": "Adicionar",
  "continuidade.remover": "Remover",
  "continuidade.nome": "Nome (só para você)",
  "continuidade.descricao": "Descrição que vai para o modelo (em inglês)",
  "continuidade.descricaoDica": "Ex.: a woman in her 30s with short dark hair and a red leather jacket",
  "continuidade.semDescricao": "{quantos} sem descrição — não entram em prompt nenhum.",
  "continuidade.tipo.personagem": "Personagem",
  "continuidade.tipo.cenario": "Cenário",
  "continuidade.tipo.objeto": "Objeto",
  "continuidade.tipo.estilo": "Estilo visual",
  "continuidade.travas": "Travar",
  "continuidade.trava.rosto": "Rosto",
  "continuidade.trava.roupa": "Roupa",
  "continuidade.trava.cenario": "Cenário",
  "continuidade.trava.objetos": "Objetos",
  "continuidade.trava.estilo": "Estilo",
  "continuidade.trava.iluminacao": "Iluminação",
  "continuidade.nota": "Regra fixa para todas as cenas (opcional)",
  "continuidade.notaDica": "Ex.: no people in the background",

  // ── Storyboard ────────────────────────────────────────────────────────────
  "storyboard.nenhumaAprovada": "Nenhuma cena aprovada. Aprove ao menos uma antes de gerar.",
  "storyboard.aprovada": "Aprovada — vai ser gerada",
  "storyboard.recusada": "Recusada — não vai ser gerada",
  "storyboard.resumo": "{aGerar} de {total} cenas vão ser geradas.",
  "storyboard.nadaAGerar": "Nada a gerar: as cenas aprovadas já têm imagem.",

  // ── Estimativa de gasto ───────────────────────────────────────────────────
  "gasto.previsao": "≈ {valor} com a sua chave de API.",
  "gasto.piso": "Ao menos {valor} com a sua chave de API — há modelo sem preço na tabela.",
  "gasto.conferido": "Preços de referência conferidos em {quando}; o provedor pode ter mudado desde então.",

  "cenas.imagem": "Imagens",
  "cenas.video": "Vídeos",

  // ── HyperFrames Studio ────────────────────────────────────────────────────
  "hf.desligado": "HyperFrames Studio está desligado",
  "hf.passo1": "1. Monte seu vídeo",
  "hf.passo3": "3. Áudio",
  "hf.passo4": "4. Renderize seu vídeo",
  "hf.duracao": "Duração",
  "hf.modeloVideo": "Modelo de vídeo",
  "hf.avancados": "Ajustes avançados",
  "hf.avancadosDescricao": "Template, marca, mídia, transições e legendas.",
  "hf.transicao": "Transição",
  "hf.titulo": "Título",
  "hf.subtitulo": "Subtítulo",
  "hf.cta": "Chamada para ação",
  "hf.tipoMidia": "Tipo de mídia",
  "hf.video": "Vídeo",
  "hf.midiaPrincipal": "Mídia principal (URL)",
  "hf.audioDescricao": "Narração, música e legendas sincronizadas.",
  "hf.narracao": "Narração (URL)",
  "hf.musica": "Música (URL)",
  "hf.previaAoVivo": "Prévia ao vivo",
  "hf.previaDescricao": "A composição que será renderizada.",
  "hf.comecaAqui": "Seu vídeo começa aqui",
  "hf.comecaAquiDescricao": "Descreva o roteiro e escolha Seedream para imagens ou Seedance para vídeos realistas.",
  "hf.salvoNaBiblioteca": "Salvo na Biblioteca de Mídia, na pasta",
  "hf.verificacao": "Verificação automática (ffprobe)",
  "hf.nadaSalvo": "Nenhum vídeo foi salvo. Você pode ajustar as cenas e renderizar novamente.",
  "hf.roteiroPlaceholder": "O roteiro gerado aparecerá aqui. Você também pode escrever ou editar manualmente.",
  "hf.buscaFoto": "Busca temática da foto",
  "hf.urlDaCena": "URL da mídia desta cena",
  "hf.previa": "Prévia",
  "hf.erro.roteiroAntesNarracao": "Escreva o roteiro antes de gerar a narração.",
  "hf.erro.cenas": "Não foi possível preparar as cenas.",
  "hf.erro.roteiroPrimeiro": "Escreva o roteiro ou tema do vídeo primeiro.",
  "hf.cancelada": "Renderização cancelada.",
  "hf.jaEmAndamento": "Este vídeo já está sendo gerado — acompanhando o que já estava em andamento.",

  // ── Painel, Analytics, Video Studio e Design ──────────────────────────────
  "painel.conexoesDiretas": "conexões diretas",
  "painel.semDesempenho": "Sem dados de desempenho ainda. Publique posts para começar a ver números aqui.",
  "painel.proximosAgendamentos": "Próximos Agendamentos",
  "painel.conecteParaVer": "Conecte suas redes sociais em Contas para ver seus dados reais de impressões, engajamento e posts aqui.",
  "painel.impressoes": "Impressões",
  "analytics.subtitulo": "Métricas de desempenho por rede social",
  "analytics.zeros": "Os zeros abaixo significam \u0022sem dados\u0022, não \u0022sem desempenho\u0022",
  "analytics.conteudo": "Conteúdo",
  "analytics.vazio": "Conecte uma rede social e publique seu primeiro post para ver métricas de desempenho aqui.",
  "videoStudio.automatico": "Vídeo automático",
  "videoStudio.veo": "Veo, Seedance e fotos de referência",
  "videoStudio.lipsync": "Narração e lip-sync com InfiniteTalk",
  "design.wireframes": "Crie wireframes e protótipos das telas da PostMulti IA. Alternativa gratuita ao Figma sem limite de arquivos.",
  "design.landing": "Crie a landing page da PostMulti IA com animações profissionais. Publica o site direto, sem código.",

  "design.canva": "Crie posts, banners e thumbnails para divulgar a PostMulti IA nas redes sociais.",

  // ── Seletor de idioma ─────────────────────────────────────────────────────
  "idioma.rotulo": "Idioma",
} as const;

/**
 * O contrato que todo idioma precisa cumprir.
 *
 * `Record<keyof typeof pt, string>` é o que faz o compilador cobrar: falta uma
 * chave, erro; sobra uma chave que não existe em português, erro também — e
 * essa segunda parte importa tanto quanto a primeira, porque uma chave órfã é
 * tradução que ninguém nunca vai ver na tela.
 */
export type Dicionario = Record<keyof typeof pt, string>;

/** O nome de cada texto do aplicativo. Só isto é aceito por `t()`. */
export type ChaveDeTexto = keyof typeof pt;
