import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Zap, Menu, X, ArrowRight, Check, Sparkles, Layers, BarChart3, Users2,
  Video, Film, Subtitles, Repeat2, ScanSearch, MessageSquareReply, Bot,
  Palette, Activity, Shield, Gauge, Plug,
} from "lucide-react";
import { LEGAL } from "@/config/legal";
import AppDemo from "@/components/landing/AppDemo";
import ScreensCarousel from "@/components/landing/ScreensCarousel";
import PlatformMarquee from "@/components/landing/PlatformMarquee";
import { BRANDS, brandTextStyle } from "@/components/landing/brands";
import "@/styles/landing.css";

/**
 * Página pública de entrada. É o que um visitante vê antes de qualquer login.
 *
 * Duas regras que orientaram o texto todo:
 *
 * 1. Nada de prova social inventada. Sem depoimentos fictícios, sem "milhares
 *    de clientes", sem logos de empresas que não usam o produto. Um número
 *    falso numa landing é a primeira coisa que destrói a confiança de quem
 *    realmente avalia a ferramenta — e é fácil de checar.
 * 2. Cada recurso listado existe de fato no aplicativo. A página funciona como
 *    índice do que está lá dentro, não como promessa do que virá.
 */

const NAV = [
  { href: "#recursos", label: "Recursos" },
  { href: "#como-funciona", label: "Como funciona" },
  { href: "#redes", label: "Redes" },
  { href: "#integracao", label: "Integração IA" },
];

/**
 * Assistentes que já conversam com o aplicativo.
 *
 * A conexão é feita pelo servidor MCP que o próprio aplicativo expõe — ou seja,
 * não é uma integração escrita para cada um desses produtos separadamente:
 * qualquer cliente que fale MCP se conecta na mesma porta. Por isso a lista
 * termina em "qualquer cliente MCP", que não é enfeite e sim o que de fato
 * acontece.
 */
const ASSISTANTS = [
  { name: "Claude.ai", color: "#D97757", note: "conector MCP no chat" },
  { name: "Claude Code", color: "#D97757", note: "no terminal e no editor" },
  { name: "ChatGPT", color: "#10A37F", note: "conector MCP" },
  { name: "Codex", color: "#10A37F", note: "no fluxo de desenvolvimento" },
  { name: "Qualquer cliente MCP", color: "#00C8FF", note: "mesmo protocolo aberto" },
];

const PILLARS = [
  {
    icon: Sparkles,
    title: "Criar",
    text: "Texto, imagem, vídeo, narração e legenda gerados por IA dentro da própria ferramenta.",
  },
  {
    icon: Layers,
    title: "Publicar",
    text: "Seis redes a partir de um único editor — agora ou agendado, com o formato certo para cada uma.",
  },
  {
    icon: BarChart3,
    title: "Medir",
    text: "Métricas lidas direto das APIs das redes: seguidores, alcance, curtidas e comentários por post.",
  },
  {
    icon: Users2,
    title: "Organizar",
    text: "Cada cliente ou marca em seu próprio perfil, com as contas separadas e um seletor global.",
  },
];

const FEATURE_GROUPS = [
  {
    title: "Criação de conteúdo",
    features: [
      { icon: Sparkles, name: "Criar Post", desc: "Editor único com texto otimizado por rede, hashtags automáticas e artigo SEO/GEO." },
      { icon: Bot, name: "MAX — Agente IA", desc: "Assistente que escreve, sugere pauta e ajuda a montar a estratégia de conteúdo." },
      { icon: Palette, name: "Design Tools", desc: "Carrosséis, capas e artes prontas para publicar, montadas a partir do seu texto." },
    ],
  },
  {
    title: "Vídeo",
    features: [
      { icon: Film, name: "Vídeo com IA", desc: "Geração de vídeo a partir de um prompt ou de uma imagem de referência." },
      { icon: Video, name: "Talking Objects", desc: "Personagem ou produto que fala, combinando imagem e narração com lip-sync." },
      { icon: Subtitles, name: "Legendar Vídeo", desc: "Transcrição automática e legenda queimada no vídeo — essencial para Reels, Shorts e TikTok." },
      { icon: Repeat2, name: "Republicar Vídeo", desc: "Recorta, espelha e ajusta um vídeo existente para publicar de novo sem repetir o arquivo." },
    ],
  },
  {
    title: "Publicação e alcance",
    features: [
      { icon: Layers, name: "Publicar Direto", desc: "Uma publicação disparada para várias contas ao mesmo tempo." },
      { icon: Plug, name: "Conexões diretas", desc: "Meta Business, YouTube e LinkedIn ligados às APIs oficiais, sem intermediário." },
      { icon: ScanSearch, name: "Central de Scraping", desc: "Pesquisa na web e extração de páginas para virar pauta e conteúdo original." },
    ],
  },
  {
    title: "Automação e controle",
    features: [
      { icon: MessageSquareReply, name: "Comentário vira DM", desc: "Palavra-chave num comentário dispara mensagem direta automática, com atraso configurável." },
      { icon: Zap, name: "Automações", desc: "Repost automático ao publicar e integrações via webhook com outras ferramentas." },
      { icon: BarChart3, name: "Analytics", desc: "Desempenho por rede, por conta e por post, com histórico e comparação de período." },
      { icon: Activity, name: "Painel de Status", desc: "Saúde de cada integração e registro de falhas, para saber na hora se algo parou." },
    ],
  },
];

const STEPS = [
  { n: "01", title: "Conecte suas contas", text: "Instagram, Facebook, TikTok, YouTube, LinkedIn e Pinterest. As três principais têm também conexão direta pela API oficial." },
  { n: "02", title: "Organize por perfil", text: "Um perfil por cliente ou marca. O seletor no topo troca o contexto do aplicativo inteiro de uma vez." },
  { n: "03", title: "Crie com IA", text: "Descreva a ideia e a ferramenta gera o texto, a imagem, o vídeo e a legenda — tudo revisável antes de sair." },
  { n: "04", title: "Publique e acompanhe", text: "Dispare para todas as redes de uma vez, ou agende. Depois acompanhe o desempenho real de cada post." },
];

const DIFFERENTIALS = [
  { icon: Gauge, title: "Geração de imagem gratuita", text: "Cota diária inclusa, sem cadastrar cartão nem chave de API. Três modelos disponíveis, do mais rápido ao de maior qualidade." },
  { icon: Shield, title: "Seus dados continuam seus", text: "Nada é vendido, nada vira perfil de publicidade e nada alimenta treinamento de modelos. Os tokens ficam no servidor, nunca no navegador." },
  { icon: Users2, title: "Feito para atender vários clientes", text: "Perfis separados evitam o erro mais caro de quem trabalha com agência: publicar no lugar errado." },
];

function Header() {
  const [open, setOpen] = useState(false);
  return (
    <header
      className="sticky top-0 z-50 border-b backdrop-blur-xl"
      style={{ background: "rgba(8,11,18,0.8)", borderColor: "var(--border-subtle)" }}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center gap-6">
        <Link to="/" className="flex items-center gap-2 shrink-0">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
          >
            <Zap className="w-4 h-4 text-white" />
          </div>
          <span className="text-[17px] font-bold tracking-tight" style={{ fontFamily: "var(--font-display)" }}>
            {LEGAL.appName}
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-6 flex-1">
          {NAV.map((l) => (
            <a key={l.href} href={l.href} className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition">
              {l.label}
            </a>
          ))}
          <Link to="/faq" className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition">
            FAQ
          </Link>
          <Link to="/sobre" className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition">
            Sobre
          </Link>
        </nav>

        <div className="flex-1 md:hidden" />

        <Link
          to="/login"
          className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white transition hover:opacity-90 shrink-0"
          style={{ background: "var(--gradient-accent)" }}
        >
          Entrar <ArrowRight className="w-3.5 h-3.5" />
        </Link>

        <button className="md:hidden p-2 -mr-2" onClick={() => setOpen((v) => !v)} aria-label="Menu">
          {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {open && (
        <nav className="md:hidden border-t px-4 py-3 space-y-1" style={{ borderColor: "var(--border-subtle)" }}>
          {NAV.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="block py-2 text-sm text-[var(--text-secondary)]">
              {l.label}
            </a>
          ))}
          <Link to="/faq" className="block py-2 text-sm text-[var(--text-secondary)]">FAQ</Link>
          <Link to="/sobre" className="block py-2 text-sm text-[var(--text-secondary)]">Sobre</Link>
          <Link
            to="/login"
            className="mt-2 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-semibold text-white"
            style={{ background: "var(--gradient-accent)" }}
          >
            Entrar <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </nav>
      )}
    </header>
  );
}

const FOOTER_LINKS = [
  { to: "/sobre", label: "Sobre nós" },
  { to: "/faq", label: "Perguntas frequentes" },
  { to: "/contato", label: "Contato" },
  { to: "/privacidade", label: "Política de Privacidade" },
  { to: "/termos", label: "Termos de Uso" },
  { to: "/cookies", label: "Política de Cookies" },
  { to: "/exclusao-de-dados", label: "Exclusão de Dados" },
];

function Footer() {
  return (
    <footer className="border-t" style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
        <div className="flex flex-col md:flex-row gap-10 md:gap-16">
          <div className="md:max-w-xs">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "var(--gradient-accent)" }}>
                <Zap className="w-4 h-4 text-white" />
              </div>
              <span className="text-[17px] font-bold" style={{ fontFamily: "var(--font-display)" }}>
                {LEGAL.appName}
              </span>
            </div>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Crie, publique e acompanhe o conteúdo de todas as suas redes sociais em um só lugar.
            </p>
          </div>

          <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-8">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)] mb-3">Produto</h3>
              <ul className="space-y-2">
                <li><a href="#recursos" className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">Recursos</a></li>
                <li><a href="#como-funciona" className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">Como funciona</a></li>
                <li><a href="#redes" className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">Redes suportadas</a></li>
                <li><Link to="/login" className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">Entrar</Link></li>
              </ul>
            </div>
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)] mb-3">Empresa</h3>
              <ul className="space-y-2">
                {FOOTER_LINKS.slice(0, 3).map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)] mb-3">Legal</h3>
              <ul className="space-y-2">
                {FOOTER_LINKS.slice(3).map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between" style={{ borderColor: "var(--border-subtle)" }}>
          <p className="text-xs text-[var(--text-muted)]">
            © {new Date().getFullYear()} {LEGAL.legalEntity}
            {LEGAL.taxId && ` · ${LEGAL.taxId}`} · Todos os direitos reservados.
          </p>
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-xs text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition">
            {LEGAL.contactEmail}
          </a>
        </div>
      </div>
    </footer>
  );
}

export default function Landing() {
  return (
    <div className="min-h-screen" style={{ background: "var(--bg-base)" }}>
      <Header />

      {/* ---------------------------------------------------------- Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none" style={{ background: "var(--gradient-glow)" }} />
        <div className="hero-orb absolute -top-32 left-1/2 -translate-x-1/2 w-[680px] h-[680px] rounded-full pointer-events-none"
          style={{ background: "radial-gradient(circle, rgba(123,97,255,0.16) 0%, transparent 65%)" }} />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-16 pb-16 sm:pt-24 sm:pb-20 grid lg:grid-cols-[1.25fr_1fr] gap-12 lg:gap-14 items-center">
         <div className="text-center lg:text-left rise">
          <span
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium mb-6"
            style={{ background: "var(--accent-glow)", color: "var(--accent-primary)", border: "1px solid var(--border-accent)" }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Conteúdo com IA, publicação e métricas no mesmo lugar
          </span>

          <h1
            className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-[var(--text-primary)]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            <span style={{ color: "#00C8FF" }}>Crie</span>,{" "}
            <span style={{ color: "#7B61FF" }}>publique</span> e{" "}
            <span style={{ color: "#00E5A0" }}>meça</span>{" "}
            todas as suas redes
            <br />
            <span
              style={{
                background: "var(--gradient-accent)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
              }}
            >
              em um só lugar
            </span>
          </h1>

          <p className="mt-6 text-lg text-[var(--text-secondary)] max-w-xl mx-auto lg:mx-0 leading-relaxed">
            Escreva com <span className="text-[var(--accent-primary)] font-medium">inteligência artificial</span>,
            gere <span style={{ color: "#7B61FF" }} className="font-medium">imagem e vídeo</span>, legende,
            publique em <span style={{ color: "#00E5A0" }} className="font-medium">seis redes</span> de uma vez
            e acompanhe o desempenho real de cada post — sem pular entre cinco ferramentas diferentes.
          </p>

          <div className="mt-9 flex flex-col sm:flex-row gap-3 justify-center lg:justify-start">
            <Link
              to="/login"
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl font-semibold text-white transition hover:opacity-90"
              style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
            >
              Acessar a plataforma <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="#recursos"
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl font-semibold border transition hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              Ver todos os recursos
            </a>
          </div>

          <div className="mt-8 flex flex-wrap justify-center lg:justify-start gap-x-6 gap-y-2 text-sm text-[var(--text-secondary)]">
            {["Geração de imagem gratuita", "Seis redes suportadas", "Métricas reais das APIs"].map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 text-[var(--accent-success)]" /> {t}
              </span>
            ))}
          </div>
         </div>

         {/* Simulação animada da interface, ao lado do texto. */}
         <div className="rise" style={{ animationDelay: "0.15s" }}>
           <AppDemo />
         </div>
        </div>

        {/* Letreiro das redes, cada nome na cor da própria marca. */}
        <div className="relative border-t border-b py-6" style={{ borderColor: "var(--border-subtle)" }}>
          <PlatformMarquee />
        </div>
      </section>

      {/* ------------------------------------------------------- Pilares */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {PILLARS.map((p) => (
            <div
              key={p.title}
              className="rounded-2xl border p-6 transition hover:border-[var(--border-accent)]"
              style={{ borderColor: "var(--border-subtle)", background: "var(--gradient-card)" }}
            >
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center mb-4"
                style={{ background: "var(--accent-glow)" }}
              >
                <p.icon className="w-5 h-5 text-[var(--accent-primary)]" />
              </div>
              <h3 className="font-bold text-[var(--text-primary)] mb-2" style={{ fontFamily: "var(--font-display)" }}>
                {p.title}
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{p.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ----------------------------------------------------- Carrossel */}
      <section className="border-t py-20" style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="grid lg:grid-cols-[1fr_1.1fr] gap-10 lg:gap-14 items-center">
            <div>
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium mb-5"
                style={{ background: "rgba(0,229,160,0.12)", color: "#00E5A0" }}>
                <Layers className="w-3.5 h-3.5" /> Por dentro da plataforma
              </span>
              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)]" style={{ fontFamily: "var(--font-display)" }}>
                Um sistema inteiro,{" "}
                <span style={{ color: "#7B61FF" }}>não telas soltas</span>
              </h2>
              <p className="mt-5 text-[var(--text-secondary)] leading-relaxed">
                Dashboard, criação, métricas, perfis e vídeo — pensados para funcionar juntos. O que você
                escolhe num lugar vale em todos os outros.
              </p>
              <p className="mt-4 text-sm text-[var(--text-muted)]">
                Passe o mouse para pausar, ou use as setas para navegar.
              </p>
            </div>
            <ScreensCarousel />
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------ Recursos */}
      <section id="recursos" className="scroll-mt-20 border-t py-20" style={{ borderColor: "var(--border-subtle)" }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)]" style={{ fontFamily: "var(--font-display)" }}>
              Tudo que existe <span style={{ color: "#00E5A0" }}>dentro da plataforma</span>
            </h2>
            <p className="mt-4 text-[var(--text-secondary)] leading-relaxed">
              Nada aqui é promessa futura — cada item abaixo é uma tela que já funciona.
            </p>
          </div>

          <div className="mt-12 space-y-12">
            {FEATURE_GROUPS.map((group) => (
              <div key={group.title}>
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--accent-primary)] mb-5">
                  {group.title}
                </h3>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {group.features.map((f) => (
                    <div
                      key={f.name}
                      className="rounded-xl border p-5 transition hover:border-[var(--border-accent)]"
                      style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}
                    >
                      <f.icon className="w-5 h-5 text-[var(--accent-primary)] mb-3" />
                      <h4 className="font-semibold text-[var(--text-primary)] mb-1.5">{f.name}</h4>
                      <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{f.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------- Como funciona */}
      <section id="como-funciona" className="scroll-mt-20 border-t py-20" style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)] max-w-2xl" style={{ fontFamily: "var(--font-display)" }}>
            Do zero ao primeiro post em <span style={{ color: "#FFB020" }}>quatro passos</span>
          </h2>

          <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {STEPS.map((s) => (
              <div key={s.n}>
                <div
                  className="text-2xl font-extrabold mb-3"
                  style={{
                    fontFamily: "var(--font-display)",
                    background: "var(--gradient-accent)",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                    backgroundClip: "text",
                  }}
                >
                  {s.n}
                </div>
                <h3 className="font-bold text-[var(--text-primary)] mb-2">{s.title}</h3>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- Redes */}
      <section id="redes" className="scroll-mt-20 border-t py-20" style={{ borderColor: "var(--border-subtle)" }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 text-center">
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)]" style={{ fontFamily: "var(--font-display)" }}>
            Seis redes, <span style={{ color: "#00C8FF" }}>um único fluxo</span>
          </h2>
          <p className="mt-4 text-[var(--text-secondary)] max-w-2xl mx-auto leading-relaxed">
            Escreva uma vez e publique em todas. Facebook, Instagram, YouTube e LinkedIn contam ainda com
            conexão direta pelas APIs oficiais, sem intermediário.
          </p>

          <div className="mt-10 flex flex-wrap justify-center gap-3">
            {BRANDS.map((b) => (
              <span
                key={b.name}
                className="px-5 py-2.5 rounded-full border text-sm font-bold transition hover:scale-105"
                style={{
                  borderColor: `${b.color}55`,
                  background: `${b.color}12`,
                  ...brandTextStyle(b),
                }}
              >
                {b.name}
              </span>
            ))}
          </div>

          <div className="mt-14 grid sm:grid-cols-3 gap-4 text-left">
            {DIFFERENTIALS.map((d) => (
              <div
                key={d.title}
                className="rounded-xl border p-6"
                style={{ borderColor: "var(--border-subtle)", background: "var(--gradient-card)" }}
              >
                <d.icon className="w-5 h-5 text-[var(--accent-primary)] mb-3" />
                <h3 className="font-bold text-[var(--text-primary)] mb-2">{d.title}</h3>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{d.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------- Integração */}
      <section id="integracao" className="scroll-mt-20 border-t py-20" style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="grid lg:grid-cols-2 gap-10 items-center">
            <div>
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium mb-5"
                style={{ background: "var(--accent-glow)", color: "var(--accent-primary)" }}>
                <Plug className="w-3.5 h-3.5" /> Diferencial
              </span>
              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)]" style={{ fontFamily: "var(--font-display)" }}>
                Conecte{" "}
                <span style={{ background: "linear-gradient(135deg, #D97757, #10A37F)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
                  Claude e ChatGPT
                </span>{" "}
                direto à plataforma
              </h2>
              <p className="mt-5 text-[var(--text-secondary)] leading-relaxed">
                O aplicativo tem seu próprio <strong className="text-[var(--text-primary)]">servidor MCP</strong>{" "}
                (Model Context Protocol). Você conecta o assistente uma vez e pede em linguagem
                natural: "crie um post sobre o lançamento e publique no Instagram e no LinkedIn" —
                e ele executa, usando exatamente as mesmas funções da interface.
              </p>

              <div className="mt-6 flex flex-wrap gap-2">
                {ASSISTANTS.map((a) => (
                  <span
                    key={a.name}
                    title={a.note}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap"
                    style={{ background: `${a.color}1A`, color: a.color, border: `1px solid ${a.color}55` }}
                  >
                    {a.name}
                  </span>
                ))}
              </div>

              <ul className="mt-6 space-y-3">
                {[
                  "Publicar, agendar e despublicar",
                  "Gerar imagem, vídeo, narração e legenda",
                  "Consultar métricas e listar contas",
                  "Criar e ativar automações",
                ].map((t) => (
                  <li key={t} className="flex items-start gap-2.5 text-sm text-[var(--text-secondary)]">
                    <Check className="w-4 h-4 text-[var(--accent-success)] shrink-0 mt-0.5" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>

            <div
              className="rounded-2xl border p-6 sm:p-8"
              style={{ borderColor: "var(--border-subtle)", background: "var(--bg-base)" }}
            >
              <p className="text-xs uppercase tracking-wider text-[var(--text-muted)] mb-4">
                Exemplo de uso — no chat do assistente
              </p>
              <div className="space-y-4 text-sm" style={{ fontFamily: "var(--font-mono)" }}>
                <div className="rounded-lg p-3.5" style={{ background: "var(--bg-elevated)" }}>
                  <span className="text-[var(--accent-primary)]">você →</span>{" "}
                  <span className="text-[var(--text-primary)]">
                    gere um vídeo curto sobre o novo produto, coloque legenda e publique no TikTok
                  </span>
                </div>
                <div className="rounded-lg p-3.5" style={{ background: "var(--bg-elevated)" }}>
                  <span className="text-[var(--accent-secondary)]">assistente →</span>{" "}
                  <span className="text-[var(--text-secondary)]">
                    vídeo gerado · legenda transcrita e aplicada · publicado em @suaconta
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------------- CTA */}
      <section className="border-t py-20" style={{ borderColor: "var(--border-subtle)" }}>
        <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center">
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)]" style={{ fontFamily: "var(--font-display)" }}>
            Pronto para começar?
          </h2>
          <p className="mt-4 text-[var(--text-secondary)] leading-relaxed">
            Entre na plataforma, conecte suas contas e publique o primeiro post hoje mesmo.
          </p>
          <Link
            to="/login"
            className="mt-8 inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl font-semibold text-white transition hover:opacity-90"
            style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
          >
            Acessar a plataforma <ArrowRight className="w-4 h-4" />
          </Link>
          <p className="mt-5 text-sm text-[var(--text-secondary)]">
            Dúvidas? Veja as{" "}
            <Link to="/faq" className="text-[var(--accent-primary)] hover:underline">perguntas frequentes</Link>{" "}
            ou fale{" "}
            <Link to="/contato" className="text-[var(--accent-primary)] hover:underline">com a gente</Link>.
          </p>
        </div>
      </section>

      <Footer />
    </div>
  );
}
