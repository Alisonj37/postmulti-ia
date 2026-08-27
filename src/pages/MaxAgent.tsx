// A tela do agente Max.
//
// O QUE MUDOU: o Max deixou de ser só conversa e passou a EXECUTAR — as mesmas
// 84 ferramentas do servidor MCP (ver functions/api/max-agent.ts). Três coisas
// que isso exige da tela:
//
//   1. Conversas de verdade, guardadas no servidor. O histórico antigo ficava
//      no localStorage: sumia ao trocar de navegador e não sobrevivia a uma
//      tarefa que continua rodando depois que a aba fecha.
//   2. Barra lateral. O pedido era deixar um chat trabalhando e abrir outro —
//      sem uma lista, não há como voltar para o que ficou trabalhando.
//   3. Consulta periódica. O laço roda no servidor; a tela precisa voltar para
//      buscar o andamento em vez de segurar uma conexão aberta (que morre ao
//      trocar de tela, junto com a tarefa).

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Send, Trash2, Sparkles, Plus, Wrench, ShieldAlert, Loader2, AlertTriangle, Menu, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "@/hooks/use-toast";
import { apiFetch } from "@/lib/apiClient";
import ReactMarkdown from "react-markdown";
import type { MaxConversation, MaxConversationSummary, MaxMessage } from "../../cf-shared/maxChat";

/** De quanto em quanto tempo a tela volta para ver se a tarefa andou. */
const POLL_MS = 2500;

const WELCOME = `🔥 **Fala! Eu sou o MAX.**

Eu enxergo tudo que é seu aqui dentro: os sites WordPress, as contas de Instagram, Facebook, YouTube, TikTok e LinkedIn, a biblioteca de mídia, seus links de afiliado e suas métricas.

Pergunte à vontade:
- *"quantos posts tem em cada um dos meus sites?"*
- *"que vídeos estão na pasta IA Falando?"*
- *"escreve a legenda e as hashtags desse vídeo para o Instagram"*
- *"acha o link de afiliado do fone XYZ e monta o plano do review"*

**Publicar e gerar mídia ficam nas telas próprias** — elas fazem o trabalho inteiro, com progresso na tela. Eu levanto os dados, escrevo o texto pronto e te digo exatamente onde colar.

Pode deixar uma conversa trabalhando e abrir outra.`;

function statusDot(status: string): string {
  if (status === "running") return "bg-amber-500 animate-pulse";
  if (status === "error") return "bg-red-500";
  if (status === "stopped") return "bg-muted-foreground";
  return "bg-muted-foreground/40";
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
  return { texto: content.length > 400 ? `${content.slice(0, 400)}…` : content, recusado: false };
}

/**
 * A lista de conversas.
 *
 * Vive num componente só porque aparece em DOIS lugares — fixa no computador e
 * dentro da gaveta no celular — e duas cópias divergiriam na primeira mudança.
 */
function ListaConversas({
  conversations,
  activeId,
  onNova,
  onAbrir,
  onApagar,
}: {
  conversations: MaxConversationSummary[];
  activeId?: string;
  onNova: () => void;
  onAbrir: (id: string) => void;
  onApagar: (id: string) => void;
}) {
  return (
    <>
      <div className="p-3">
        <Button className="w-full gap-2" onClick={onNova}>
          <Plus className="w-4 h-4" />
          Nova conversa
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
        {conversations.map((c) => (
          <div
            key={c.id}
            className={`group flex items-center gap-2 rounded-lg px-2 py-2 text-sm cursor-pointer ${
              activeId === c.id ? "bg-muted" : "hover:bg-muted/50"
            }`}
            onClick={() => onAbrir(c.id)}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${statusDot(c.status)}`} />
            <span className="flex-1 min-w-0 truncate">{c.title}</span>
            {/* No celular não existe passar o mouse por cima, então o botão de
                apagar fica sempre visível ali — escondê-lo atrás do hover é o
                mesmo que não existir no telefone. */}
            <button
              className="text-muted-foreground hover:text-destructive md:opacity-0 md:group-hover:opacity-100"
              title="Apagar conversa"
              onClick={(e) => {
                e.stopPropagation();
                onApagar(c.id);
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
        {conversations.length === 0 && (
          <p className="px-2 py-4 text-xs text-muted-foreground">Nenhuma conversa ainda.</p>
        )}
      </div>
    </>
  );
}

export default function MaxAgent() {
  const [conversations, setConversations] = useState<MaxConversationSummary[]>([]);
  const [active, setActive] = useState<MaxConversation | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [gavetaAberta, setGavetaAberta] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const rodando = active?.status === "running";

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
      if (d.conversation) setActive(d.conversation);
    } catch {
      toast({ title: "Não consegui abrir a conversa", variant: "destructive" });
    }
  }, []);

  useEffect(() => {
    void loadIndex();
  }, [loadIndex]);

  // Enquanto a tarefa roda no servidor, a tela volta para buscar o que andou.
  // É isso que permite sair da conversa e voltar depois: o andamento está lá,
  // não aqui.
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

  const send = useCallback(async () => {
    const texto = input.trim();
    if (!texto || sending || rodando) return;
    setSending(true);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";

    // Mostra o que foi pedido na hora; o servidor devolve a conversa oficial
    // logo em seguida.
    setActive((prev) =>
      prev ? { ...prev, status: "running", messages: [...prev.messages, { role: "user", content: texto }] } : prev,
    );

    try {
      const r = await apiFetch("/api/max-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: active?.id, message: texto }),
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
  }, [input, sending, rodando, active, loadIndex, openConversation]);

  /**
   * Para a tarefa em andamento.
   *
   * O estado volta na hora como "parado", em vez de esperar o laço perceber:
   * quem apertou parar precisa poder digitar já. A busca que estiver no meio
   * do caminho ainda termina — só ninguém mais espera por ela.
   */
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

  const visiveis = (active?.messages || []).filter(
    (m) => m.role !== "assistant" || m.content || m.toolCalls?.length,
  );

  return (
    <div className="flex h-full bg-background">
      {/* No computador a lista fica sempre à vista; no celular ela mora na
          gaveta, aberta pelo botão do cabeçalho. Ela estava só no computador —
          era por isso que, no telefone, o aplicativo não tinha nem lista de
          conversas nem botão de "nova conversa": a função existia e não havia
          como chegar nela. */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-border">
        <ListaConversas
          conversations={conversations}
          activeId={active?.id}
          onNova={() => setActive(null)}
          onAbrir={(id) => void openConversation(id)}
          onApagar={(id) => void remove(id)}
        />
      </aside>

      <Sheet open={gavetaAberta} onOpenChange={setGavetaAberta}>
        <SheetContent side="left" className="w-72 p-0 flex flex-col">
          <SheetHeader className="px-4 pt-4 pb-0 text-left">
            <SheetTitle>Conversas</SheetTitle>
          </SheetHeader>
          <ListaConversas
            conversations={conversations}
            activeId={active?.id}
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
        <div className="flex items-center gap-3 px-4 sm:px-6 py-3 border-b border-border">
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden shrink-0"
            title="Conversas"
            onClick={() => setGavetaAberta(true)}
          >
            <Menu className="w-5 h-5" />
          </Button>
          <div className="hidden sm:flex w-10 h-10 rounded-full bg-gradient-to-br from-primary to-cyan-400 items-center justify-center shrink-0">
            <Bot className="w-5 h-5 text-primary-foreground" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-foreground">MAX</h1>
              <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
                Assistente de consulta
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className={`w-2 h-2 rounded-full ${rodando ? "bg-amber-500 animate-pulse" : "bg-green-500"}`} />
              {rodando ? "Trabalhando — pode abrir outra conversa" : active?.status === "stopped" ? "Parado" : "Pronto"}
            </div>
          </div>
          {rodando && (
            <Button variant="outline" size="sm" className="gap-1.5 shrink-0" onClick={() => void parar()}>
              <Square className="w-3.5 h-3.5 fill-current" />
              Parar
            </Button>
          )}
        </div>


        <div className="flex-1 overflow-y-auto" ref={scrollRef}>
          <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 space-y-4">
            {!active && (
              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-cyan-400 flex items-center justify-center shrink-0 mt-1">
                  <Sparkles className="w-4 h-4 text-primary-foreground" />
                </div>
                <div className="max-w-[85%] rounded-2xl rounded-bl-md px-4 py-3 text-sm bg-muted/50">
                  <div className="prose prose-sm dark:prose-invert max-w-none [&_p]:my-1 [&_ul]:my-1 [&_li]:my-0.5">
                    <ReactMarkdown>{WELCOME}</ReactMarkdown>
                  </div>
                </div>
              </div>
            )}

            {visiveis.map((m: MaxMessage, i: number) => {
              if (m.role === "tool") {
                const { texto, recusado } = toolSummary(m.content);
                return (
                  <div
                    key={i}
                    className={`ml-11 rounded-lg px-3 py-2 text-xs font-mono whitespace-pre-wrap break-words ${
                      recusado ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : "bg-muted/40 text-muted-foreground"
                    }`}
                  >
                    {recusado && <ShieldAlert className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />}
                    {texto}
                  </div>
                );
              }

              const meu = m.role === "user";
              return (
                <div key={i} className={`flex gap-3 ${meu ? "flex-row-reverse" : ""}`}>
                  {!meu && (
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-cyan-400 flex items-center justify-center shrink-0 mt-1">
                      <Sparkles className="w-4 h-4 text-primary-foreground" />
                    </div>
                  )}
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      meu
                        ? "bg-primary text-primary-foreground rounded-br-md"
                        : "bg-muted/50 text-foreground rounded-bl-md"
                    }`}
                  >
                    {meu ? (
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    ) : (
                      <>
                        {m.content && (
                          <div className="prose prose-sm dark:prose-invert max-w-none [&_p]:my-1 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0.5">
                            <ReactMarkdown>{m.content}</ReactMarkdown>
                          </div>
                        )}
                        {/* Mostrar a ferramenta chamada não é enfeite: é como o
                            usuário confere que a ação aconteceu de verdade. */}
                        {m.toolCalls?.map((t) => (
                          <div key={t.id} className="flex items-center gap-1.5 mt-2 text-xs text-muted-foreground">
                            <Wrench className="w-3.5 h-3.5" />
                            <code>{t.name}</code>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                </div>
              );
            })}

            {active?.status === "stopped" && (
              <div className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm bg-muted text-muted-foreground">
                <Square className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Você parou esta consulta. Pode continuar digitando normalmente.</span>
              </div>
            )}

            {active?.status === "error" && (
              <div className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm bg-destructive/10 text-destructive">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{active.error || "A tarefa parou com erro."}</span>
              </div>
            )}

            {rodando && (
              <div className="ml-11 flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin" />
                MAX está trabalhando…
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-border p-4">
          <div className="max-w-3xl mx-auto flex gap-2">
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
                t.style.height = `${Math.min(t.scrollHeight, 150)}px`;
              }}
              placeholder={
                rodando
                  ? "O Max está trabalhando nesta conversa — abra outra para pedir algo em paralelo"
                  : "Pergunte sobre seus sites, contas e mídia — ou peça o texto pronto de um post"
              }
              className="resize-none min-h-[44px] max-h-[150px]"
              rows={1}
              disabled={sending || rodando}
            />
            <Button onClick={() => void send()} disabled={!input.trim() || sending || rodando} size="icon" className="shrink-0 h-11 w-11">
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
