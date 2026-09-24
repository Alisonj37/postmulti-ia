import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Zap, Menu, X, ArrowRight, Check, Sparkles, Layers, BarChart3, Users2,
  Video, Film, Subtitles, Repeat2, ScanSearch, MessageSquareReply, Bot,
  Palette, Activity, Shield, Gauge, Plug,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { LEGAL } from "@/config/legal";
import { useIdioma } from "@/contexts/IdiomaContext";
import { useTituloDaPagina } from "@/hooks/useTituloDaPagina";
import SeletorDeIdioma from "@/components/SeletorDeIdioma";
import { Destacado } from "@/components/Destacado";
import type { ChaveDeTexto } from "@/lib/i18n";
import AppDemo from "@/components/landing/AppDemo";
import ScreensCarousel from "@/components/landing/ScreensCarousel";
import PlatformMarquee from "@/components/landing/PlatformMarquee";
import { BRANDS, brandTextStyle } from "@/components/landing/brands";
import BotaoWhatsapp from "@/components/BotaoWhatsapp";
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

// TODA CONSTANTE DESTE ARQUIVO GUARDA A CHAVE, E NÃO O TEXTO.
//
// `t()` vem de um hook, e hook não roda em constante de módulo. A tradução
// acontece na renderização, onde o hook existe — foi a armadilha que já custou
// caro em três telas antes desta.
const NAV = [
  { href: "#recursos", label: "lp.nav.recursos" },
  { href: "#como-funciona", label: "lp.nav.comoFunciona" },
  { href: "#redes", label: "lp.nav.redes" },
  { href: "#integracao", label: "lp.nav.integracao" },
] as const satisfies readonly { href: string; label: ChaveDeTexto }[];

/**
 * Assistentes que já conversam com o aplicativo.
 *
 * A conexão é feita pelo servidor MCP que o próprio aplicativo expõe — ou seja,
 * não é uma integração escrita para cada um desses produtos separadamente:
 * qualquer cliente que fale MCP se conecta na mesma porta. Por isso a lista
 * termina em "qualquer cliente MCP", que não é enfeite e sim o que de fato
 * acontece.
 */
// Os quatro primeiros nomes são produtos e não se traduzem; o quinto é
// descrição, e por isso é chave.
// Sem `as const` aqui de propósito: com ele o TypeScript fecha cada item no seu
// próprio formato literal, e a lista vira uma união em que `name` "não existe"
// no item que só tem `nameKey`. A anotação explícita mantém os cinco com a
// mesma forma.
const ASSISTANTS: { name?: string; nameKey?: ChaveDeTexto; color: string; note: ChaveDeTexto }[] = [
  { name: "Claude.ai", color: "#D97757", note: "lp.nota.claudeAi" },
  { name: "Claude Code", color: "#D97757", note: "lp.nota.claudeCode" },
  { name: "ChatGPT", color: "#10A37F", note: "lp.nota.chatgpt" },
  { name: "Codex", color: "#10A37F", note: "lp.nota.codex" },
  { nameKey: "lp.assistente.qualquer", color: "#00C8FF", note: "lp.nota.qualquer" },
];

const PILLARS = [
  { icon: Sparkles, title: "lp.pilar.criar", text: "lp.pilar.criarTexto" },
  { icon: Layers, title: "lp.pilar.publicar", text: "lp.pilar.publicarTexto" },
  { icon: BarChart3, title: "lp.pilar.medir", text: "lp.pilar.medirTexto" },
  { icon: Users2, title: "lp.pilar.organizar", text: "lp.pilar.organizarTexto" },
] as const satisfies readonly { icon: LucideIcon; title: ChaveDeTexto; text: ChaveDeTexto }[];

const FEATURE_GROUPS = [
  {
    title: "lp.grupo.criacao",
    features: [
      { icon: Sparkles, name: "lp.f.criarPost", desc: "lp.f.criarPostDesc" },
      { icon: Bot, name: "lp.f.max", desc: "lp.f.maxDesc" },
      { icon: Palette, name: "lp.f.design", desc: "lp.f.designDesc" },
    ],
  },
  {
    title: "lp.grupo.video",
    features: [
      { icon: Film, name: "lp.f.videoIa", desc: "lp.f.videoIaDesc" },
      { icon: Video, name: "lp.f.talking", desc: "lp.f.talkingDesc" },
      { icon: Subtitles, name: "lp.f.legendar", desc: "lp.f.legendarDesc" },
      { icon: Repeat2, name: "lp.f.republicar", desc: "lp.f.republicarDesc" },
    ],
  },
  {
    title: "lp.grupo.publicacao",
    features: [
      { icon: Layers, name: "lp.f.publicarDireto", desc: "lp.f.publicarDiretoDesc" },
      { icon: Plug, name: "lp.f.conexoes", desc: "lp.f.conexoesDesc" },
      { icon: ScanSearch, name: "lp.f.scraping", desc: "lp.f.scrapingDesc" },
    ],
  },
  {
    title: "lp.grupo.automacao",
    features: [
      { icon: MessageSquareReply, name: "lp.f.comentarioDm", desc: "lp.f.comentarioDmDesc" },
      { icon: Zap, name: "lp.f.automacoes", desc: "lp.f.automacoesDesc" },
      { icon: BarChart3, name: "lp.f.analytics", desc: "lp.f.analyticsDesc" },
      { icon: Activity, name: "lp.f.status", desc: "lp.f.statusDesc" },
    ],
  },
] as const satisfies readonly {
  title: ChaveDeTexto;
  features: readonly { icon: LucideIcon; name: ChaveDeTexto; desc: ChaveDeTexto }[];
}[];

const STEPS = [
  { n: "01", title: "lp.passo1", text: "lp.passo1Texto" },
  { n: "02", title: "lp.passo2", text: "lp.passo2Texto" },
  { n: "03", title: "lp.passo3", text: "lp.passo3Texto" },
  { n: "04", title: "lp.passo4", text: "lp.passo4Texto" },
] as const satisfies readonly { n: string; title: ChaveDeTexto; text: ChaveDeTexto }[];

const DIFFERENTIALS = [
  { icon: Gauge, title: "lp.dif1", text: "lp.dif1Texto" },
  { icon: Shield, title: "lp.dif2", text: "lp.dif2Texto" },
  { icon: Users2, title: "lp.dif3", text: "lp.dif3Texto" },
] as const satisfies readonly { icon: LucideIcon; title: ChaveDeTexto; text: ChaveDeTexto }[];

function Header() {
  const [open, setOpen] = useState(false);
  const { t } = useIdioma();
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
              {t(l.label)}
            </a>
          ))}
          <Link to="/faq" className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition">
            FAQ
          </Link>
          <Link to="/sobre" className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition">
            {t("lp.nav.sobre")}
          </Link>
        </nav>

        <div className="flex-1 md:hidden" />

        <div className="hidden sm:block shrink-0">
          <SeletorDeIdioma />
        </div>

        <Link
          to="/login"
          className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white transition hover:opacity-90 shrink-0"
          style={{ background: "var(--gradient-accent)" }}
        >
          {t("lp.entrar")} <ArrowRight className="w-3.5 h-3.5" />
        </Link>

        <button className="md:hidden p-2 -mr-2" onClick={() => setOpen((v) => !v)} aria-label={t("lp.menu")}>
          {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {open && (
        <nav className="md:hidden border-t px-4 py-3 space-y-1" style={{ borderColor: "var(--border-subtle)" }}>
          {NAV.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="block py-2 text-sm text-[var(--text-secondary)]">
              {t(l.label)}
            </a>
          ))}
          <Link to="/faq" className="block py-2 text-sm text-[var(--text-secondary)]">FAQ</Link>
          <Link to="/sobre" className="block py-2 text-sm text-[var(--text-secondary)]">{t("lp.nav.sobre")}</Link>
          <div className="py-2"><SeletorDeIdioma /></div>
          <Link
            to="/login"
            className="mt-2 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-semibold text-white"
            style={{ background: "var(--gradient-accent)" }}
          >
            {t("lp.entrar")} <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </nav>
      )}
    </header>
  );
}

const FOOTER_LINKS = [
  { to: "/sobre", label: "lp.rodape.sobreNos" },
  { to: "/faq", label: "lp.rodape.faq" },
  { to: "/contato", label: "lp.rodape.contato" },
  { to: "/privacidade", label: "lp.rodape.privacidade" },
  { to: "/termos", label: "lp.rodape.termos" },
  { to: "/cookies", label: "lp.rodape.cookies" },
  { to: "/exclusao-de-dados", label: "lp.rodape.exclusao" },
] as const satisfies readonly { to: string; label: ChaveDeTexto }[];

function Footer() {
  const { t } = useIdioma();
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
              {t("lp.rodapeTexto")}
            </p>
          </div>

          <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-8">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)] mb-3">{t("lp.rodape.produto")}</h3>
              <ul className="space-y-2">
                <li><a href="#recursos" className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">{t("lp.nav.recursos")}</a></li>
                <li><a href="#como-funciona" className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">{t("lp.nav.comoFunciona")}</a></li>
                <li><a href="#redes" className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">{t("lp.rodape.redesSuportadas")}</a></li>
                <li><Link to="/login" className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">{t("lp.entrar")}</Link></li>
              </ul>
            </div>
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)] mb-3">{t("lp.rodape.empresa")}</h3>
              <ul className="space-y-2">
                {FOOTER_LINKS.slice(0, 3).map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">
                      {t(l.label)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)] mb-3">{t("lp.rodape.legal")}</h3>
              <ul className="space-y-2">
                {FOOTER_LINKS.slice(3).map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition">
                      {t(l.label)}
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
            {LEGAL.taxId && ` · ${LEGAL.taxId}`} · {t("lp.direitos")}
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
  const { t } = useIdioma();
  useTituloDaPagina(t("lp.selo"), t("lp.hero.texto"));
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
            {t("lp.selo")}
          </span>

          <h1
            className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-[var(--text-primary)]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            <span style={{ color: "#00C8FF" }}>{t("lp.h1.crie")}</span>,{" "}
            <span style={{ color: "#7B61FF" }}>{t("lp.h1.publique")}</span>{" · "}
            <span style={{ color: "#00E5A0" }}>{t("lp.h1.meca")}</span>{" "}
            {t("lp.h1.todasRedes")}
            <br />
            <span
              style={{
                background: "var(--gradient-accent)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
              }}
            >
              {t("lp.h1.umLugar")}
            </span>
          </h1>

          <p className="mt-6 text-lg text-[var(--text-secondary)] max-w-xl mx-auto lg:mx-0 leading-relaxed">
            {t("lp.hero.texto")}
          </p>

          <div className="mt-9 flex flex-col sm:flex-row gap-3 justify-center lg:justify-start">
            <Link
              to="/login"
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl font-semibold text-white transition hover:opacity-90"
              style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
            >
              {t("lp.acessar")} <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="#recursos"
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl font-semibold border transition hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              {t("lp.verRecursos")}
            </a>
          </div>

          <div className="mt-8 flex flex-wrap justify-center lg:justify-start gap-x-6 gap-y-2 text-sm text-[var(--text-secondary)]">
            {(["lp.selo1", "lp.selo2", "lp.selo3"] as const).map((chave) => (
              <span key={chave} className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 text-[var(--accent-success)]" /> {t(chave)}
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
                {t(p.title)}
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{t(p.text)}</p>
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
                <Layers className="w-3.5 h-3.5" /> {t("lp.porDentro")}
              </span>
              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)]" style={{ fontFamily: "var(--font-display)" }}>
                {t("lp.sistemaInteiro")}{" "}
                <span style={{ color: "#7B61FF" }}>{t("lp.naoTelasSoltas")}</span>
              </h2>
              <p className="mt-5 text-[var(--text-secondary)] leading-relaxed">
                {t("lp.sistemaTexto")}
              </p>
              <p className="mt-4 text-sm text-[var(--text-muted)]">
                {t("lp.carrosselDica")}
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
              {t("lp.tudoQueExiste")} <span style={{ color: "#00E5A0" }}>{t("lp.dentroDaPlataforma")}</span>
            </h2>
            <p className="mt-4 text-[var(--text-secondary)] leading-relaxed">
              {t("lp.nadaPromessa")}
            </p>
          </div>

          <div className="mt-12 space-y-12">
            {FEATURE_GROUPS.map((group) => (
              <div key={group.title}>
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--accent-primary)] mb-5">
                  {t(group.title)}
                </h3>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {group.features.map((f) => (
                    <div
                      key={f.name}
                      className="rounded-xl border p-5 transition hover:border-[var(--border-accent)]"
                      style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}
                    >
                      <f.icon className="w-5 h-5 text-[var(--accent-primary)] mb-3" />
                      <h4 className="font-semibold text-[var(--text-primary)] mb-1.5">{t(f.name)}</h4>
                      <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{t(f.desc)}</p>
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
            {t("lp.doZero")} <span style={{ color: "#FFB020" }}>{t("lp.quatroPassos")}</span>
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
                <h3 className="font-bold text-[var(--text-primary)] mb-2">{t(s.title)}</h3>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{t(s.text)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- Redes */}
      <section id="redes" className="scroll-mt-20 border-t py-20" style={{ borderColor: "var(--border-subtle)" }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 text-center">
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)]" style={{ fontFamily: "var(--font-display)" }}>
            {t("lp.seisRedes")} <span style={{ color: "#00C8FF" }}>{t("lp.umFluxo")}</span>
          </h2>
          <p className="mt-4 text-[var(--text-secondary)] max-w-2xl mx-auto leading-relaxed">
            {t("lp.redesTexto")}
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
                <h3 className="font-bold text-[var(--text-primary)] mb-2">{t(d.title)}</h3>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{t(d.text)}</p>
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
                <Plug className="w-3.5 h-3.5" /> {t("lp.diferencial")}
              </span>
              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)]" style={{ fontFamily: "var(--font-display)" }}>
                {t("lp.conecte")}{" "}
                <span style={{ background: "linear-gradient(135deg, #D97757, #10A37F)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
                  {t("lp.claudeChatgpt")}
                </span>{" "}
                {t("lp.diretoPlataforma")}
              </h2>
              <p className="mt-5 text-[var(--text-secondary)] leading-relaxed">
                <Destacado texto={t("lp.mcpTexto")} />
              </p>

              <div className="mt-6 flex flex-wrap gap-2">
                {ASSISTANTS.map((a) => (
                  <span
                    key={a.name ?? a.nameKey}
                    title={t(a.note)}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap"
                    style={{ background: `${a.color}1A`, color: a.color, border: `1px solid ${a.color}55` }}
                  >
                    {a.name ?? t(a.nameKey!)}
                  </span>
                ))}
              </div>

              <ul className="mt-6 space-y-3">
                {(["lp.mcp1", "lp.mcp2", "lp.mcp3", "lp.mcp4"] as const).map((chave) => (
                  <li key={chave} className="flex items-start gap-2.5 text-sm text-[var(--text-secondary)]">
                    <Check className="w-4 h-4 text-[var(--accent-success)] shrink-0 mt-0.5" />
                    {t(chave)}
                  </li>
                ))}
              </ul>
            </div>

            <div
              className="rounded-2xl border p-6 sm:p-8"
              style={{ borderColor: "var(--border-subtle)", background: "var(--bg-base)" }}
            >
              <p className="text-xs uppercase tracking-wider text-[var(--text-muted)] mb-4">
                {t("lp.exemploUso")}
              </p>
              <div className="space-y-4 text-sm" style={{ fontFamily: "var(--font-mono)" }}>
                <div className="rounded-lg p-3.5" style={{ background: "var(--bg-elevated)" }}>
                  <span className="text-[var(--accent-primary)]">{t("lp.voce")}</span>{" "}
                  <span className="text-[var(--text-primary)]">
                    {t("lp.exemploPedido")}
                  </span>
                </div>
                <div className="rounded-lg p-3.5" style={{ background: "var(--bg-elevated)" }}>
                  <span className="text-[var(--accent-secondary)]">{t("lp.assistente")}</span>{" "}
                  <span className="text-[var(--text-secondary)]">
                    {t("lp.exemploResposta")}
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
            {t("lp.pronto")}
          </h2>
          <p className="mt-4 text-[var(--text-secondary)] leading-relaxed">
            {t("lp.prontoTexto")}
          </p>
          <Link
            to="/login"
            className="mt-8 inline-flex items-center justify-center gap-2 px-8 py-4 rounded-xl font-semibold text-white transition hover:opacity-90"
            style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
          >
            {t("lp.acessar")} <ArrowRight className="w-4 h-4" />
          </Link>
          <p className="mt-5 text-sm text-[var(--text-secondary)]">
            {t("lp.duvidas")}{" "}
            <Link to="/faq" className="text-[var(--accent-primary)] hover:underline">{t("lp.perguntasFrequentes")}</Link>{" "}
            {t("lp.ouFale")}{" "}
            <Link to="/contato" className="text-[var(--accent-primary)] hover:underline">{t("lp.comAGente")}</Link>.
          </p>
        </div>
      </section>

      <Footer />
      <BotaoWhatsapp origem="página inicial" />
    </div>
  );
}
