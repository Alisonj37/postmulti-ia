import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useContaContext } from "@/contexts/ContaContext";
import { useIdioma } from "@/contexts/IdiomaContext";
import SeletorDeIdioma from "@/components/SeletorDeIdioma";
import BotaoWhatsapp from "@/components/BotaoWhatsapp";
import type { ChaveDeTexto } from "@/lib/i18n";
import { precisaCriarConta } from "@/hooks/useConta";
import { montarSelo } from "@/lib/seloDoPlano";
import { CAMINHO_DOS_PLANOS } from "../../cf-shared/pagamento";
import {
  Activity,
  Bot,
  CalendarRange,
  ChevronDown,
  Clapperboard,
  Facebook,
  Film,
  ImagePlus,
  Images,
  Layers,
  LayoutDashboard,
  LayoutTemplate,
  Linkedin,
  Menu,
  MessageSquareReply,
  Palette,
  PenSquare,
  Plug,
  Repeat2,
  ScanSearch,
  Settings,
  Store,
  UserCog,
  Users,
  Users2,
  Video,
  X,
  Youtube,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import MaxFloatingChat from "@/components/MaxFloatingChat";
import ProfileSwitcher from "@/components/ProfileSwitcher";
import { ProviderQuotaAlert } from "@/components/ProviderQuotaAlert";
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
// Os rótulos aqui são CHAVES de tradução, não texto: esta lista é uma
// constante de módulo e não pode chamar um hook, então quem resolve o texto é
// quem desenha. O tipo ChaveDeTexto faz o compilador recusar uma chave que não
// exista no dicionário — um item de menu em branco não chega à tela.
const navSections: { title: ChaveDeTexto; items: { to: string; icon: typeof LayoutDashboard; label: ChaveDeTexto }[] }[] = [
  {
    title: "nav.secao.publicar",
    items: [
      { to: "/dashboard", icon: LayoutDashboard, label: "nav.painel" },
      { to: "/compose", icon: PenSquare, label: "nav.criarPost" },
      { to: "/agenda", icon: CalendarRange, label: "nav.agenda" },
    ],
  },
  {
    title: "nav.secao.conteudo",
    items: [
      { to: "/estudio", icon: Store, label: "nav.contentStudio" },
      { to: "/scraping", icon: ScanSearch, label: "nav.scraping" },
      { to: "/biblioteca", icon: Images, label: "nav.biblioteca" },
      { to: "/criativos", icon: ImagePlus, label: "nav.criativos" },
    ],
  },
  {
    title: "nav.secao.video",
    items: [
      { to: "/video-studio", icon: Film, label: "nav.videoStudio" },
      { to: "/editor-video", icon: Clapperboard, label: "nav.editorVideo" },
    ],
  },
  {
    title: "nav.secao.automacao",
    items: [
      { to: "/max", icon: Bot, label: "nav.max" },
      { to: "/automations", icon: Zap, label: "nav.automacoes" },
      { to: "/comment-automations", icon: MessageSquareReply, label: "nav.comentarioDm" },
    ],
  },
  {
    title: "nav.secao.conta",
    items: [
      { to: "/accounts", icon: Users, label: "nav.canais" },
      { to: "/perfis", icon: Users2, label: "nav.perfis" },
      { to: "/status", icon: Activity, label: "nav.status" },
      { to: "/settings", icon: Settings, label: "nav.configuracoes" },
    ],
  },
];

const navItems = navSections.flatMap((s) => s.items);
export const ROTAS_OCULTAS_DO_MENU: readonly ChaveDeTexto[] = ["nav.designTools"];

/**
 * O painel do dono só aparece para o dono.
 *
 * Não é segurança — a rota do servidor é que recusa —, é não mostrar ao cliente
 * um item de menu que ele nunca vai conseguir abrir.
 */
const SECAO_DO_DONO: (typeof navSections)[number] = {
  title: "nav.secao.dono",
  items: [{ to: "/clientes", icon: UserCog, label: "nav.clientes" }],
};

/** Conectar por MCP só faz sentido para quem tem conta — o token é da conta. */
const ITEM_DO_MCP = { to: "/meu-mcp", icon: Plug, label: "nav.mcp" };

function SidebarContent({ onItemClick, compact = false }: { onItemClick?: () => void; compact?: boolean }) {
  const navigate = useNavigate();
  const { dono, conta } = useContaContext();
  const { t } = useIdioma();
  const secoes = navSections.map((s) =>
    s.title === "nav.secao.conta" && conta ? { ...s, items: [...s.items, ITEM_DO_MCP] } : s,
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
        {!compact && <span className="truncate">{t(item.label)}</span>}
      </NavLink>
    );

    if (!compact) return link;

    return (
      <Tooltip key={item.to}>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right" className="font-medium">
          {t(item.label)}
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
                {t(section.title)}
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
            <TooltipContent side="right">{t("menu.upgrade")}</TooltipContent>
          </Tooltip>
        ) : (
          <div
            className="rounded-[var(--radius-md)] p-3 text-xs"
            style={{ background: "var(--gradient-accent)" }}
          >
            <p className="font-semibold text-white mb-1">{t("menu.upgrade")}</p>
            <p className="text-white/80 mb-2">{t("menu.upgradeDescricao")}</p>
            <button
              onClick={() => {
                navigate("/planos");
                onItemClick?.();
              }}
              className="w-full bg-white/15 hover:bg-white/25 transition text-white font-semibold py-1.5 rounded-md"
            >
              {t("menu.verPlanos")}
            </button>
          </div>
        )}
        {!compact && (
          <>
            <nav className="flex flex-wrap justify-center gap-x-2.5 gap-y-1">
              {([
                { to: "/sobre", label: "legal.sobre" },
                { to: "/faq", label: "legal.faq" },
                { to: "/privacidade", label: "legal.privacidade" },
                { to: "/termos", label: "legal.termos" },
                { to: "/contato", label: "legal.contato" },
              ] as const).map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  onClick={onItemClick}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition"
                >
                  {t(l.label)}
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
  const location = useLocation();
  const isMaxPage = location.pathname.startsWith("/max");
  const { signOut, required } = useAuthContext();
  const estadoDaConta = useContaContext();
  const { t } = useIdioma();
  const precisaDeConta = precisaCriarConta(estadoDaConta);
  // O selo vem do servidor, não de um texto fixo: ver o cabeçalho de
  // seloDoPlano.ts. Devolve null para o dono e fora do regime de contas.
  const selo = montarSelo(estadoDaConta.limites, estadoDaConta.uso, estadoDaConta.dono);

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
          className="lg:hidden shrink-0 p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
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
          <div className="hidden sm:block">
            <SeletorDeIdioma compacto />
          </div>
          <ProfileSwitcher />
          {/* Entre 640px e 767px cabiam o menu sanduíche, o seletor de perfis,
              o selo e o avatar ao mesmo tempo — e não cabiam. O selo é o que
              menos faz falta, então ele só aparece quando sobra espaço mesmo. */}
          {selo && (
            <Link
              to={CAMINHO_DOS_PLANOS}
              className={`badge hidden lg:inline-flex whitespace-nowrap ${selo.estourado ? "badge-warning" : "badge-info"}`}
              title={selo.estourado ? "Você chegou ao limite do mês nesta rede." : undefined}
            >
              {selo.faixa}
              {selo.detalhe && ` · ${selo.detalhe}`}
            </Link>
          )}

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
                      {t("menu.criarConta")}
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate("/planos");
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition"
                  >
                    {t("menu.planos")}
                  </button>
                  <button
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate("/settings");
                    }}
                    className="w-full text-left px-4 py-2.5 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition"
                  >
                    {t("menu.configuracoes")}
                  </button>
                  {/* O seletor mora no menu da pessoa, e não nas Configurações:
                      quem precisa trocar de idioma normalmente não consegue ler
                      a palavra "Configurações" para chegar lá. */}
                  <div
                    className="flex items-center justify-between px-4 py-2.5 border-t"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <span className="text-sm text-[var(--text-secondary)]">{t("idioma.rotulo")}</span>
                    <SeletorDeIdioma compacto />
                  </div>
                  {required && (
                    <button
                      onClick={handleSignOut}
                      className="w-full text-left px-4 py-2.5 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition border-t"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      {t("menu.sair")}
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
          <div className="lg:hidden fixed inset-0 z-[200] flex">
            <div
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            />
            <aside
              className="relative flex flex-col w-[272px] max-w-[85vw] border-r"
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
                  className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <SidebarContent onItemClick={() => setMobileOpen(false)} />
            </aside>
          </div>
        )}

        <main
          className={`flex-1 min-w-0 w-full md:ml-[72px] lg:ml-[240px] ${
            isMaxPage ? "h-[calc(100dvh-60px)] overflow-hidden" : "overflow-y-auto"
          }`}
        >
          <div className={isMaxPage ? "max-w-[1400px] mx-auto h-full flex flex-col" : "max-w-[1400px] mx-auto pb-28 lg:pb-10"}>
            <ProviderQuotaAlert />
            <div className={isMaxPage ? "flex-1 min-h-0" : undefined}>
              <Outlet />
            </div>
          </div>
        </main>
      </div>

      {!isMaxPage && <MaxFloatingChat />}
      {!isMaxPage && <BotaoWhatsapp origem="aplicativo" acimaDoChat />}
    </div>
  );
}
