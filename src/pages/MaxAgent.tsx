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
  Image as ImageIcon,
  Video,
  FileText,
  Calendar,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/apiClient";
import { useIdioma } from "@/contexts/IdiomaContext";
import SeletorDeIdioma from "@/components/SeletorDeIdioma";
import { notifyProviderErrorIfQuotaRelated } from "@/services/aiService";
import ReactMarkdown from "react-markdown";
import {
  MAX_GEMS,
  MAX_SPECIALIST_PERSONAS,
  detectSpecialistPersonas,
  getMaxGem,
  type MaxAiProvider,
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

const AI_PROVIDERS: { id: MaxAiProvider; label: string; shortLabel: string; badge: string }[] = [
  { id: "auto", label: "⚡ Auto (ChatGPT + Gemini)", shortLabel: "Auto IA", badge: "Inteligente" },
  { id: "openai", label: "🤖 ChatGPT (OpenAI)", shortLabel: "ChatGPT", badge: "GPT-4o / DALL-E" },
  { id: "gemini", label: "✨ Google Gemini", shortLabel: "Gemini", badge: "Gemini 2.5 / 3.8 Flash" },
  { id: "openrouter", label: "🔀 OpenRouter", shortLabel: "OpenRouter", badge: "Multi-Model" },
];

const TOOL_LABELS: Record<string, string> = {
  list_sites: "Consultando sites WordPress conectados e nichos",
  list_wordpress_posts: "Lendo posts publicados no WordPress",
  get_wordpress_post: "Inspecionando conteúdo completo do post",
  list_wordpress_categories: "Mapeando categorias e nichos do site WordPress",
  create_wordpress_category: "Criando nova categoria no site WordPress",
  create_article: "Criando Post / Artigo completo via Content Studio",
  publish_article: "Publicando ou agendando artigo direto no site WordPress",
  update_wordpress_post: "Atualizando post no site WordPress",
  manage_content_strategy: "Detectando nichos, pilares editoriais e clusters",
  manage_content_calendar: "Agendando pautas no Calendário Editorial",
  manage_content_automations: "Configurando automação recorrente de conteúdo",
  manage_wordpress_interlinks: "Otimizando interlinks internos entre artigos",
  search_web: "Pesquisando informações e tendências na Web em tempo real",
  scrape_url: "Extraindo conteúdo da página (Web Scraping)",
  search_products: "Buscando produtos e preços nas lojas",
  list_affiliate_links: "Consultando catálogo de links de afiliado",
  save_affiliate_link: "Salvando link de afiliado no catálogo",
  list_media_library: "Verificando arquivos na Biblioteca de Mídia",
  upload_media: "Salvando mídia na Biblioteca do PostMulti IA",
  list_accounts: "Verificando contas sociais conectadas",
  list_meta_accounts: "Verificando páginas Facebook & Instagram",
  list_youtube_accounts: "Verificando canais do YouTube conectados",
  list_linkedin_accounts: "Verificando perfis e páginas do LinkedIn",
  list_tiktok_accounts: "Verificando contas do TikTok conectadas",
  create_post: "Publicando ou agendando post nas redes sociais",
  publish_to_meta: "Publicando/agendando no Facebook & Instagram",
  publish_to_youtube: "Publicando/agendando vídeo no YouTube",
  publish_to_linkedin: "Publicando no LinkedIn",
  publish_to_tiktok: "Publicando vídeo no TikTok",
  get_analytics: "Analisando métricas de desempenho e cliques",
  get_direct_analytics: "Consultando métricas diretas das redes sociais",
  generate_image: "Gerando imagem com IA (Gemini / ChatGPT / Kie.ai / FLUX)",
  generate_carousel: "Gerando carrossel visual de slides",
  generate_social_card: "Gerando cartões visuais para redes sociais",
  generate_criativos: "Gerando anúncios no Robô de Criativos",
  get_criativos_job: "Verificando imagens prontas do Robô de Criativos",
  reformat_image: "Adaptando formato da imagem com IA",
  generate_video: "Gerando vídeo com IA (Veo / Seedance)",
  generate_talking_video: "Gerando vídeo falado com Lip-Sync (Talking Objects)",
  generate_speech: "Gerando locução em áudio com IA",
  add_subtitles_to_video: "Queimando legendas sincronizadas no vídeo",
  edit_video: "Editando vídeo no estúdio FFmpeg",
  get_video_job: "Consultando renderização do Editor de Vídeo",
  generate_viral_script: "Estruturando roteiro de vídeo viral",
  generate_hyperframes_image: "Gerando imagem de cena para o Video Studio",
  generate_hyperframes_video: "Iniciando geração de cena em vídeo no Seedance",
  generate_hyperframes_narration: "Gerando locução e legendas no Video Studio",
  create_hyperframes_composition: "Montando projeto Motion Designer no Video Studio",
  render_video: "Renderizando vídeo MP4 final no Video Studio",
  get_render_status: "Verificando conclusão do vídeo renderizado",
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

interface ToolPreviewData {
  images: string[];
  videos: string[];
  audios: string[];
  links: { label: string; url: string }[];
  articleTitle?: string;
  scheduledAt?: string;
}

function extractToolPreviews(content: string): ToolPreviewData {
  const result: ToolPreviewData = { images: [], videos: [], audios: [], links: [] };
  try {
    const data = JSON.parse(content) as Record<string, unknown>;
    if (typeof data.imageUrl === "string" && data.imageUrl) result.images.push(data.imageUrl);
    if (typeof data.featured_image_url === "string" && data.featured_image_url) result.images.push(data.featured_image_url);
    if (Array.isArray(data.imageUrls)) {
      for (const u of data.imageUrls) if (typeof u === "string" && u) result.images.push(u);
    }
    if (Array.isArray(data.slides)) {
      for (const s of data.slides) {
        if (s && typeof s === "object" && typeof (s as { url?: unknown }).url === "string") {
          result.images.push((s as { url: string }).url);
        }
      }
    }
    if (Array.isArray(data.cards)) {
      for (const c of data.cards) {
        if (c && typeof c === "object" && typeof (c as { url?: unknown }).url === "string") {
          result.images.push((c as { url: string }).url);
        }
      }
    }
    if (typeof data.videoUrl === "string" && data.videoUrl) result.videos.push(data.videoUrl);
    if (typeof data.video_url === "string" && data.video_url) result.videos.push(data.video_url);
    if (typeof data.subtitled_video_url === "string" && data.subtitled_video_url) result.videos.push(data.subtitled_video_url);
    if (typeof data.remixed_video_url === "string" && data.remixed_video_url) result.videos.push(data.remixed_video_url);
    if (data.job && typeof data.job === "object") {
      const jobObj = data.job as Record<string, unknown>;
      if (typeof jobObj.url === "string" && jobObj.url) {
        if (/\.(mp4|webm|mov)(\?|$)/i.test(jobObj.url)) result.videos.push(jobObj.url);
        else result.images.push(jobObj.url);
      }
      if (typeof jobObj.outputUrl === "string" && jobObj.outputUrl) result.videos.push(jobObj.outputUrl);
    }
    if (typeof data.audioUrl === "string" && data.audioUrl) result.audios.push(data.audioUrl);
    if (typeof data.audio_url === "string" && data.audio_url) result.audios.push(data.audio_url);
    if (typeof data.title === "string" && data.title) result.articleTitle = data.title;
    if (typeof data.scheduled_at === "string" && data.scheduled_at) result.scheduledAt = data.scheduled_at;
    if (typeof data.url === "string" && data.url.startsWith("http") && !result.images.includes(data.url) && !result.videos.includes(data.url)) {
      result.links.push({ label: "Abrir publicação / recurso", url: data.url });
    }
    if (typeof data.link === "string" && data.link.startsWith("http")) {
      result.links.push({ label: "Ver post no site", url: data.link });
    }
  } catch {
    /* ignore non-JSON */
  }
  return result;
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
  const { idioma } = useIdioma();
  const [conversations, setConversations] = useState<MaxConversationSummary[]>([]);
  const [active, setActive] = useState<MaxConversation | null>(null);
  const [selectedGemId, setSelectedGemId] = useState<MaxGemId>("brain");
  const [cognitiveMode, setCognitiveMode] = useState<MaxCognitiveMode>("auto");
  const [aiProvider, setAiProvider] = useState<MaxAiProvider>("auto");
  const [input, setInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [sending, setSending] = useState(false);
  const [gavetaAberta, setGavetaAberta] = useState(false);
  const [expandedTools, setExpandedTools] = useState<Record<number, boolean>>({});
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [showZeroCostGuide, setShowZeroCostGuide] = useState(false);
  const [copiedMcpUrl, setCopiedMcpUrl] = useState(false);
  const [quickKeyInput, setQuickKeyInput] = useState("");
  const [quickKeyTarget, setQuickKeyTarget] = useState<"auto" | "gemini" | "openai" | "openrouter" | "kieai" | "byteplus">("auto");
  const [savingQuickKey, setSavingQuickKey] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const prevMsgCountRef = useRef<number>(0);
  const continuingRef = useRef<boolean>(false);

  const saveQuickKey = useCallback(async () => {
    const val = quickKeyInput.trim();
    if (!val || savingQuickKey) return;
    const detectedProvider =
      val.startsWith("AIza") || val.startsWith("AQ.")
        ? "gemini"
        : val.startsWith("sk-or-")
          ? "openrouter"
          : val.startsWith("sk-")
            ? "openai"
            : aiProvider === "gemini"
              ? "gemini"
              : aiProvider === "openrouter"
                ? "openrouter"
                : "openai";
    const providerKey = quickKeyTarget === "auto" ? detectedProvider : quickKeyTarget;
    setSavingQuickKey(true);
    try {
      const res = await apiFetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: providerKey, value: val }),
      });
      if (!res.ok) throw new Error("Não foi possível salvar a chave no servidor.");
      setQuickKeyInput("");
      if (providerKey === "gemini" || providerKey === "openai" || providerKey === "openrouter") {
        setAiProvider(providerKey);
      }
      setShowZeroCostGuide(false);
      const labelMap: Record<string, string> = {
        gemini: "✨ Google Gemini ativado no Agente MAX!",
        openrouter: "🔀 OpenRouter ativado no Agente MAX!",
        openai: "🤖 ChatGPT (OpenAI) ativado no Agente MAX!",
        kieai: "🎬 Kie.ai (Vídeo & Imagem) salvo com sucesso!",
        byteplus: "🎥 BytePlus Seedance salvo com sucesso!",
      };
      toast({
        title: labelMap[providerKey] || "✅ Chave de API salva com sucesso!",
        description: "Chave gravada no cofre do servidor. Você pode trocar ou adicionar outras APIs aqui ou em Configurações.",
      });
    } catch (e) {
      toast({
        title: "Erro ao salvar chave",
        description: e instanceof Error ? e.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setSavingQuickKey(false);
    }
  }, [quickKeyInput, quickKeyTarget, aiProvider, savingQuickKey]);

  const rodando = active?.status === "running";
  const activeGem = useMemo(
    () => getMaxGem(active?.gemId || selectedGemId),
    [active?.gemId, selectedGemId],
  );
  const ActiveGemIcon = GEM_ICONS[activeGem.id] || Brain;

  const detectedPersonas = useMemo(() => {
    if (input.trim()) return detectSpecialistPersonas(input);
    const lastUser = [...(active?.messages || [])].reverse().find((m) => m.role === "user");
    return detectSpecialistPersonas(lastUser?.content || "");
  }, [input, active?.messages]);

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

  const continueConversation = useCallback(async (id: string) => {
    if (continuingRef.current) return;
    continuingRef.current = true;
    try {
      const r = await apiFetch("/api/max-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "continue", conversationId: id }),
      });
      if (r.ok) {
        const d = (await r.json()) as { conversation?: MaxConversation };
        if (d.conversation) setActive(d.conversation);
      }
    } catch {
      /* ignore transient network error */
    } finally {
      continuingRef.current = false;
    }
  }, []);

  const openConversation = useCallback(
    async (id: string) => {
      try {
        const r = await apiFetch(`/api/max-agent?id=${encodeURIComponent(id)}`);
        if (!r.ok) return;
        const d = (await r.json()) as { conversation?: MaxConversation };
        if (d.conversation) {
          setActive(d.conversation);
          if (d.conversation.gemId) setSelectedGemId(d.conversation.gemId);
          if (d.conversation.cognitiveMode) setCognitiveMode(d.conversation.cognitiveMode);
          if (d.conversation.aiProvider) setAiProvider(d.conversation.aiProvider);

          // Se a conversa ainda está "running" e uma fatia de 20s já terminou sem resposta final,
          // avança a próxima fatia somente após 22s (evitando disparar chamadas paralelas à OpenAI!).
          const msgs = d.conversation.messages || [];
          const lastMsg = msgs[msgs.length - 1];
          const updatedAgeMs = Date.now() - new Date(d.conversation.updatedAt || 0).getTime();
          if (
            !sending &&
            d.conversation.status === "running" &&
            lastMsg &&
            (lastMsg.role === "tool" || lastMsg.role === "user") &&
            updatedAgeMs > 22000
          ) {
            void continueConversation(d.conversation.id);
          }
        }
      } catch {
        toast({ title: "Não consegui abrir a conversa", variant: "destructive" });
      }
    },
    [continueConversation, sending],
  );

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

  // Só rola automaticamente para o fim quando chega mensagem NOVA (para não puxar a tela
  // quando o usuário rolou para cima para ler algo enquanto digita no chat fixo!).
  useEffect(() => {
    const count = active?.messages.length || 0;
    if (count !== prevMsgCountRef.current) {
      prevMsgCountRef.current = count;
      if (scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    }
  }, [active?.messages.length, active?.id]);

  const sendText = useCallback(
    async (rawText: string, overrideGem?: MaxGemId, overrideMode?: MaxCognitiveMode) => {
      const texto = rawText.trim();
      if (!texto || sending) return;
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
              aiProvider,
              status: "running",
              error: undefined,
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
            aiProvider,
            autoApprove: true,
            language: idioma,
          }),
        });
        const d = (await r.json()) as { conversation?: MaxConversation; error?: string };
        if (!r.ok) {
          notifyProviderErrorIfQuotaRelated(
            d.error || `Erro ${r.status}`,
            aiProvider === "auto" ? "gemini" : aiProvider,
            r.status,
          );
          throw new Error(d.error || `Erro ${r.status}`);
        }
        if (d.conversation) {
          setActive(d.conversation);
          if (d.conversation.error) {
            notifyProviderErrorIfQuotaRelated(
              d.conversation.error,
              aiProvider === "auto" ? "gemini" : aiProvider,
            );
          }
          const msgs = d.conversation.messages || [];
          const lastMsg = msgs[msgs.length - 1];
          if (
            d.conversation.status === "running" &&
            lastMsg &&
            (lastMsg.role === "tool" || lastMsg.role === "user")
          ) {
            void continueConversation(d.conversation.id);
          }
        }
        void loadIndex();
      } catch (e) {
        setInput(texto);
        const msg = e instanceof Error ? e.message : "Erro desconhecido";
        notifyProviderErrorIfQuotaRelated(msg, aiProvider === "auto" ? "gemini" : aiProvider);
        if (/chave de IA/i.test(msg)) setShowZeroCostGuide(true);
        toast({
          title: "O Max não conseguiu começar",
          description: msg,
          variant: "destructive",
        });
        if (active) void openConversation(active.id);
      } finally {
        setSending(false);
      }
    },
    [sending, selectedGemId, cognitiveMode, aiProvider, idioma, active, loadIndex, openConversation, continueConversation],
  );

  const send = useCallback(async () => {
    await sendText(input);
  }, [input, sendText]);

  const parar = useCallback(async () => {
    if (!active) return;
    // Atualiza o estado visual na hora para destravar imediatamente
    setActive((prev) => (prev ? { ...prev, status: "stopped" } : prev));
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
    <div className="flex h-[calc(100dvh-60px)] max-h-[calc(100dvh-60px)] overflow-hidden bg-background">
      {/* Barra lateral de sessões no Desktop (Fixa na altura da tela) */}
      <aside className="hidden md:flex w-68 shrink-0 h-full flex-col border-r border-border bg-card/30 overflow-hidden">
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

      <div className="flex flex-col flex-1 min-w-0 h-full overflow-hidden">
        {/* Cabeçalho Profissional do MAX Brain & Gems — SEMPRE FIXO NO TOPO */}
        <div className="shrink-0 sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2.5 px-3 sm:px-6 py-2.5 border-b border-border bg-card/95 backdrop-blur-md">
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

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Seletor de Idioma Global do Agente MAX */}
            <SeletorDeIdioma compacto />

            {/* Seletor de Motor de IA: ChatGPT (OpenAI) / Google Gemini / Auto */}
            <div className="flex items-center gap-1 rounded-xl border border-border bg-background/70 p-1">
              {AI_PROVIDERS.map((p) => {
                const isSelected = aiProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setAiProvider(p.id)}
                    title={`${p.label} — ${p.badge}`}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                      isSelected
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Botão para conectar Plano ChatGPT Plus / Gemini Sem Créditos */}
            <button
              type="button"
              onClick={() => setShowZeroCostGuide((v) => !v)}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition inline-flex items-center gap-1.5 ${
                showZeroCostGuide
                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
              }`}
              title="Veja como usar sua assinatura ChatGPT Plus e Google Gemini sem gastar créditos extras"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Plano Plus / Sem Créditos
            </button>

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

        {/* Área central: Painel de Gems + Histórico de Mensagens (Rola de forma independente) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain" ref={scrollRef}>
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 space-y-5">
            {showZeroCostGuide && (
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/5 p-4 sm:p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
                      <Sparkles className="w-3.5 h-3.5" />
                      Como usar seu Plano ChatGPT Plus e Gemini sem gastar créditos (R$ 0,00)
                    </span>
                    <p className="text-xs text-muted-foreground">
                      A OpenAI cobra separado pelas chaves <code className="text-foreground">sk-...</code> da API, mas o{" "}
                      <strong className="text-foreground">PostMulti IA tem 3 caminhos gratuitos</strong> para você usar suas assinaturas sem pagar créditos por fora:
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowZeroCostGuide(false)}
                    className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded-lg border border-border/60"
                  >
                    Fechar
                  </button>
                </div>

                {/* Ativação Direta em 1 Clique aqui no Agente MAX (sem precisar sair da tela) */}
                <div className="rounded-xl border border-primary/35 bg-background/80 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">
                      ⚡ Colocar ou Trocar Chave de API direto aqui no Agente MAX:
                    </span>
                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href="https://aistudio.google.com/apikey"
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Pegar chave Grátis do Gemini (AIzaSy...)
                      </a>
                      <a
                        href="/settings"
                        className="text-[11px] font-semibold text-emerald-400 hover:underline inline-flex items-center gap-1"
                      >
                        Abrir Central de Todas as APIs →
                      </a>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={quickKeyTarget}
                      onChange={(e) => setQuickKeyTarget(e.target.value as typeof quickKeyTarget)}
                      className="h-9 rounded-md border border-border bg-card px-2.5 text-xs text-foreground shrink-0"
                    >
                      <option value="auto">🔍 Detectar automático (Gemini / OpenAI / OpenRouter)</option>
                      <option value="gemini">✨ Google Gemini (gemini-3.8-flash)</option>
                      <option value="openai">🤖 ChatGPT / OpenAI (sk-...)</option>
                      <option value="openrouter">🔀 OpenRouter (sk-or-...)</option>
                      <option value="kieai">🎬 Kie.ai (Vídeos &amp; Imagens)</option>
                      <option value="byteplus">🎥 BytePlus Seedance (Vídeo)</option>
                    </select>
                    <Input
                      type="password"
                      value={quickKeyInput}
                      onChange={(e) => setQuickKeyInput(e.target.value)}
                      placeholder="Cole aqui sua chave AIzaSy... (Gemini), sk-or-... (OpenRouter) ou sk-... (OpenAI)"
                      className="h-9 text-xs flex-1 bg-card"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={!quickKeyInput.trim() || savingQuickKey}
                      onClick={() => void saveQuickKey()}
                      className="h-9 px-4 text-xs font-semibold gap-1.5 shrink-0"
                    >
                      {savingQuickKey ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      Salvar / Trocar API
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Você pode escolher o serviço na lista ao lado e colar quantas chaves quiser (Gemini, ChatGPT, OpenRouter, Kie.ai ou BytePlus), ou gerenciar todas as 29 integrações na página <a href="/settings" className="text-primary underline font-medium">Configurações</a>.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Opção 1: ChatGPT Plus via Conector MCP */}
                  <div className="rounded-xl border border-border bg-card/80 p-3.5 space-y-2.5 flex flex-col justify-between">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-foreground">1. Usar seu ChatGPT Plus</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-semibold">
                          Via Conector MCP
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Conecte o PostMulti IA direto dentro do seu <strong className="text-foreground">chatgpt.com (Plano Plus)</strong> em{" "}
                        <em>Configurações → Conectores → Adicionar MCP</em>. Você conversa no seu ChatGPT Plus usando 100% sua assinatura e ele executa todas as ferramentas do PostMulti IA!
                      </p>
                    </div>
                    <div className="space-y-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const url = `${window.location.origin}/mcp-server`;
                          void navigator.clipboard.writeText(url);
                          setCopiedMcpUrl(true);
                          setTimeout(() => setCopiedMcpUrl(false), 2000);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition"
                      >
                        {copiedMcpUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedMcpUrl ? "URL MCP Copiada!" : "Copiar URL do Servidor MCP"}
                      </button>
                      <a
                        href="/meu-mcp"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-border hover:bg-accent/50 text-foreground text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Abrir página Meu MCP &amp; Token
                      </a>
                    </div>
                  </div>

                  {/* Opção 2: Google Gemini 100% Grátis no Google AI Studio */}
                  <div className="rounded-xl border border-border bg-card/80 p-3.5 space-y-2.5 flex flex-col justify-between">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-foreground">2. Gemini aqui no MAX</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-400 font-semibold">
                          Chave 100% Grátis
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Diferente da OpenAI, o Google oferece uma chave <code className="text-foreground">AIzaSy...</code>{" "}
                        <strong className="text-foreground">100% Gratuita (sem cartão e sem créditos)</strong> no Google AI Studio com até{" "}
                        <strong className="text-foreground">1.500 chamadas grátis por dia</strong> no Gemini 3.8 Flash!
                      </p>
                    </div>
                    <div className="space-y-1.5 pt-1">
                      <a
                        href="https://aistudio.google.com/apikey"
                        target="_blank"
                        rel="noreferrer"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Pegar Chave Grátis no Google AI
                      </a>
                      <a
                        href="/settings"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-border hover:bg-accent/50 text-foreground text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition"
                      >
                        Colar chave em Configurações
                      </a>
                    </div>
                  </div>

                  {/* Opção 3: Motor Nativo Grátis (Cloudflare Workers AI) */}
                  <div className="rounded-xl border border-border bg-card/80 p-3.5 space-y-2.5 flex flex-col justify-between">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-foreground">3. IA Nativa Inclusa</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 font-semibold">
                          Zero Configuração
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        No modo <strong className="text-foreground">Auto IA</strong>, mesmo sem nenhuma chave cadastrada, o Agente MAX usa gratuitamente o motor nativo do PostMulti IA (<strong className="text-foreground">Llama 3.3 70B</strong> para textos e <strong className="text-foreground">FLUX.1 Schnell</strong> para imagens).
                      </p>
                    </div>
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAiProvider("auto");
                          setShowZeroCostGuide(false);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Usar Modo Auto IA Grátis
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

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

                {/* Catálogo de Personas de Especialista por Plataforma (Ativação Automática + 1 Clique) */}
                <div className="rounded-xl border border-primary/25 bg-card/50 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-primary" />
                      <h3 className="text-xs font-semibold text-foreground">
                        Personas de Especialista por Plataforma (Aplicação Automática)
                      </h3>
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      Ao pedir post para LinkedIn, Facebook, Instagram, Pinterest, TikTok ou YouTube, o MAX aplica tom de voz, formatação e melhores práticas automaticamente
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {MAX_SPECIALIST_PERSONAS.map((persona) => {
                      const isAutoActive = detectedPersonas.some((p) => p.id === persona.id);
                      return (
                        <button
                          key={persona.id}
                          type="button"
                          onClick={() => {
                            setInput(persona.samplePrompt);
                            textareaRef.current?.focus();
                          }}
                          className={`rounded-xl border p-3 text-left transition space-y-1.5 ${
                            isAutoActive
                              ? "border-primary bg-primary/10 shadow-sm"
                              : "border-border/80 bg-background/40 hover:border-primary/50 hover:bg-primary/5"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-bold text-foreground truncate">
                              {persona.platformLabel}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/15 text-primary font-medium shrink-0">
                              {persona.badge}
                            </span>
                          </div>
                          <p className="text-[11px] font-medium text-foreground/90 truncate">
                            {persona.roleTitle}
                          </p>
                          <p className="text-[10px] text-muted-foreground line-clamp-2">
                            {persona.toneOfVoice}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Fluxo de Mensagens da Conversa */}
            {visiveis.map((m: MaxMessage, i: number) => {
              if (m.role === "tool") {
                const { texto, recusado } = toolSummary(m.content);
                const previews = extractToolPreviews(m.content);
                const hasPreviews =
                  previews.images.length > 0 ||
                  previews.videos.length > 0 ||
                  previews.audios.length > 0 ||
                  previews.links.length > 0 ||
                  Boolean(previews.articleTitle);
                const isExpanded = !!expandedTools[i];
                return (
                  <div
                    key={i}
                    className={`ml-11 rounded-xl border px-3.5 py-2.5 text-xs transition space-y-2.5 ${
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

                    {/* Previews Visuais Diretos (Imagens, Vídeos, Áudios, Artigos e Agendamentos) */}
                    {hasPreviews && !recusado && (
                      <div className="pt-1 space-y-2">
                        {previews.articleTitle && (
                          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-primary/10 border border-primary/25 text-foreground">
                            <FileText className="w-3.5 h-3.5 text-primary shrink-0" />
                            <span className="font-semibold truncate">{previews.articleTitle}</span>
                            {previews.scheduledAt && (
                              <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-primary">
                                <Calendar className="w-3 h-3" />
                                {previews.scheduledAt}
                              </span>
                            )}
                          </div>
                        )}

                        {previews.images.length > 0 && (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {previews.images.slice(0, 6).map((imgUrl, idx) => (
                              <div key={idx} className="group relative rounded-lg overflow-hidden border border-border bg-background/60">
                                <img
                                  src={imgUrl}
                                  alt={`Mídia gerada ${idx + 1}`}
                                  className="w-full h-36 object-cover"
                                  loading="lazy"
                                />
                                <a
                                  href={imgUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="absolute bottom-1.5 right-1.5 px-2 py-1 rounded bg-background/90 text-foreground text-[10px] font-medium inline-flex items-center gap-1 shadow"
                                >
                                  <ExternalLink className="w-2.5 h-2.5" />
                                  Abrir
                                </a>
                              </div>
                            ))}
                          </div>
                        )}

                        {previews.videos.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {previews.videos.slice(0, 4).map((vidUrl, idx) => (
                              <div key={idx} className="rounded-lg overflow-hidden border border-border bg-black/80 p-1.5 space-y-1">
                                <video src={vidUrl} controls className="w-full max-h-56 rounded" preload="metadata" />
                                <div className="flex items-center justify-between px-1">
                                  <span className="text-[10px] text-muted-foreground">Vídeo gerado pelo MAX</span>
                                  <a
                                    href={vidUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-[10px] text-primary hover:underline inline-flex items-center gap-1"
                                  >
                                    <ExternalLink className="w-2.5 h-2.5" />
                                    Baixar / Abrir
                                  </a>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {previews.audios.length > 0 && (
                          <div className="space-y-1">
                            {previews.audios.map((audUrl, idx) => (
                              <audio key={idx} src={audUrl} controls className="w-full h-8" />
                            ))}
                          </div>
                        )}

                        {previews.links.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {previews.links.map((lk, idx) => (
                              <a
                                key={idx}
                                href={lk.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/15 text-primary hover:bg-primary/25 font-medium text-[11px] transition"
                              >
                                <ExternalLink className="w-3 h-3" />
                                {lk.label}
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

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
              <div className="ml-11 rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground min-w-0">
                    <Loader2 className="w-4 h-4 animate-spin text-primary shrink-0" />
                    <span className="truncate">
                      {lastToolInProgress
                        ? friendlyToolName(lastToolInProgress)
                        : `${activeGem.name} está processando seu pedido...`}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => void parar()}
                    className="h-7 px-2.5 text-[11px] font-semibold gap-1.5 shrink-0"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Parar Agora
                  </Button>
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

        {/* Barra Inferior: Seletor de Modo Cognitivo + Entrada de Comando — SEMPRE FIXA NO RODAPÉ */}
        <div className="shrink-0 sticky bottom-0 z-20 border-t border-border bg-card/95 backdrop-blur-md p-2.5 sm:p-3.5">
          <div className="max-w-4xl mx-auto space-y-2">
            {/* Indicador Ao Vivo de Personas de Especialista Detectadas */}
            {detectedPersonas.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-primary/35 bg-primary/10 text-[11px]">
                <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="font-semibold text-foreground">
                  Persona de Especialista Ativa Automaticamente:
                </span>
                {detectedPersonas.map((p) => (
                  <span
                    key={p.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-background/80 border border-primary/40 text-primary font-semibold"
                  >
                    {p.platformLabel} ({p.badge})
                  </span>
                ))}
              </div>
            )}

            {/* Barra de Ações Diretas de Execução + Personas por Rede Social */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedGemId("creative");
                  setInput(
                    "Crie um vídeo completo de 60 segundos no HyperFrames Studio com voz, legendas sincronizadas e 6 imagens geradas em paralelo no Seedream com movimento contínuo de câmera (panLeft, panRight, panUp, panDown, kenBurns) sobre: ",
                  );
                  textareaRef.current?.focus();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-purple-500/50 bg-purple-500/15 hover:border-purple-400 text-[11px] font-semibold text-purple-300 transition shrink-0"
              >
                <Clapperboard className="w-3 h-3 text-purple-400" />
                <span>🎬 Vídeo 60s (Várias Imagens em Movimento)</span>
              </button>
              {MAX_SPECIALIST_PERSONAS.slice(0, 5).map((persona) => {
                const isDetected = detectedPersonas.some((p) => p.id === persona.id);
                return (
                  <button
                    key={persona.id}
                    type="button"
                    onClick={() => {
                      setInput(persona.samplePrompt);
                      textareaRef.current?.focus();
                    }}
                    title={`${persona.name}: ${persona.toneOfVoice}`}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition shrink-0 ${
                      isDetected
                        ? "border-primary bg-primary/20 text-primary"
                        : "border-primary/30 bg-primary/5 hover:border-primary/60 text-foreground/90"
                    }`}
                  >
                    <Sparkles className="w-3 h-3 text-primary" />
                    <span>Persona {persona.platformLabel}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setSelectedGemId("creative");
                  setInput(
                    "Crie um vídeo profissional no formato ideal do LinkedIn (16:9 corporativo ou 9:16 mobile) e publique em todas as minhas contas do LinkedIn sobre: ",
                  );
                  textareaRef.current?.focus();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-blue-500/40 bg-blue-500/10 hover:border-blue-400 text-[11px] font-semibold text-blue-300 transition shrink-0"
              >
                <Video className="w-3 h-3 text-blue-400" />
                <span>Vídeo/Post LinkedIn (Formato B2B)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedGemId("creative");
                  setInput("Gere uma imagem profissional no formato ideal da rede social sobre: ");
                  textareaRef.current?.focus();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border/70 bg-background/50 hover:border-primary/50 hover:text-primary text-[11px] font-medium text-muted-foreground transition shrink-0"
              >
                <ImageIcon className="w-3 h-3 text-cyan-400" />
                <span>Gerar Imagem IA</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedGemId("creative");
                  setInput("Crie um vídeo completo vertical 9:16 (Reels/TikTok/Shorts) sobre: ");
                  textareaRef.current?.focus();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border/70 bg-background/50 hover:border-primary/50 hover:text-primary text-[11px] font-medium text-muted-foreground transition shrink-0"
              >
                <Video className="w-3 h-3 text-purple-400" />
                <span>Gerar Vídeo IA / Motion</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedGemId("planner");
                  setInput("Crie um Post/Artigo normal completo via Content Studio e publique/agende no meu site WordPress sobre o tema: ");
                  textareaRef.current?.focus();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border/70 bg-background/50 hover:border-primary/50 hover:text-primary text-[11px] font-medium text-muted-foreground transition shrink-0"
              >
                <FileText className="w-3 h-3 text-emerald-400" />
                <span>Criar Post Content Studio &amp; Publicar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedGemId("researcher");
                  setInput("Analise meus sites WordPress conectados, detecte os nichos principais e sub-nichos relacionados e monte novas pautas SEO/AEO.");
                  textareaRef.current?.focus();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border/70 bg-background/50 hover:border-primary/50 hover:text-primary text-[11px] font-medium text-muted-foreground transition shrink-0"
              >
                <Search className="w-3 h-3 text-amber-400" />
                <span>Detectar Nichos Relacionados</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedGemId("planner");
                  setInput("Crie um artigo no meu site WordPress e agende automaticamente posts relacionados com imagem para minhas redes sociais conectadas sobre: ");
                  textareaRef.current?.focus();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border/70 bg-background/50 hover:border-primary/50 hover:text-primary text-[11px] font-medium text-muted-foreground transition shrink-0"
              >
                <Calendar className="w-3 h-3 text-primary" />
                <span>Agendamento Automático (Site + Redes)</span>
              </button>
            </div>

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
              <div className="hidden sm:flex items-center gap-2 shrink-0">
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
                    ? "Digite aqui a qualquer momento para enviar outra instrução ou clique em Parar..."
                    : `Peça para o ${activeGem.name} pesquisar, pensar, planejar ou revisar...`
                }
                className="resize-none min-h-[46px] max-h-[160px] bg-background/80"
                rows={1}
                disabled={sending}
              />
              {rodando && (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => void parar()}
                  title="Parar execução do MAX imediatamente"
                  className="shrink-0 h-11 px-3.5 rounded-xl font-semibold text-xs gap-1.5"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Parar</span>
                </Button>
              )}
              <Button
                onClick={() => void send()}
                disabled={!input.trim() || sending}
                size="icon"
                title={rodando ? "Interromper tarefa atual e enviar esta nova mensagem" : "Enviar mensagem"}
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
