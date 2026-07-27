import { Link } from "react-router-dom";
import { ArrowLeft, Zap } from "lucide-react";
import { LEGAL } from "@/config/legal";

/**
 * Casca compartilhada das páginas institucionais e legais.
 *
 * Fica FORA do AppLayout de propósito: estas páginas são públicas, e quem as
 * abre normalmente não está logado — um revisor da Meta ou do Google, ou
 * alguém decidindo se cria conta. Mostrar a barra lateral do app para essa
 * pessoa seria confuso, e escondê-las atrás do login reprova a revisão.
 */
export default function LegalPage({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen" style={{ background: "var(--bg-base)" }}>
      <header
        className="sticky top-0 z-10 border-b backdrop-blur-xl"
        style={{ background: "rgba(15,20,32,0.85)", borderColor: "var(--border-subtle)" }}
      >
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-[60px] flex items-center gap-3">
          <Link to="/" className="flex items-center gap-2 min-w-0">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
              style={{ background: "var(--gradient-accent)" }}
            >
              <Zap className="w-4 h-4 text-white" />
            </div>
            <span
              className="text-[17px] font-bold text-[var(--text-primary)] tracking-tight truncate"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {LEGAL.appName}
            </span>
          </Link>
          <div className="flex-1" />
          <Link
            to="/"
            className="flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Voltar ao início</span>
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <h1
          className="text-3xl sm:text-4xl font-bold text-[var(--text-primary)] tracking-tight"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {title}
        </h1>
        {subtitle && <p className="mt-2 text-[var(--text-secondary)]">{subtitle}</p>}
        <p className="mt-3 text-xs text-[var(--text-muted)]">
          Última atualização: {LEGAL.lastUpdated}
        </p>

        <div className="mt-8 space-y-7 text-[15px] leading-relaxed text-[var(--text-secondary)]">
          {children}
        </div>
      </main>

      <LegalFooter />
    </div>
  );
}

const LINKS = [
  { to: "/sobre", label: "Sobre nós" },
  { to: "/faq", label: "Perguntas frequentes" },
  { to: "/privacidade", label: "Política de Privacidade" },
  { to: "/termos", label: "Termos de Uso" },
  { to: "/cookies", label: "Política de Cookies" },
  { to: "/exclusao-de-dados", label: "Exclusão de Dados" },
  { to: "/contato", label: "Contato" },
];

export function LegalFooter() {
  return (
    <footer className="border-t mt-4" style={{ borderColor: "var(--border-subtle)" }}>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <nav className="flex flex-wrap gap-x-5 gap-y-2">
          {LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="text-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <p className="mt-5 text-xs text-[var(--text-muted)]">
          © {new Date().getFullYear()} {LEGAL.legalEntity}
          {LEGAL.taxId && ` · ${LEGAL.taxId}`} · Todos os direitos reservados.
        </p>
      </div>
    </footer>
  );
}

/** Título de seção, com âncora para poder ser linkado direto. */
export function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="text-lg font-bold text-[var(--text-primary)] mb-2.5">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function Bullets({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="space-y-2 pl-1">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5">
          <span className="text-[var(--accent-primary)] shrink-0 mt-[3px]">•</span>
          <span className="flex-1">{item}</span>
        </li>
      ))}
    </ul>
  );
}
