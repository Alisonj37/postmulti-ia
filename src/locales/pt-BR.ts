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
