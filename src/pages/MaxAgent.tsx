// Estúdio Cognitivo do Agente MAX — estilo Gems (Pesquisar · Pensar · Planejar · Revisar)

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Send,
  Trash2,
  Sparkles,
  Plus,
  Wrench,
  ShieldAlert,
  Loader2,
  AlertTriangle,
  Menu,
  Square,
  Brain,
  Search,
  Compass,
  CheckCircle2,
  Clapperboard,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  Layers,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/apiClient";
import ReactMarkdown from "react-markdown";
import {
  MAX_GEMS,
  getMaxGem,
  type MaxCognitiveMode,
  type MaxConversation,
  type MaxConversationSummary,
  type MaxGemId,
  type MaxMessage,
} from "../../cf-shared/maxChat";

/** De quanto em quanto tempo a tela volta para ver se a tarefa andou. */
const POLL_MS = 2500;

const GEM_ICONS: Record<MaxGemId, typeof Brain> = {
  brain: Brain,
  researcher: Search,
  planner: Compass,
  reviewer: CheckCircle2,
  creative: Clapperboard,
};

const GEM_SHORT_LABELS: Record<MaxGemId, string> = {
  brain: "Brain 4D",
  researcher: "Pesquisador",
  planner: "Planejador",
  reviewer: "Revisor",
  creative: "Criativo",
};

const COGNITIVE_MODES: {
  id: MaxCognitiveMode;
  label: string;
  shortLabel: string;
  desc: string;
  Icon: typeof Brain;
}[] = [
  {
    id: "auto",
    label: "Ciclo 4D Completo",
    shortLabel: "4D Auto",
    desc: "Pesquisar → Pensar → Planejar → Revisar",
    Icon: Layers,
  },
  {
    id: "research",
    label: "Pesquisar",
    shortLabel: "Pesquisar",
    desc: "Busca web, scraping, produtos e dados reais do WP",
    Icon: Search,
  },
  {
    id: "think",
    label: "Pensar",
    shortLabel: "Pensar",
    desc: "Diagnóstico profundo, cenários e estratégia",
    Icon: Brain,
  },
  {
    id: "plan",
    label: "Planejar",
    shortLabel: "Planejar",
    desc: "Pautas SEO/AEO, calendários, funis e roteiros",
    Icon: Compass,
  },
  {
    id: "review",
    label: "Revisar",
    shortLabel: "Revisar",
    desc: "Auditoria de qualidade, copy, SEO e AdSense",
    Icon: CheckCircle2,
  },
];

const TOOL_LABELS: Record<string, string> = {
  list_sites: "Consultando sites WordPress conectados",
  list_wordpress_posts: "Lendo posts publicados no WordPress",
  get_wordpress_post: "Inspecionando conteúdo completo do post",
  search_web: "Pesquisando informações na Web em tempo real",
  scrape_url: "Extraindo conteúdo da página (Web Scraping)",
  search_products: "Buscando produtos e preços nas lojas",
  list_affiliate_links: "Consultando catálogo de links de afiliado",
  list_media_library: "Verificando arquivos na Biblioteca de Mídia",
  list_accounts: "Verificando contas sociais conectadas",
  list_meta_accounts: "Verificando páginas Facebook & Instagram",
  get_analytics: "Analisando métricas de desempenho e cliques",
  generate_viral_script: "Estruturando roteiro de vídeo viral",
  generate_hyperframes_image: "Gerando imagem para composição visual",
  generate_hyperframes_video: "Iniciando geração de cena em vídeo",
  generate_hyperframes_narration: "Gerando locução sincronizada",
};

function friendlyToolName(name?: string): string {
  if (!name) return "Executando ferramenta do sistema";
  return TOOL_LABELS[name] || `Ferramenta: ${name}`;
}

function statusDot(status: string): string {
  if (status === "running") return "bg-amber-500 animate-pulse";
  if (status === "error") return "bg-red-500";
  if (status === "stopped") return "bg-muted-foreground";
  return "bg-emerald-500/70";
}

/** O resultado de uma ferramenta, resumido — o JSON inteiro afogaria a leitura. */
function toolSummary(content: string): { texto: string; recusado: boolean } {
  try {
    const dado = JSON.parse(content) as Record<string, unknown>;
    if (dado.recusado) return { texto: String(dado.motivo || "Ação não executada."), recusado: true };
    if (dado.erro) return { texto: `Erro: ${String(dado.erro)}`, recusado: false };
  } catch {
    /* resultado que não é JSON: mostra o texto cru mesmo */
  }
  return { texto: content.length > 500 ? `${content.slice(0, 500)}…` : content, recusado: false };
}

function ListaConversas({
  conversations,
  activeId,
  searchQuery,
  onSearchChange,
  onNova,
  onAbrir,
  onApagar,
}: {
  conversations: MaxConversationSummary[];
  activeId?: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNova: () => void;
  onAbrir: (id: string) => void;
  onApagar: (id: string) => void;
}) {
  const filtradas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, searchQuery]);

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 space-y-2 border-b border-border/60">
        <Button className="w-full gap-2 font-semibold" onClick={onNova}>
          <Plus className="w-4 h-4" />
          Nova Sessão MAX
        </Button>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Buscar conversa..."
            className="h-8 pl-8 text-xs bg-accent/20 border-border"
          />
        </div>
      </div>

      <div className="px-3 pt-2.5 pb-1 flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Histórico ({filtradas.length})
        </span>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
        {filtradas.map((c) => {
          const gemKey = c.gemId || "brain";
          const GemIcon = GEM_ICONS[gemKey] || Brain;
          return (
            <div
              key={c.id}
              className={`group flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs cursor-pointer transition-all border ${
                activeId === c.id
                  ? "bg-primary/10 border-primary/40 text-foreground font-medium"
                  : "border-transparent hover:bg-muted/60 text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => onAbrir(c.id)}
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${statusDot(c.status)}`} />
              <GemIcon className="w-3.5 h-3.5 shrink-0 text-primary/80" />
              <div className="flex-1 min-w-0">
                <span className="block truncate">{c.title}</span>
                <span className="block text-[10px] text-muted-foreground/80">
                  {GEM_SHORT_LABELS[gemKey]}
                </span>
              </div>
              <button
                className="text-muted-foreground hover:text-destructive md:opacity-0 md:group-hover:opacity-100 p-1 rounded"
                title="Apagar conversa"
                onClick={(e) => {
                  e.stopPropagation();
                  onApagar(c.id);
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
        {filtradas.length === 0 && (
          <p className="px-2 py-6 text-xs text-center text-muted-foreground">
            {searchQuery.trim() ? "Nenhuma conversa encontrada." : "Nenhuma conversa ainda."}
          </p>
        )}
      </div>
    </div>
  );
}

export default function MaxAgent() {
  const [conversations, setConversations] = useState<MaxConversationSummary[]>([]);
  const [active, setActive] = useState<MaxConversation | null>(null);
  const [selectedGemId, setSelectedGemId] = useState<MaxGemId>("brain");
  const [cognitiveMode, setCognitiveMode] = useState<MaxCognitiveMode>("auto");
  const [input, setInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [sending, setSending] = useState(false);
  const [gavetaAberta, setGavetaAberta] = useState(false);
  const [expandedTools, setExpandedTools] = useState<Record<number, boolean>>({});
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const rodando = active?.status === "running";
  const activeGem = useMemo(
    () => getMaxGem(active?.gemId || selectedGemId),
    [active?.gemId, selectedGemId],
  );
  const ActiveGemIcon = GEM_ICONS[activeGem.id] || Brain;

  const loadIndex = useCallback(async () => {
    try {
      const r = await apiFetch("/api/max-agent");
      if (!r.ok) return;
      const d = (await r.json()) as { conversations?: MaxConversationSummary[] };
      setConversations(d.conversations || []);
    } catch {
      /* a lista é enfeite: falhar aqui não pode atrapalhar a conversa aberta */
    }
  }, []);

  const openConversation = useCallback(async (id: string) => {
    try {
      const r = await apiFetch(`/api/max-agent?id=${encodeURIComponent(id)}`);
      if (!r.ok) return;
      const d = (await r.json()) as { conversation?: MaxConversation };
      if (d.conversation) {
        setActive(d.conversation);
        if (d.conversation.gemId) setSelectedGemId(d.conversation.gemId);
        if (d.conversation.cognitiveMode) setCognitiveMode(d.conversation.cognitiveMode);
      }
    } catch {
      toast({ title: "Não consegui abrir a conversa", variant: "destructive" });
    }
  }, []);

  useEffect(() => {
    void loadIndex();
  }, [loadIndex]);

  useEffect(() => {
    if (!rodando || !active) return;
    const id = active.id;
    const t = setInterval(() => {
      void openConversation(id);
      void loadIndex();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [rodando, active, openConversation, loadIndex]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [active]);

  const sendText = useCallback(
    async (rawText: string, overrideGem?: MaxGemId, overrideMode?: MaxCognitiveMode) => {
      const texto = rawText.trim();
      if (!texto || sending || rodando) return;
      const gemToUse = overrideGem || selectedGemId;
      const modeToUse = overrideMode || cognitiveMode;

      setSending(true);
      setInput("");
      if (textareaRef.current) textareaRef.current.style.height = "auto";

      setActive((prev) =>
        prev
          ? {
              ...prev,
              gemId: gemToUse,
              cognitiveMode: modeToUse,
              status: "running",
              messages: [...prev.messages, { role: "user", content: texto }],
            }
          : prev,
      );

      try {
        const r = await apiFetch("/api/max-agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationId: active?.id,
            message: texto,
            gemId: gemToUse,
            cognitiveMode: modeToUse,
          }),
        });
        const d = (await r.json()) as { conversation?: MaxConversation; error?: string };
        if (!r.ok) throw new Error(d.error || `Erro ${r.status}`);
        if (d.conversation) setActive(d.conversation);
        void loadIndex();
      } catch (e) {
        setInput(texto);
        toast({
          title: "O Max não conseguiu começar",
          description: e instanceof Error ? e.message : "Erro desconhecido",
          variant: "destructive",
        });
        if (active) void openConversation(active.id);
      } finally {
        setSending(false);
      }
    },
    [sending, rodando, selectedGemId, cognitiveMode, active, loadIndex, openConversation],
  );

  const send = useCallback(async () => {
    await sendText(input);
  }, [input, sendText]);

  const parar = useCallback(async () => {
    if (!active) return;
    try {
      const r = await apiFetch("/api/max-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop", conversationId: active.id }),
      });
      const d = (await r.json()) as { conversation?: MaxConversation; error?: string };
      if (!r.ok) throw new Error(d.error || `Erro ${r.status}`);
      if (d.conversation) setActive(d.conversation);
      void loadIndex();
    } catch (e) {
      toast({
        title: "Não consegui parar",
        description: e instanceof Error ? e.message : "Erro desconhecido",
        variant: "destructive",
      });
    }
  }, [active, loadIndex]);

  const remove = useCallback(
    async (id: string) => {
      await apiFetch("/api/max-agent", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (active?.id === id) setActive(null);
      void loadIndex();
    },
    [active, loadIndex],
  );

  const copyMessage = useCallback(async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 2000);
    } catch {
      toast({ title: "Não foi possível copiar", variant: "destructive" });
    }
  }, []);

  const visiveis = (active?.messages || []).filter(
    (m) => m.role !== "assistant" || m.content || m.toolCalls?.length,
  );

  const lastToolInProgress = useMemo(() => {
    if (!rodando || !active) return null;
    for (let i = active.messages.length - 1; i >= 0; i--) {
      const msg = active.messages[i];
      if (msg.toolCalls?.length) {
        return msg.toolCalls[msg.toolCalls.length - 1].name;
      }
    }
    return null;
  }, [rodando, active]);

  return (
    <div className="flex h-full bg-background">
      {/* Barra lateral de sessões no Desktop */}
      <aside className="hidden md:flex w-68 shrink-0 flex-col border-r border-border bg-card/30">
        <ListaConversas
          conversations={conversations}
          activeId={active?.id}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onNova={() => setActive(null)}
          onAbrir={(id) => void openConversation(id)}
          onApagar={(id) => void remove(id)}
        />
      </aside>

      {/* Gaveta lateral no Celular */}
      <Sheet open={gavetaAberta} onOpenChange={setGavetaAberta}>
        <SheetContent side="left" className="w-72 p-0 flex flex-col">
          <SheetHeader className="px-4 pt-4 pb-0 text-left">
            <SheetTitle>Sessões do MAX</SheetTitle>
          </SheetHeader>
          <ListaConversas
            conversations={conversations}
            activeId={active?.id}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onNova={() => {
              setActive(null);
              setGavetaAberta(false);
            }}
            onAbrir={(id) => {
              void openConversation(id);
              setGavetaAberta(false);
            }}
            onApagar={(id) => void remove(id)}
          />
        </SheetContent>
      </Sheet>

      <div className="flex flex-col flex-1 min-w-0">
        {/* Cabeçalho Profissional do MAX Brain & Gems */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-border bg-card/40">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden shrink-0"
              title="Conversas"
              onClick={() => setGavetaAberta(true)}
            >
              <Menu className="w-5 h-5" />
            </Button>
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-primary via-cyan-500 to-blue-600 flex items-center justify-center shrink-0 shadow-sm">
              <ActiveGemIcon className="w-5 h-5 text-primary-foreground" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold text-foreground tracking-tight truncate">
                  {activeGem.name}
                </h1>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-primary/15 text-primary font-semibold border border-primary/30">
                  {activeGem.badge}
                </span>
                <span className="hidden lg:inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-accent/40 text-muted-foreground">
                  <Brain className="w-3 h-3 text-primary" />
                  Pesquisar · Pensar · Planejar · Revisar
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                <span className={`w-2 h-2 rounded-full ${rodando ? "bg-amber-500 animate-pulse" : "bg-emerald-500"}`} />
                <span className="truncate">
                  {rodando
                    ? lastToolInProgress
                      ? `Executando: ${friendlyToolName(lastToolInProgress)}`
                      : "Raciocinando e estruturando resposta..."
                    : active?.status === "stopped"
                      ? "Sessão pausada — pronta para continuar"
                      : activeGem.tagline}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {active && !rodando && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs h-8"
                onClick={() => setActive(null)}
              >
                <Plus className="w-3.5 h-3.5" />
                Trocar Gem / Nova
              </Button>
            )}
            {rodando && (
              <Button variant="outline" size="sm" className="gap-1.5 shrink-0 h-8 border-amber-500/40 text-amber-300" onClick={() => void parar()}>
                <Square className="w-3.5 h-3.5 fill-current" />
                Parar
              </Button>
            )}
          </div>
        </div>

        {/* Área central: Painel de Gems (quando sem conversa ativa) + Histórico de Mensagens */}
        <div className="flex-1 overflow-y-auto" ref={scrollRef}>
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 space-y-5">
            {!active && (
              <div className="space-y-6">
                {/* Banner Principal do Cérebro Cognitivo */}
                <div className="rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                        <Brain className="w-4 h-4" />
                        MAX BRAIN 4D — SISTEMA DE ESPECIALISTAS (GEMS)
                      </div>
                      <h2 className="text-xl font-bold text-foreground">
                        Escolha seu Especialista Cognitivo e o Modo de Raciocínio
                      </h2>
                      <p className="text-xs sm:text-sm text-muted-foreground">
                        O MAX consulta seus sites WordPress, redes sociais, produtos, links de afiliado e a Web em tempo real para{" "}
                        <strong className="text-foreground">pesquisar</strong>,{" "}
                        <strong className="text-foreground">pensar</strong>,{" "}
                        <strong className="text-foreground">planejar</strong> e{" "}
                        <strong className="text-foreground">revisar</strong> qualquer tarefa.
                      </p>
                    </div>
                  </div>

                  {/* Os 4 Pilares Cognitivos em Destaque */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    <div className="rounded-xl border border-border/70 bg-background/50 p-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <Search className="w-3.5 h-3.5 text-cyan-400" />
                        1. Pesquisar
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Web, scraping, produtos, sites WP e métricas reais.
                      </p>
                    </div>
                    <div className="rounded-xl border border-border/70 bg-background/50 p-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <Brain className="w-3.5 h-3.5 text-purple-400" />
                        2. Pensar
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Diagnóstico de gargalos, intenção de busca e ângulos.
                      </p>
                    </div>
                    <div className="rounded-xl border border-border/70 bg-background/50 p-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <Compass className="w-3.5 h-3.5 text-amber-400" />
                        3. Planejar
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Pautas SEO/AEO, funis, roteiros e textos prontos.
                      </p>
                    </div>
                    <div className="rounded-xl border border-border/70 bg-background/50 p-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        4. Revisar
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Auditoria de copy, links, AdSense e conversão.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Grade de Seleção de Gems (Especialistas) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Selecione um Gem Especialista
                    </span>
                    <span className="text-xs text-primary font-medium">
                      Ativo: {activeGem.name}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                    {MAX_GEMS.map((gem) => {
                      const Icon = GEM_ICONS[gem.id] || Brain;
                      const isSelected = selectedGemId === gem.id;
                      return (
                        <button
                          key={gem.id}
                          type="button"
                          onClick={() => setSelectedGemId(gem.id)}
                          className={`rounded-xl border p-3.5 text-left transition-all flex flex-col justify-between gap-2 ${
                            isSelected
                              ? "border-primary bg-primary/10 shadow-sm"
                              : "border-border bg-card/60 hover:border-primary/40"
                          }`}
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <div
                                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                                  isSelected ? "bg-primary text-primary-foreground" : "bg-accent/50 text-foreground"
                                }`}
                              >
                                <Icon className="w-4 h-4" />
                              </div>
                              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-accent/40 text-muted-foreground">
                                {gem.badge}
                              </span>
                            </div>
                            <h3 className="text-xs font-bold text-foreground leading-snug">{gem.name}</h3>
                            <p className="text-[11px] text-muted-foreground line-clamp-3 leading-relaxed">
                              {gem.description}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1 pt-1">
                            {gem.capabilities.slice(0, 2).map((cap) => (
                              <span
                                key={cap}
                                className="text-[10px] px-1.5 py-0.5 rounded bg-background/60 text-muted-foreground border border-border/60"
                              >
                                {cap}
                              </span>
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Comandos Rápidos do Gem Selecionado */}
                <div className="rounded-xl border border-border bg-card/50 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Wand2 className="w-4 h-4 text-primary" />
                      <h3 className="text-xs font-semibold text-foreground">
                        Missões Prontas — {activeGem.name}
                      </h3>
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      Clique para iniciar ou preencher
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {activeGem.starterPrompts.map((starter, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setCognitiveMode(starter.mode);
                          setInput(starter.prompt);
                          textareaRef.current?.focus();
                        }}
                        className="rounded-xl border border-border/80 bg-background/40 hover:border-primary/60 hover:bg-primary/5 p-3 text-left transition space-y-1.5 group"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground group-hover:text-primary transition">
                            {starter.label}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground group-hover:text-primary shrink-0" />
                        </div>
                        <p className="text-[11px] text-muted-foreground line-clamp-2">
                          {starter.prompt}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Fluxo de Mensagens da Conversa */}
            {visiveis.map((m: MaxMessage, i: number) => {
              if (m.role === "tool") {
                const { texto, recusado } = toolSummary(m.content);
                const isExpanded = !!expandedTools[i];
                return (
                  <div
                    key={i}
                    className={`ml-11 rounded-xl border px-3.5 py-2 text-xs transition ${
                      recusado
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                        : "border-border/70 bg-card/40 text-muted-foreground"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedTools((prev) => ({ ...prev, [i]: !prev[i] }))}
                      className="w-full flex items-center justify-between gap-2 text-left"
                    >
                      <span className="flex items-center gap-2 font-medium text-foreground/90">
                        {recusado ? (
                          <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        <span>{friendlyToolName(m.name)}</span>
                        {m.name && (
                          <code className="text-[10px] px-1.5 py-0.5 rounded bg-accent/40 text-muted-foreground">
                            {m.name}
                          </code>
                        )}
                      </span>
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                    </button>
                    {(isExpanded || recusado) && (
                      <div className="mt-2 pt-2 border-t border-border/50 font-mono text-[11px] whitespace-pre-wrap break-words">
                        {texto}
                      </div>
                    )}
                  </div>
                );
              }

              const meu = m.role === "user";
              return (
                <div key={i} className={`flex gap-3 ${meu ? "flex-row-reverse" : ""}`}>
                  {!meu && (
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-primary via-cyan-500 to-blue-600 flex items-center justify-center shrink-0 mt-1 shadow-sm">
                      <Sparkles className="w-4 h-4 text-primary-foreground" />
                    </div>
                  )}
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3.5 text-sm leading-relaxed ${
                      meu
                        ? "bg-primary text-primary-foreground rounded-br-md"
                        : "bg-card border border-border/80 text-foreground rounded-bl-md shadow-sm"
                    }`}
                  >
                    {meu ? (
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    ) : (
                      <div className="space-y-3">
                        {m.content && (
                          <div className="prose prose-sm dark:prose-invert max-w-none [&_p]:my-1.5 [&_ul]:my-1.5 [&_ol]:my-1.5 [&_li]:my-0.5 [&_h3]:text-sm [&_h3]:font-bold [&_h3]:mt-3 [&_h3]:mb-1">
                            <ReactMarkdown>{m.content}</ReactMarkdown>
                          </div>
                        )}

                        {m.toolCalls && m.toolCalls.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {m.toolCalls.map((t) => (
                              <span
                                key={t.id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-accent/40 border border-border/60 text-[11px] text-muted-foreground"
                              >
                                <Wrench className="w-3 h-3 text-primary" />
                                <span>{friendlyToolName(t.name)}</span>
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Barra de Ações Cognitivas Pós-Resposta */}
                        {m.content && !rodando && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
                            <button
                              type="button"
                              onClick={() => void copyMessage(m.content, i)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-muted-foreground hover:text-foreground hover:bg-accent/40 transition"
                            >
                              {copiedIdx === i ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                              {copiedIdx === i ? "Copiado" : "Copiar"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void sendText(
                                  "Aprofunde a pesquisa sobre os pontos acima buscando mais dados factuais e exemplos práticos.",
                                  selectedGemId,
                                  "research",
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-muted-foreground hover:text-primary hover:bg-primary/10 transition"
                            >
                              <Search className="w-3 h-3" />
                              Pesquisar mais fundo
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void sendText(
                                  "Transforme esta análise em um plano de execução passo a passo com textos prontos para copiar.",
                                  selectedGemId,
                                  "plan",
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-muted-foreground hover:text-primary hover:bg-primary/10 transition"
                            >
                              <Compass className="w-3 h-3" />
                              Gerar Plano Prático
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void sendText(
                                  "Faça uma revisão crítica da entrega acima, melhore a persuasão/SEO e me dê a versão final otimizada.",
                                  "reviewer",
                                  "review",
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-muted-foreground hover:text-primary hover:bg-primary/10 transition"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Revisar &amp; Otimizar
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {active?.status === "stopped" && (
              <div className="flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs bg-muted border border-border text-muted-foreground">
                <Square className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Você pausou esta consulta. Pode enviar uma nova instrução ou mudar o modo cognitivo abaixo.</span>
              </div>
            )}

            {active?.status === "error" && (
              <div className="flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs bg-destructive/10 border border-destructive/30 text-destructive">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{active.error || "A tarefa parou com erro."}</span>
              </div>
            )}

            {rodando && (
              <div className="ml-11 rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  <span>
                    {lastToolInProgress
                      ? friendlyToolName(lastToolInProgress)
                      : `${activeGem.name} está processando seu pedido...`}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                  <span className="px-2 py-1 rounded bg-primary/15 text-primary font-medium truncate">
                    1. Pesquisando
                  </span>
                  <span className="px-2 py-1 rounded bg-accent/40 text-muted-foreground truncate">
                    2. Pensando
                  </span>
                  <span className="px-2 py-1 rounded bg-accent/40 text-muted-foreground truncate">
                    3. Planejando
                  </span>
                  <span className="px-2 py-1 rounded bg-accent/40 text-muted-foreground truncate">
                    4. Revisando
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Barra Inferior: Seletor de Modo Cognitivo + Entrada de Comando */}
        <div className="border-t border-border bg-card/40 p-3 sm:p-4">
          <div className="max-w-4xl mx-auto space-y-2.5">
            {/* Seletor rápido de Modo Cognitivo (Pesquisar / Pensar / Planejar / Revisar) */}
            <div className="flex items-center justify-between gap-2 overflow-x-auto pb-1">
              <div className="flex items-center gap-1.5">
                {COGNITIVE_MODES.map(({ id, label, desc, Icon }) => {
                  const isModeActive = cognitiveMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      title={desc}
                      onClick={() => setCognitiveMode(id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition shrink-0 ${
                        isModeActive
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-border/70 bg-background/40 text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${isModeActive ? "text-primary" : "text-muted-foreground"}`} />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Seletor compacto de Gem quando já está dentro de uma conversa */}
              <div className="hidden sm:flex items-center gap-1 shrink-0">
                <span className="text-[11px] text-muted-foreground">Gem:</span>
                <select
                  value={selectedGemId}
                  onChange={(e) => setSelectedGemId(e.target.value as MaxGemId)}
                  className="text-xs rounded-lg px-2 py-1 bg-background border border-border text-foreground"
                >
                  {MAX_GEMS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex gap-2 items-end">
              <Textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                onInput={(e) => {
                  const t = e.target as HTMLTextAreaElement;
                  t.style.height = "auto";
                  t.style.height = `${Math.min(t.scrollHeight, 160)}px`;
                }}
                placeholder={
                  rodando
                    ? "O MAX está trabalhando nesta sessão — clique em 'Nova Sessão MAX' para abrir outra em paralelo"
                    : `Peça para o ${activeGem.name} pesquisar, pensar, planejar ou revisar...`
                }
                className="resize-none min-h-[46px] max-h-[160px] bg-background/80"
                rows={1}
                disabled={sending || rodando}
              />
              <Button
                onClick={() => void send()}
                disabled={!input.trim() || sending || rodando}
                size="icon"
                className="shrink-0 h-11 w-11 rounded-xl"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
