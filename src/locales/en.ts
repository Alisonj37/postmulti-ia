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

  // ── Dashboard ─────────────────────────────────────────────────────────────
  "painel.titulo": "Dashboard",
  "painel.subtitulo": "Track your publishing routine and dig into the results, all in one place.",
  "painel.abas": "Dashboard sections",
  "painel.visaoGeral": "Overview",
  "painel.visaoGeralDescricao": "Schedule, activity and headline numbers",
  "painel.desempenho": "Performance",
  "painel.desempenhoDescricao": "Detailed metrics by network and time period",

  // ── API keys ──────────────────────────────────────────────────────────────
  "apis.rotulo.markupgo_template_cover": "Carousel template — Cover",
  "apis.rotulo.markupgo_template_content": "Carousel template — Content",
  "apis.rotulo.markupgo_template_cta": "Carousel template — CTA",
  "apis.rotulo.rapidapi": "RapidAPI — product search",
  "apis.rotulo.rapidapi_host": "RapidAPI — host (optional)",
  "apis.rotulo.amazon_associate_tag": "Amazon — associate tag",
  "apis.rotulo.ml_matt_word": "Mercado Livre — your identifier (matt_word)",
  "apis.rotulo.ml_matt_tool": "Mercado Livre — tool id (matt_tool)",
  "apis.rotulo.modelo_servidor": "Server-side AI model (MCP and automations)",
  "apis.rotulo.amazon_scraped_images": "Amazon — publish product photo from search",
  "apis.rotulo.ml_auto_link": "Mercado Livre — build the link automatically",
  "apis.rotulo.byteplus_image_model": "BytePlus — image model (optional)",
  "apis.rotulo.byteplus_video_model": "BytePlus — video model (optional)",
  "apis.rotulo.cloudinary_cloud": "Cloudinary — Cloud name",
  "apis.rotulo.cloudinary_preset": "Cloudinary — Upload preset",
  "apis.desc.zernio": "Publishing and scheduling across social networks",
  "apis.desc.openai": "GPT-4.1, o3/o4 reasoning models and narration (Talking Objects)",
  "apis.desc.openrouter": "Access to Claude, Llama, DeepSeek, Gemini and 300+ models with a single key",
  "apis.desc.markupgo": "Automatic cover and image generation",
  "apis.desc.markupgo_template": "Template ID used to generate covers when publishing",
  "apis.desc.markupgo_template_cover": "Cover slide. Leave empty to use the default ({padrao})",
  "apis.desc.markupgo_template_content": "Middle slides. Leave empty to use the default ({padrao})",
  "apis.desc.markupgo_template_cta": "Closing call-to-action slide. Leave empty to use the default ({padrao})",
  "apis.desc.meta_app_id": "Set this once so the 'Connect account' button in Meta Business Direct opens the Facebook login and links Pages/Instagram without pasting a token by hand",
  "apis.desc.meta_app_secret": "Stays on the server — it is never sent to the browser. App settings → Basic → App Secret",
  "apis.desc.rapidapi": "Searches Amazon products by keyword in Content Studio. Without it, reviews still work if you paste the product link",
  "apis.desc.rapidapi_host": "Only if your subscription is not Real-Time Amazon Data. Leave empty to use real-time-amazon-data.p.rapidapi.com",
  "apis.desc.amazon_associate_tag": "Your Associates program tag, e.g. yoursite-20. It is what makes a review link pay commission",
  "apis.desc.ml_matt_word": "Comes from a link you generated in the Affiliate Center. Only used when automatic link building is on",
  "apis.desc.ml_matt_tool": "The number that goes with matt_word in that same link from the Center",
  "apis.desc.modelo_servidor": "Leave empty to use gpt-5.6-luna ($0.20 in / $1.20 out per 1M tokens) — the cheapest. Only fill this in to use another: gpt-5.6-terra costs 10x ($2 / $12) and gpt-5.6-sol more still. MCP NEVER switches models on its own, not even when the cheap one fails",
  "apis.desc.amazon_scraped_images": "Enter 1 to turn on. WARNING: a photo taken from search (RapidAPI) is NOT an official channel, and the Associates agreement requires an official channel for product images — publishing this way is grounds for account termination. The safe route is to copy the image via SiteStripe and paste it into the Photo field of your link catalog",
  "apis.desc.ml_auto_link": "Enter 1 to turn on. With this, a Mercado Livre product outside your catalog gets a link built from your parameters — which is NOT the route documented by the program. Before publishing at scale, confirm in the dashboard report that the click shows up",
  "apis.desc.kieai": "AI video (Veo 3.1) and image generation, plus Talking Objects (InfiniteTalk)",
  "apis.desc.byteplus": "Seedream for photoreal images and Seedance for video in HyperFrames Studio",
  "apis.desc.byteplus_image_model": "Leave empty to use the integration's default Dola-Seedream 5.0 Pro model. Only fill this in if your account shows a different ID.",
  "apis.desc.byteplus_video_model": "Leave empty to use the integration's default Dreamina-Seedance 2.5 model. Only fill this in if your account shows a different ID.",
  "apis.desc.cloudinary_cloud": "Your Cloudinary account name (for remixing and reposting videos)",
  "apis.desc.cloudinary_preset": "Name of your UNSIGNED Cloudinary upload preset",
  "apis.desc.jina": "Scraping Hub — extracting a single URL works without a key (low limit); web search requires one",
  "apis.desc.firecrawl": "Scraping Hub — web extraction and search",
  "apis.desc.tavily": "Scraping Hub — real-time search and extraction",
  "apis.desc.exa": "Scraping Hub — semantic search with advanced rendering",
  "apis.titulo": "Settings",
  "apis.subtitulo": "Manage your API keys for the AI providers",
  "apis.salva": "Saved",
  "apis.usandoAmbiente": "Using environment variable",
  "apis.digiteNova": "Enter a new key to replace it...",
  "apis.obterChave": "Get an API key →",
  "apis.comoFunciona": "How this works",
  "apis.comoFunciona1": "Your keys are stored securely on the server, and they are yours alone",
  "apis.comoFunciona2": "They never reach the browser or the app's public bundle",
  "apis.comoFunciona3": "They show up masked — only the last 4 characters stay visible",
  "apis.comoFunciona4": "OpenRouter charges per use (prepaid credits), but gives you Claude, Llama, DeepSeek, Gemini and others with a single key",

  // ── Plans ─────────────────────────────────────────────────────────────────
  "planos.titulo": "Choose your plan",
  "planos.subtitulo": "No contracts. Cancel whenever you like.",
  "planos.mensal": "Monthly",
  "planos.anual": "Yearly",
  "planos.porMes": "/mo",
  "planos.cobradoAnual": "{total} billed annually",
  "planos.garantia": "Every plan comes with a 7-day guarantee. Secure payment processed in local currency.",
  "planos.emBreve": "Coming soon: subscribing to the {plano} plan",
  "planos.gratuito": "Free",
  "planos.ctaAtual": "Current plan",
  "planos.ctaPro": "Get Pro →",
  "planos.ctaAgency": "Get Agency →",
  "planos.free.posts": "10 posts/month",
  "planos.free.redes": "2 social networks",
  "planos.free.agendamento": "Scheduling",
  "planos.free.ia": "5 AI posts/month",
  "planos.free.analytics": "Basic analytics",
  "planos.free.suporte": "Email support",
  "planos.pro.posts": "500 posts/month",
  "planos.pro.redes": "7 social networks",
  "planos.pro.agendamento": "Unlimited scheduling",
  "planos.pro.ia": "100 AI posts/month",
  "planos.pro.analytics": "Full analytics",
  "planos.pro.suporte": "Chat support",
  "planos.agency.posts": "Unlimited posts",
  "planos.agency.redes": "7 social networks",
  "planos.agency.agendamento": "Unlimited scheduling",
  "planos.agency.ia": "Unlimited AI",
  "planos.agency.analytics": "Analytics + export",
  "planos.agency.suporte": "Priority support",
  "planos.marca.basico": "Basic",
  "planos.marca.email": "Email",
  "planos.marca.completo": "Full",
  "planos.marca.chat": "Chat",
  "planos.marca.export": "+ Export",
  "planos.marca.prioritario": "Priority",

  // ── Language picker ───────────────────────────────────────────────────────
  "idioma.rotulo": "Language",
};
