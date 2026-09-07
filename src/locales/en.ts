// The English dictionary.
//
// Typed against `Dicionario`, which comes from the Portuguese file: a missing
// key fails `npm run typecheck` instead of showing a stray Portuguese sentence
// to a customer who does not read it.
//
// These are translations, not transliterations. Where a literal rendering would
// sound odd in English, the sentence was rewritten to say the same thing the way
// a native speaker would — which is the whole point of shipping in English at
// all. Product names (PostMulti IA, Content Studio, MAX, MCP) stay as they are.

import type { Dicionario } from "./pt-BR";

export const en: Dicionario = {
  // ── Sidebar ───────────────────────────────────────────────────────────────
  "nav.secao.publicar": "Publish",
  "nav.secao.conteudo": "Content",
  "nav.secao.video": "Video",
  "nav.secao.automacao": "Automation",
  "nav.secao.conta": "Account",
  "nav.secao.dono": "Owner",

  "nav.painel": "Dashboard",
  "nav.criarPost": "New Post",
  "nav.agenda": "Weekly Planner",
  "nav.contentStudio": "Content Studio",
  "nav.scraping": "Scraping Hub",
  "nav.biblioteca": "Media Library",
  "nav.designTools": "Design Tools",
  "nav.videoStudio": "Video Studio",
  "nav.editorVideo": "Video Editor",
  "nav.max": "MAX — AI Agent",
  "nav.automacoes": "Automations",
  "nav.comentarioDm": "Comment to DM",
  "nav.canais": "Channels",
  "nav.perfis": "Profiles",
  "nav.status": "Status",
  "nav.configuracoes": "Settings",
  "nav.clientes": "Customers",
  "nav.mcp": "Connect via MCP",

  // ── Sign in and sign up ───────────────────────────────────────────────────
  "auth.subtitulo.criar": "Create your account to get started",
  "auth.subtitulo.entrar": "Sign in to your account",
  "auth.subtitulo.dono": "Owner sign-in, using the app password",
  "auth.subtitulo.senha": "Sign in with your password",
  "auth.subtitulo.aberto": "App is open — no password configured",

  "auth.aba.entrar": "Sign in",
  "auth.aba.criar": "Sign up",

  "auth.campo.nome": "Your name",
  "auth.campo.nomePlaceholder": "What should we call you",
  "auth.campo.email": "Email",
  "auth.campo.emailPlaceholder": "you@yourdomain.com",
  "auth.campo.senha": "Password",

  "auth.botao.criar": "Create account →",
  "auth.botao.entrar": "Sign in →",

  "auth.rodape.criar": "Once your account is created, access opens as soon as your plan is confirmed.",
  "auth.rodape.dono":
    "This is the APP_PASSWORD variable from Cloudflare. This sign-in is never blocked by a plan.",
  "auth.rodape.esqueceu": "Forgot your password? Contact support — they can reset it for you.",
  "auth.rodape.senhaCloudflare": "The password is set in the APP_PASSWORD variable on Cloudflare.",

  "auth.porta.entrar": "I'm the owner — sign in with the app password",
  "auth.porta.voltar": "Back to signing in to my account",

  "auth.erro.preenchaEmailSenha": "Enter your email and password",
  "auth.erro.digiteSenha": "Enter your password",
  "auth.erro.naoEntrou": "Could not sign you in",
  "auth.erro.senhaIncorreta": "Wrong password",

  "auth.ok.contaCriada": "Account created! 🎉",
  "auth.ok.bemVindoDeVolta": "Welcome back! 👋",
  "auth.ok.bemVindo": "Welcome! 👋",

  // ── Access blocked ────────────────────────────────────────────────────────
  "bloqueio.aguardando.titulo": "Your account is almost ready",
  "bloqueio.aguardando.texto":
    "Your account has been created and is waiting for access to be granted. Everything opens as soon as your plan is confirmed.",
  "bloqueio.aguardando.ajuda": "As soon as your payment clears, access opens and everything shows up here.",

  "bloqueio.vencida.titulo": "Your plan has expired",
  "bloqueio.vencida.texto": "Your plan has expired. Renew it to start using PostMulti IA again.",
  "bloqueio.vencida.ajuda": "Your data is still here. Renew and everything comes back exactly as you left it.",

  "bloqueio.suspensa.titulo": "Account suspended",
  "bloqueio.suspensa.texto": "Your account is suspended. Please contact PostMulti IA support.",
  "bloqueio.suspensa.ajuda": "Contact support to find out why and sort it out.",

  "bloqueio.indisponivel.titulo": "Access unavailable",
  "bloqueio.ola": "Hi {nome},",
  "bloqueio.venceuEm": "Expired on {data}.",
  "bloqueio.conferir": "I've paid — check again",
  "bloqueio.conferindo": "Checking...",
  "bloqueio.sair": "Sign out",

  // ── Legal pages (footer) ──────────────────────────────────────────────────
  "legal.sobre": "About",
  "legal.faq": "FAQ",
  "legal.privacidade": "Privacy",
  "legal.termos": "Terms",
  "legal.cookies": "Cookies",
  "legal.exclusao": "Data deletion",
  "legal.contato": "Contact",

  // ── User menu and top bar ─────────────────────────────────────────────────
  "menu.criarConta": "Create my account",
  "menu.planos": "Plans & Billing",
  "menu.configuracoes": "Settings",
  "menu.sair": "Sign out",
  "menu.upgrade": "Upgrade to Pro",
  "menu.upgradeDescricao": "Unlimited posts and advanced AI",
  "menu.verPlanos": "See plans",

  // ── Language picker ───────────────────────────────────────────────────────
  "idioma.rotulo": "Language",
};
