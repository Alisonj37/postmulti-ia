// A chave do cliente para usar o PostMulti IA de fora — pelo Claude, pelo
// ChatGPT, pelo Agente Hermes ou por qualquer cliente de MCP.
//
// Inclui o gerenciador completo do Agente Hermes: registro e autenticação com
// chaves de API restritas por escopo (hermes:read, hermes:write, hermes:delete)
// e Webhooks de eventos em tempo real para notificações reativas.

import { useCallback, useEffect, useState } from "react";
import { Plug, Loader2, Copy, Check, KeyRound, Trash2, AlertTriangle, Bot } from "lucide-react";
import { toast } from "sonner";
import { useContaContext } from "@/contexts/ContaContext";
import { apiFetch } from "@/lib/apiClient";
import { emData } from "@/lib/contasClient";
import { HermesAuthAndWebhooksManager } from "@/components/HermesAuthAndWebhooksManager";
import { UniversalSkillStudioPanel } from "@/components/UniversalSkillStudioPanel";

interface Estado {
  contas?: boolean;
  url?: string;
  token?: { prefixo: string; criadoEm: number } | null;
}

export default function MeuMcp() {
  const { contas, conta, carregando: carregandoConta } = useContaContext();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [novoToken, setNovoToken] = useState("");
  const [copiado, setCopiado] = useState("");

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const res = await apiFetch("/api/meu-mcp");
      const dados = (await res.json()) as Estado & { error?: string };
      if (res.ok) {
        setEstado(dados);
      } else {
        setEstado({
          contas: false,
          url: `${typeof window !== "undefined" ? window.location.origin : ""}/mcp-server`,
          token: null,
        });
      }
    } catch {
      setEstado({
        contas: false,
        url: `${typeof window !== "undefined" ? window.location.origin : ""}/mcp-server`,
        token: null,
      });
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (!carregandoConta) {
      void carregar();
    }
  }, [carregandoConta, contas, conta, carregar]);

  const copiar = async (texto: string, rotulo: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(rotulo);
      setTimeout(() => setCopiado(""), 2000);
    } catch {
      toast.error("Não deu para copiar. Selecione e copie à mão.");
    }
  };

  const gerar = async () => {
    if (estado?.token && !window.confirm("Gerar um token novo desliga o atual na hora. Continuar?")) return;
    try {
      const res = await apiFetch("/api/meu-mcp", { method: "POST" });
      const dados = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !dados.token) throw new Error(dados.error || "Falhou");
      setNovoToken(dados.token);
      await carregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não deu certo");
    }
  };

  const revogar = async () => {
    if (!window.confirm("Desligar o token? Quem estiver usando para de funcionar na hora.")) return;
    await apiFetch("/api/meu-mcp", { method: "DELETE" });
    setNovoToken("");
    await carregar();
    toast.success("Token desligado");
  };

  const caixa: React.CSSProperties = {
    background: "var(--gradient-card)",
    border: "1px solid var(--border-subtle)",
    borderRadius: "var(--radius-lg)",
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const mcpServerUrl = estado?.url || `${origin}/mcp-server`;
  const hermesGatewayUrl = `${origin}/hermes-agent`;

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center gap-2">
        <Plug className="w-5 h-5" style={{ color: "var(--accent-primary)" }} />
        <h1 className="text-xl font-bold" style={{ color: "var(--text-primary)" }}>
          Meu MCP &amp; Integração Agente Hermes
        </h1>
      </div>

      <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
        Conecte o PostMulti IA como servidor MCP ou registre o <strong>Agente Hermes</strong> com chaves de API restritas
        por escopo (leitura, escrita, exclusão) e Webhooks de eventos em tempo real — publicar, criar artigos SEO/AEO,
        gerar vídeos e disparar automações direto na sua conta.
      </p>

      {carregando && !estado ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin" style={{ color: "var(--text-muted)" }} />
        </div>
      ) : (
        <>
          <UniversalSkillStudioPanel activeToken={novoToken || undefined} />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 space-y-2" style={caixa}>
              <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Endereço do Servidor MCP Padrão
              </p>
              <div className="flex items-center gap-2">
                <code
                  className="flex-1 text-xs px-3 py-2 rounded-[var(--radius-md)] overflow-x-auto"
                  style={{ background: "var(--bg-elevated)", color: "var(--text-primary)" }}
                >
                  {mcpServerUrl}
                </code>
                <button
                  onClick={() => void copiar(mcpServerUrl, "url")}
                  className="p-2 rounded-[var(--radius-md)]"
                  style={{
                    background: "var(--bg-elevated)",
                    border: "1px solid var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {copiado === "url" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="p-4 space-y-2" style={caixa}>
              <p className="text-xs font-medium flex items-center gap-1.5" style={{ color: "var(--text-secondary)" }}>
                <Bot className="w-3.5 h-3.5" style={{ color: "var(--accent-primary)" }} />
                Gateway Dedicado do Agente Hermes
              </p>
              <div className="flex items-center gap-2">
                <code
                  className="flex-1 text-xs px-3 py-2 rounded-[var(--radius-md)] overflow-x-auto"
                  style={{ background: "var(--bg-elevated)", color: "var(--text-primary)" }}
                >
                  {hermesGatewayUrl}
                </code>
                <button
                  onClick={() => void copiar(hermesGatewayUrl, "hermes_url")}
                  className="p-2 rounded-[var(--radius-md)]"
                  style={{
                    background: "var(--bg-elevated)",
                    border: "1px solid var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {copiado === "hermes_url" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="p-4 space-y-2.5" style={{ ...caixa, border: "1px solid rgba(16, 185, 129, 0.35)" }}>
            <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "#34d399" }}>
              Como usar sua assinatura ChatGPT Plus sem gastar créditos de API (R$ 0,00)
            </p>
            <ol className="text-xs space-y-1.5 list-decimal list-inside leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              <li>
                Copie o <strong>Endereço do Servidor MCP Padrão</strong> acima (<code>{mcpServerUrl}</code>).
              </li>
              <li>
                Abra o seu <strong>ChatGPT Plus (chatgpt.com)</strong> e vá em{" "}
                <strong>Configurações → Conectores (ou Apps &amp; Conectores / Modo Desenvolvedor) → Adicionar Conector MCP</strong>.
              </li>
              <li>
                Cole a URL <code>{mcpServerUrl}</code>. O ChatGPT abrirá a tela de autorização OAuth do PostMulti IA — clique em{" "}
                <strong>Autorizar</strong> (ou use o Token Mestre abaixo caso seu cliente peça Bearer Token).
              </li>
              <li>
                Pronto! Agora você pode pedir direto dentro do seu ChatGPT Plus para{" "}
                <strong>criar posts no Content Studio, detectar nichos, publicar/agendar nos seus sites WordPress e gerar imagens/vídeos</strong>{" "}
                usando 100% o seu plano Plus, sem gastar 1 centavo de crédito de API!
              </li>
            </ol>
          </div>

          {novoToken && (
            <div className="p-4 space-y-3" style={{ ...caixa, border: "1px solid var(--accent-primary)" }}>
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--accent-primary)" }} />
                <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                  Guarde agora: este token não aparece de novo.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <code
                  className="flex-1 text-xs px-3 py-2 rounded-[var(--radius-md)] break-all"
                  style={{ background: "var(--bg-elevated)", color: "var(--text-primary)" }}
                >
                  {novoToken}
                </code>
                <button
                  onClick={() => void copiar(novoToken, "token")}
                  className="p-2 rounded-[var(--radius-md)] shrink-0"
                  style={{ background: "var(--gradient-accent)", color: "#fff" }}
                >
                  {copiado === "token" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {contas && conta && (
            <div className="p-4 space-y-3" style={caixa}>
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
                Token Mestre da Conta (Acesso Completo MCP)
              </p>
              {estado?.token ? (
                <>
                  <div className="flex items-center gap-2 text-sm" style={{ color: "var(--text-primary)" }}>
                    <KeyRound className="w-4 h-4" style={{ color: "var(--accent-primary)" }} />
                    <code>{estado.token.prefixo}</code>
                  </div>
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    Criado em {emData(estado.token.criadoEm)}.
                  </p>
                </>
              ) : (
                <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                  Você ainda não tem um token mestre de conta.
                </p>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={() => void gerar()}
                  className="rounded-[var(--radius-md)] px-4 py-2.5 text-sm font-medium"
                  style={{ background: "var(--gradient-accent)", color: "#fff" }}
                >
                  {estado?.token ? "Gerar um novo" : "Gerar token"}
                </button>
                {estado?.token && (
                  <button
                    onClick={() => void revogar()}
                    className="flex items-center gap-2 rounded-[var(--radius-md)] px-4 py-2.5 text-sm"
                    style={{ background: "var(--bg-elevated)", border: "1px solid #ef4444", color: "#ef4444" }}
                  >
                    <Trash2 className="w-4 h-4" />
                    Desligar
                  </button>
                )}
              </div>

              {estado?.token && (
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Gerar um novo desliga o atual na hora — dois tokens vivos seriam um deles esquecido em algum lugar.
                </p>
              )}
            </div>
          )}

          {/* Interface de Gerenciamento do Agente Hermes: Chaves Restritas + Webhooks em Tempo Real */}
          <HermesAuthAndWebhooksManager onTokenCreated={(token) => setNovoToken(token)} />

          <div className="p-4 space-y-2.5" style={caixa}>
            <p className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
              Comando Rápido CLI do Agente Hermes
            </p>
            <p className="text-[11px] font-mono break-all" style={{ color: "var(--text-muted)" }}>
              hermes mcp add postmulti --url &quot;{hermesGatewayUrl}&quot; --header &quot;Authorization: Bearer{" "}
              {novoToken || "pmia_hermes_SEU_TOKEN"}&quot;
            </p>
          </div>
        </>
      )}
    </div>
  );
}
