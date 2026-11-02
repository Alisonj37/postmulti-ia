import { useState, useRef, useEffect, useCallback } from "react";
import { Bot, Send, Sparkles, Minimize2, ExternalLink, Search, Brain, Compass, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import MarkdownSobDemanda from "@/components/MarkdownSobDemanda";
import { useLocation, useNavigate } from "react-router-dom";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { MaxAiProvider, MaxCognitiveMode } from "../../cf-shared/maxChat";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export default function MaxFloatingChat() {
  const { idioma } = useIdioma();
  const [open, setOpen] = useState(false);
  const [cognitiveMode, setCognitiveMode] = useState<MaxCognitiveMode>("auto");
  const [aiProvider, setAiProvider] = useState<MaxAiProvider>("auto");
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "🧠 **MAX Brain 4D ativo!** Conectado ao **ChatGPT** e **Google Gemini**. Posso **pesquisar**, **pensar**, **planejar**, **gerar imagens/vídeos** e **agendar posts**. Como posso ajudar?",
    },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const navigate = useNavigate();

  const isMaxPage = location.pathname === "/max";

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, open]);

  const sendMessage = useCallback(async () => {
    const text = input.trim();
    if (!text || isLoading) return;

    const userMsg: Message = { id: crypto.randomUUID(), role: "user", content: text };
    const allMsgs = [...messages.filter((m) => m.id !== "welcome"), userMsg];
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsLoading(true);

    let assistantContent = "";
    const assistantId = crypto.randomUUID();

    try {
      const apiMessages = allMsgs.map((m) => ({ role: m.role, content: m.content }));
      const { apiFetch } = await import("@/lib/apiClient");
      const resp = await apiFetch("/api/max-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: apiMessages,
          gemId: "brain",
          cognitiveMode,
          aiProvider,
          language: idioma,
        }),
      });

      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ error: "Erro" }));
        throw new Error(err.error || `Erro ${resp.status}`);
      }

      const reader = resp.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let idx: number;
        while ((idx = buffer.indexOf("\n")) !== -1) {
          let line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") continue;
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) {
              assistantContent += content;
              setMessages((prev) => {
                const last = prev[prev.length - 1];
                if (last?.id === assistantId) {
                  return prev.map((m, i) =>
                    i === prev.length - 1 ? { ...m, content: assistantContent } : m,
                  );
                }
                return [...prev, { id: assistantId, role: "assistant", content: assistantContent }];
              });
            }
          } catch {
            buffer = line + "\n" + buffer;
            break;
          }
        }
      }
    } catch (e) {
      toast({ title: "Erro", description: e instanceof Error ? e.message : "Erro desconhecido", variant: "destructive" });
      if (!assistantContent) {
        setMessages((prev) => [
          ...prev,
          { id: assistantId, role: "assistant", content: "Erro técnico. Tente novamente! 🔄" },
        ]);
      }
    } finally {
      setIsLoading(false);
    }
  }, [input, isLoading, messages, cognitiveMode, aiProvider, idioma]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  if (isMaxPage) return null;

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed bottom-6 right-6 z-50 w-14 h-14 rounded-full bg-gradient-to-br from-primary via-cyan-500 to-blue-600 shadow-lg shadow-primary/30 flex items-center justify-center hover:scale-110 transition-transform"
          title="Abrir MAX Brain"
        >
          <Bot className="w-6 h-6 text-primary-foreground" />
        </button>
      )}

      {open && (
        <div className="fixed bottom-6 right-6 z-50 w-[370px] h-[540px] bg-background border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-muted/30">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-primary via-cyan-500 to-blue-600 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-primary-foreground" />
            </div>
            <div className="flex-1 min-w-0">
              <span className="text-sm font-bold text-foreground">MAX Brain</span>
              <span className="text-[11px] text-primary ml-2 font-medium">Gems 4D</span>
            </div>
            <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background/60 p-0.5">
              {(
                [
                  ["auto", "Auto"],
                  ["openai", "GPT"],
                  ["gemini", "Gemini"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setAiProvider(id)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition ${
                    aiProvider === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px] gap-1"
              onClick={() => {
                setOpen(false);
                navigate("/max");
              }}
              title="Abrir Estúdio Completo de Gems"
            >
              <span>Estúdio</span>
              <ExternalLink className="w-3 h-3" />
            </Button>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setOpen(false)}>
              <Minimize2 className="w-3.5 h-3.5" />
            </Button>
          </div>

          {/* Barra rápida de modo cognitivo */}
          <div className="flex items-center gap-1 px-2.5 py-1.5 border-b border-border/60 bg-card/40 overflow-x-auto">
            {(
              [
                ["auto", "4D", Sparkles],
                ["research", "Pesquisar", Search],
                ["think", "Pensar", Brain],
                ["plan", "Planejar", Compass],
                ["review", "Revisar", CheckCircle2],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setCognitiveMode(id)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium transition shrink-0 ${
                  cognitiveMode === id
                    ? "bg-primary/15 text-primary border border-primary/40"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="w-2.5 h-2.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3" ref={scrollRef}>
            {messages.map((msg) => (
              <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[82%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground rounded-br-sm"
                      : "bg-muted/50 text-foreground rounded-bl-sm"
                  }`}
                >
                  {msg.role === "assistant" ? (
                    <div className="prose prose-xs dark:prose-invert max-w-none [&_p]:my-0.5 [&_ul]:my-0.5">
                      <MarkdownSobDemanda>{msg.content}</MarkdownSobDemanda>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  )}
                </div>
              </div>
            ))}
            {isLoading && messages[messages.length - 1]?.role === "user" && (
              <div className="flex justify-start">
                <div className="bg-muted/50 rounded-xl rounded-bl-sm px-3 py-2 text-xs text-muted-foreground">
                  MAX Brain está raciocinando...
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-border p-2 flex gap-1.5">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Peça para pesquisar, pensar, planejar ou revisar..."
              className="resize-none min-h-[36px] max-h-[80px] text-xs"
              rows={1}
              disabled={isLoading}
            />
            <Button
              onClick={() => void sendMessage()}
              disabled={!input.trim() || isLoading}
              size="icon"
              className="shrink-0 h-9 w-9"
            >
              <Send className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
