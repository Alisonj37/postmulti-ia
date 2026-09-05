// A chave do cliente para usar o PostMulti IA de fora — pelo Claude, pelo
// ChatGPT, por qualquer cliente de MCP.
//
// O token aparece UMA vez. Depois disso nem o servidor consegue mostrá-lo, e a
// tela precisa deixar isso claro ANTES de a pessoa fechar a página — descobrir
// depois custa gerar outro e reconfigurar tudo de novo.

import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { Plug, Loader2, Copy, Check, KeyRound, Trash2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { useContaContext } from "@/contexts/ContaContext";
import { apiFetch } from "@/lib/apiClient";
import { emData } from "@/lib/contasClient";

interface Estado {
  url: string;
  token: { prefixo: string; criadoEm: number } | null;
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
      if (!res.ok) throw new Error(dados.error);
      setEstado(dados);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível carregar");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (contas && conta) carregar();
  }, [contas, conta, carregar]);

  if (!carregandoConta && (!contas || !conta)) return <Navigate to="/settings" replace />;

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

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      <div className="flex items-center gap-2">
        <Plug className="w-5 h-5" style={{ color: "var(--accent-primary)" }} />
        <h1 className="text-xl font-bold" style={{ color: "var(--text-primary)" }}>
          Conectar por MCP
        </h1>
      </div>

      <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
        Com este token o PostMulti IA vira uma ferramenta dentro do seu assistente — publicar, criar artigo, gerar
        vídeo, sem abrir o aplicativo. Ele trabalha <strong>na sua conta</strong>: suas chaves de API, seus canais, seu
        acervo.
      </p>

      {carregando && !estado ? (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin" style={{ color: "var(--text-muted)" }} />
        </div>
      ) : (
        <>
          <div className="p-4 space-y-2" style={caixa}>
            <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              Endereço do servidor
            </p>
            <div className="flex items-center gap-2">
              <code
                className="flex-1 text-xs px-3 py-2 rounded-[var(--radius-md)] overflow-x-auto"
                style={{ background: "var(--bg-elevated)", color: "var(--text-primary)" }}
              >
                {estado?.url}
              </code>
              <button
                onClick={() => copiar(estado?.url || "", "url")}
                className="p-2 rounded-[var(--radius-md)]"
                style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
              >
                {copiado === "url" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {novoToken && (
            // Só aparece no instante em que o token foi criado. Depois some, e
            // não some por descuido: o servidor não guarda o texto dele.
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
                  onClick={() => copiar(novoToken, "token")}
                  className="p-2 rounded-[var(--radius-md)] shrink-0"
                  style={{ background: "var(--gradient-accent)", color: "#fff" }}
                >
                  {copiado === "token" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          <div className="p-4 space-y-3" style={caixa}>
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
                Você ainda não tem um token.
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={gerar}
                className="rounded-[var(--radius-md)] px-4 py-2.5 text-sm font-medium"
                style={{ background: "var(--gradient-accent)", color: "#fff" }}
              >
                {estado?.token ? "Gerar um novo" : "Gerar token"}
              </button>
              {estado?.token && (
                <button
                  onClick={revogar}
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
        </>
      )}
    </div>
  );
}
