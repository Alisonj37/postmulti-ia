import { NavLink, Outlet } from "react-router-dom";
import { useContaContext } from "@/contexts/ContaContext";
import { precisaCriarConta } from "@/hooks/useConta";
import {
  UserCog,
  Plug,
  LayoutDashboard,
  PenSquare,
  CalendarRange,
  Users,
  Zap,
  Settings,
  Menu,
  X,
  Video,
  Film,
  Bot,
  Palette,
  Images,
  Repeat2,
  Clapperboard,
  ChevronDown,
  Facebook,
  Youtube,
  Linkedin,
  ScanSearch,
  Store,
  Layers,
  MessageSquareReply,
  Activity,
  Users2,
  LayoutTemplate,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import MaxFloatingChat from "@/components/MaxFloatingChat";
import ProfileSwitcher from "@/components/ProfileSwitcher";
import { useAuthContext } from "@/contexts/AuthContext";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { toast } from "sonner";

/**
 * O menu em seções, por trabalho — não por motor.
 *
 * Eram 23 itens seguidos, e para escrever alguma coisa havia cinco portas
 * ("Criar Post", "Publicar Direto", "Meta Direto", "YouTube Direto",
 * "LinkedIn Direto"). Zernio ou API direta é encanamento: quem publica escolhe
 * um destino, não um cano.
 *
 * As quatro páginas "Direto" saíram DO MENU, não do app — as rotas continuam
 * de pé (o Content Studio manda conteúdo para elas) e o acesso está em Canais,
 * ao lado de onde essas contas são conectadas, que é o que elas realmente são.
 */
const navSections: { title: string; items: { to: string; icon: typeof LayoutDashboard; label: string }[] }[] = [
  {
    title: "Publicar",
    items: [
      { to: "/dashboard", icon: LayoutDashboard, label: "Painel" },
      { to: "/compose", icon: PenSquare, label: "Criar Post" },
      { to: "/agenda", icon: CalendarRange, label: "Agenda da Semana" },
    ],
  },
  {
    title: "Conteúdo",
    items: [
      { to: "/estudio", icon: Store, label: "Content Studio" },
      { to: "/scraping", icon: ScanSearch, label: "Central de Scraping" },
      { to: "/biblioteca", icon: Images, label: "Biblioteca de Mídia" },
      { to: "/design-tools", icon: Palette, label: "Design Tools" },
    ],
  },
  {
    title: "Vídeo",
    items: [
      { to: "/video-studio", icon: Film, label: "Estúdio de Vídeo" },
      { to: "/editor-video", icon: Clapperboard, label: "Editor de Vídeo" },
    ],
  },
  {
    title: "Automação",
    items: [
      { to: "/max", icon: Bot, label: "MAX — Agente IA" },
      { to: "/automations", icon: Zap, label: "Automações" },
      { to: "/comment-automations", icon: MessageSquareReply, label: "Comentário vira DM" },
    ],
  },
  {
    title: "Conta",
    items: [
      { to: "/accounts", icon: Users, label: "Canais" },
      { to: "/perfis", icon: Users2, label: "Perfis" },
      { to: "/status", icon: Activity, label: "Painel de Status" },
      { to: "/settings", icon: Settings, label: "Configurações" },
    ],
  },
];

const navItems = navSections.flatMap((s) => s.items);

/**
 * O painel do dono só aparece para o dono.
 *
 * Não é segurança — a rota do servidor é que recusa —, é não mostrar ao cliente
 * um item de menu que ele nunca vai conseguir abrir.
 */
const SECAO_DO_DONO = {
  title: "Dono",
  items: [{ to: "/clientes", icon: UserCog, label: "Clientes" }],
};

/** Conectar por MCP só faz sentido para quem tem conta — o token é da conta. */
const ITEM_DO_MCP = { to: "/meu-mcp", icon: Plug, label: "Conectar por MCP" };

function SidebarContent({ onItemClick, compact = false }: { onItemClick?: () => void; compact?: boolean }) {
  const navigate = useNavigate();
  const { dono, conta } = useContaContext();
  const secoes = navSections.map((s) =>
    s.title === "Conta" && conta ? { ...s, items: [...s.items, ITEM_DO_MCP] } : s,
  );
  if (dono) secoes.push(SECAO_DO_DONO);

  const renderLink = (item: typeof navItems[number]) => {
    const link = (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.to === "/dashboard"}
        onClick={onItemClick}
        className={({ isActive }) =>
          `flex items-center ${compact ? "justify-center px-2" : "gap-3 px-3"} py-2.5 rounded-[10px] text-sm font-medium transition-all duration-200 border-l-[3px] ${
            isActive
              ? "border-l-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--accent-glow)]"
              : "border-l-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          }`
        }
      >
        <item.icon className="w-[18px] h-[18px] shrink-0" />
        {!compact && <span className="truncate">{item.label}</span>}
      </NavLink>
    );

    if (!compact) return link;

    return (
      <Tooltip key={item.to}>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right" className="font-medium">
          {item.label}
        </TooltipContent>
      </Tooltip>
    );
  };

  return (
    <>
      <nav className={`flex-1 overflow-y-auto ${compact ? "px-2" : "px-3"} py-5 space-y-1`}>
        {secoes.map((section, i) => (
          <div key={section.title} className={i > 0 ? "pt-3" : undefined}>
            {/* Recolhido, o título viraria ruído entre os ícones — ali um
                separador basta para agrupar. */}
            {compact ? (
              i > 0 && <div className="mx-2 mb-2 border-t border-[var(--border-subtle)]" />
            ) : (
              <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {section.title}
              </p>
            )}
            <div className="space-y-1">{section.items.map(renderLink)}</div>
          </div>
        ))}
      </nav>

      <div className={`${compact ? "px-2" : "px-4"} py-4 border-t border-[var(--border-subtle)] space-y-3`}>
        {compact ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={() => {
                  navigate("/planos");
                  onItemClick?.();
                }}
                className="w-full flex items-center justify-center py-2 rounded-[var(--radius-md)] text-white"
                style={{ background: "var(--gradient-accent)" }}
              >
                <Zap className="w-4 h-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Upgrade para Pro</TooltipContent>
          </Tooltip>
        ) : (
          <div
            className="rounded-[var(--radius-md)] p-3 text-xs"
            style={{ background: "var(--gradient-accent)" }}
          >
            <p className="font-semibold text-white mb-1">Upgrade para Pro</p>
            <p className="text-white/80 mb-2">Posts ilimitados e IA avançada</p>
            <button
              onClick={() => {
                navigate("/planos");
                onItemClick?.();
              }}
              className="w-full bg-white/15 hover:bg-white/25 transition text-white font-semibold py-1.5 rounded-md"
            >
              Ver planos
            </button>
          </div>
        )}
        {!compact && (
          <>
            <nav className="flex flex-wrap justify-center gap-x-2.5 gap-y-1">
              {[
                { to: "/sobre", label: "Sobre" },
                { to: "/faq", label: "FAQ" },
                { to: "/privacidade", label: "Privacidade" },
                { to: "/termos", label: "Termos" },
                { to: "/contato", label: "Contato" },
              ].map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  onClick={onItemClick}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition"
                >
                  {l.label}
                </NavLink>
              ))}
            </nav>
            <p
              className="text-[11px] text-center text-[var(--text-muted)]"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              v1.0.0
            </p>
          </>
        )}
      </div>
    </>
  );
}

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const navigate = useNavigate();
  const { signOut, required } = useAuthContext();
  const estadoDaConta = useContaContext();
  const precisaDeConta = precisaCriarConta(estadoDaConta);

  // Com contas ligadas, o nome de quem está usando deixa de ser um enfeite
  // fixo: é a conta que está dentro.
  const displayName = estadoDaConta.conta?.nome || "Você";
  const initial = displayName.trim().charAt(0).toUpperCase() || "V";

  const handleSignOut = async () => {
    setUserMenuOpen(false);
    try {
      await signOut();
      toast.success("Você saiu da sua conta");
      navigate("/login");
    } catch {
      toast.error("Erro ao sair");
    }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "var(--bg-base)" }}>
      <header
        className="fixed top-0 left-0 right-0 z-[100] h-[60px] flex items-center gap-2 md:gap-3 px-4 md:px-6 border-b backdrop-blur-xl"
        style={{
          background: "rgba(15,20,32,0.85)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <button
          onClick={() => setMobileOpen(true)}
          className="md:hidden shrink-0 p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          aria-label="Abrir menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* O NOME NÃO PODE QUEBRAR EM DUAS LINHAS: o cabeçalho tem 60px de
            altura fixa, e "PostMulti IA" partido no meio empurra tudo para
            fora. `min-w-0` deixa o bloco encolher e `truncate` corta com
            reticências em vez de embrulhar. */}
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center"
            style={{ background: "var(--gradient-accent)", boxShadow: "var(--shadow-glow)" }}
          >
            <Zap className="w-4 h-4 text-white" />
          </div>
          <span
            className="text-[18px] font-bold text-[var(--text-primary)] tracking-tight whitespace-nowrap truncate"
            style={{ fontFamily: "var(--font-display)" }}
          >
            PostMulti IA
          </span>
        </div>

        <div className="flex-1 min-w-0" />

        <div className="flex items-center gap-2 md:gap-3 shrink-0">
          <ProfileSwitcher />
          {/* Entre 640px e 767px cabiam o menu sanduíche, o seletor de perfis,
              o selo e o avatar ao mesmo tempo — e não cabiam. O selo é o que
              menos faz falta, então ele só aparece quando sobra espaço mesmo. */}
          <span className="badge badge-info hidden lg:inline-flex whitespace-nowrap">Pro · 450 posts</span>

          <div className="relative">
            <button
              onClick={() => setUserMenuOpen((v) => !v)}
              className="flex items-center gap-2 shrink-0 p-1 pr-2 rounded-full hover:bg-[var(--bg-hover)] transition"
            >
              <div
                className="w-9 h-9 rounded-full flex items-center justify-center text-white font-bold text-sm"
                style={{ background: "var(--gradient-accent)" }}
              >
                {initial}
              </div>
              <ChevronDown className="w-4 h-4 text-[var(--text-secondary)] hidden sm:block" />
            </button>

            {userMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)} />
                <div
                  className="absolute right-0 mt-2 w-56 rounded-[var(--radius-md)] border z-50 overflow-hidden"
                  style={{
                    background: "var(--bg-elevated)",
                    borderColor: "var(--border-subtle)",
                    boxShadow: "0 10px 40px rgba(0,0,0,0.5)",
                  }}
                >
                  <div className="px-4 py-3 border-b" style={{ borderColor: "var(--border-subtle)" }}>
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{displayName}</p>
                    <p className="text-xs text-[var(--text-secondary)] truncate">PostMulti IA</p>
                  </div>
                  {/* O dono que ligou o regime de contas está aqui dentro
                      pela senha antiga, sem conta nenhuma. Este é o caminho
                      visível para ele criar a dele — sem isto, teria de
                      adivinhar que precisa voltar para /login. */}
                  {precisaDeConta && (
                    <button
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate("/login");
                      }}
                      className="w-full text-left px-4 py-2.5 text-sm font-medium text-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition"
                    >
                      Criar minha conta
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate("/planos");
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition"
                  >
                    Planos & Cobrança
                  </button>
                  <button
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate("/settings");
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition"
                  >
                    Configurações
                  </button>
                  {required && (
                    <button
                      onClick={handleSignOut}
                      className="w-full text-left px-4 py-2.5 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition border-t"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      Sair
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="flex flex-1 pt-[60px]">
        <aside
          className="hidden md:flex lg:hidden flex-col fixed left-0 top-[60px] bottom-0 w-[72px] border-r"
          style={{ background: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <SidebarContent compact />
        </aside>
        <aside
          className="hidden lg:flex flex-col fixed left-0 top-[60px] bottom-0 w-[240px] border-r"
          style={{ background: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <SidebarContent />
        </aside>

        {mobileOpen && (
          <div className="md:hidden fixed inset-0 z-[200] flex">
            <div
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            />
            <aside
              className="relative flex flex-col w-[260px] border-r"
              style={{
                background: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="flex items-center justify-between h-[60px] px-4 border-b" style={{ borderColor: "var(--border-subtle)" }}>
                <span className="font-bold text-[var(--text-primary)]" style={{ fontFamily: "var(--font-display)" }}>
                  Menu
                </span>
                <button
                  onClick={() => setMobileOpen(false)}
                  className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <SidebarContent onItemClick={() => setMobileOpen(false)} />
            </aside>
          </div>
        )}

        <main className="flex-1 md:ml-[72px] lg:ml-[240px] overflow-y-auto">
          <div className="max-w-[1400px] mx-auto">
            <Outlet />
          </div>
        </main>
      </div>

      <MaxFloatingChat />
    </div>
  );
}
