// O painel do dono: quem se cadastrou, e o botão que libera.
//
// É a única tela do aplicativo que existe para o dono e não para o cliente. Ela
// governa ACESSO, e não o trabalho de ninguém — daqui não se lê post, nem
// chave, nem conteúdo de cliente algum.
//
// Feita para caber no celular, porque é de lá que o dono vai liberar quando o
// pagamento cair.

import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { Loader2, RefreshCw, Users, CheckCircle2, Clock, CalendarX, Ban, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useContaContext } from "@/contexts/ContaContext";
import ConfigWhatsappContato from "@/components/ConfigWhatsappContato";
import ConfigWhatsappAutomacao from "@/components/ConfigWhatsappAutomacao";
import { agirNaConta, emData, listarClientes, zerarUsoDoMes, type ContaNoPainel, type MotivoDaConta } from "@/lib/contasClient";

const SELO: Record<MotivoDaConta, { texto: string; cor: string; Icone: typeof Clock }> = {
  ativa: { texto: "Ativa", cor: "#22c55e", Icone: CheckCircle2 },
  "aguardando-liberacao": { texto: "Aguardando", cor: "var(--accent-primary)", Icone: Clock },
  vencida: { texto: "Vencida", cor: "#f59e0b", Icone: CalendarX },
  suspensa: { texto: "Suspensa", cor: "#ef4444", Icone: Ban },
};

/** O marcador de "ocupada" para a instalação, que não tem id de conta. */
const INSTALACAO = "\u0000instalacao";

const PLANOS = [
  { rotulo: "7 dias (teste)", dias: 7, plano: "teste" },
  { rotulo: "30 dias", dias: 30, plano: "mensal" },
  { rotulo: "365 dias", dias: 365, plano: "anual" },
];

export default function Clientes() {
  const { dono, carregando: carregandoConta } = useContaContext();
  const [clientes, setClientes] = useState<ContaNoPainel[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [ocupada, setOcupada] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setClientes(await listarClientes());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível carregar");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (dono) carregar();
  }, [dono, carregar]);

  // A rota do servidor já recusa quem não é dono; isto evita a tela piscar uma
  // lista vazia para um cliente curioso que digitou o endereço.
  if (!carregandoConta && !dono) return <Navigate to="/dashboard" replace />;

  const agir = async (rotulo: string, acao: Parameters<typeof agirNaConta>[0]) => {
    setOcupada(acao.contaId);
    try {
      await agirNaConta(acao);
      toast.success(rotulo);
      await carregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não deu certo");
    } finally {
      setOcupada(null);
    }
  };

  // `contaId` ausente zera o contador da INSTALAÇÃO — o de quem publica pelo
  // token mestre do MCP, que não pertence a conta nenhuma.
  const zerar = async (rotulo: string, contaId?: string) => {
    setOcupada(contaId ?? INSTALACAO);
    try {
      const { mes } = await zerarUsoDoMes(contaId);
      toast.success(`${rotulo} — ${mes} zerado`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não deu certo");
    } finally {
      setOcupada(null);
    }
  };

  const aguardando = clientes.filter((c) => c.veredito.motivo === "aguardando-liberacao").length;

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5" style={{ color: "var(--accent-primary)" }} />
          <h1 className="text-xl font-bold" style={{ color: "var(--text-primary)" }}>
            Clientes
          </h1>
          <span className="text-sm" style={{ color: "var(--text-muted)" }}>
            {clientes.length}
          </span>
        </div>
        <button
          onClick={carregar}
          className="flex items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-sm"
          style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
        >
          <RefreshCw className={`w-4 h-4 ${carregando ? "animate-spin" : ""}`} />
          Atualizar
        </button>
      </div>

      <ConfigWhatsappContato />
      <ConfigWhatsappAutomacao />

      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] px-4 py-3"
        style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)" }}
      >
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          Contador de publicações desta instalação — o seu, quando publica pelo MCP.
        </p>
        <button
          disabled={ocupada === INSTALACAO}
          onClick={() => zerar("Contador da instalação")}
          className="flex items-center gap-2 rounded-[var(--radius-md)] px-3 py-2 text-xs disabled:opacity-50"
          style={{ background: "var(--bg-card)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
        >
          {ocupada === INSTALACAO ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RotateCcw className="w-3.5 h-3.5" />
          )}
          Zerar o mês
        </button>
      </div>

      {aguardando > 0 && (
        <div
          className="rounded-[var(--radius-md)] px-4 py-3 text-sm"
          style={{ background: "var(--bg-elevated)", border: "1px solid var(--accent-primary)", color: "var(--text-secondary)" }}
        >
          {aguardando === 1 ? "1 pessoa aguardando liberação." : `${aguardando} pessoas aguardando liberação.`}
        </div>
      )}

      {carregando && clientes.length === 0 && (
        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin" style={{ color: "var(--text-muted)" }} />
        </div>
      )}

      {!carregando && clientes.length === 0 && (
        <p className="text-sm py-12 text-center" style={{ color: "var(--text-muted)" }}>
          Ninguém se cadastrou ainda.
        </p>
      )}

      {clientes.map((cliente) => {
        const selo = SELO[cliente.veredito.motivo] || SELO.suspensa;
        const trabalhando = ocupada === cliente.id;
        return (
          <div
            key={cliente.id}
            className="rounded-[var(--radius-lg)] p-4 space-y-3"
            style={{ background: "var(--gradient-card)", border: "1px solid var(--border-subtle)" }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold truncate" style={{ color: "var(--text-primary)" }}>
                  {cliente.nome}
                </p>
                <p className="text-xs truncate" style={{ color: "var(--text-muted)" }}>
                  {cliente.email}
                </p>
              </div>
              <span
                className="flex items-center gap-1.5 shrink-0 rounded-full px-2.5 py-1 text-xs font-medium"
                style={{ background: "var(--bg-elevated)", color: selo.cor, border: `1px solid ${selo.cor}` }}
              >
                <selo.Icone className="w-3.5 h-3.5" />
                {selo.texto}
              </span>
            </div>

            <div className="text-xs space-y-0.5" style={{ color: "var(--text-secondary)" }}>
              <p>Cadastrou-se em {emData(cliente.criadaEm)}</p>
              {cliente.expiraEm && (
                <p>
                  {cliente.veredito.motivo === "vencida" ? "Venceu" : "Vence"} em {emData(cliente.expiraEm)}
                  {cliente.plano ? ` · plano ${cliente.plano}` : ""}
                </p>
              )}
              {cliente.observacao && <p style={{ color: "var(--text-muted)" }}>Nota: {cliente.observacao}</p>}
            </div>

            <div className="flex flex-wrap gap-2">
              {PLANOS.map((p) => (
                <button
                  key={p.dias}
                  disabled={trabalhando}
                  onClick={() =>
                    agir(`${cliente.nome}: liberado por ${p.dias} dias`, {
                      acao: "liberar",
                      contaId: cliente.id,
                      dias: p.dias,
                      plano: p.plano,
                    })
                  }
                  className="rounded-[var(--radius-md)] px-3 py-2 text-xs font-medium disabled:opacity-50"
                  style={{ background: "var(--gradient-accent)", color: "#fff" }}
                >
                  {/* Renovar cedo SOMA ao que resta: liberar de novo nunca tira dias de ninguém. */}
                  {cliente.expiraEm ? `+${p.dias}d` : p.rotulo}
                </button>
              ))}

              {cliente.estado === "suspensa" ? (
                <button
                  disabled={trabalhando}
                  onClick={() => agir(`${cliente.nome}: reativado`, { acao: "reativar", contaId: cliente.id })}
                  className="rounded-[var(--radius-md)] px-3 py-2 text-xs disabled:opacity-50"
                  style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
                >
                  Reativar
                </button>
              ) : (
                <button
                  disabled={trabalhando}
                  onClick={() => {
                    const motivo = window.prompt("Motivo da suspensão (o cliente vê este texto):", "Pagamento em atraso.");
                    if (motivo === null) return;
                    agir(`${cliente.nome}: suspenso`, { acao: "suspender", contaId: cliente.id, observacao: motivo || undefined });
                  }}
                  className="rounded-[var(--radius-md)] px-3 py-2 text-xs disabled:opacity-50"
                  style={{ background: "var(--bg-elevated)", border: "1px solid #ef4444", color: "#ef4444" }}
                >
                  Suspender
                </button>
              )}

              <button
                disabled={trabalhando}
                onClick={() => zerar(`${cliente.nome}: contador`, cliente.id)}
                className="flex items-center gap-1.5 rounded-[var(--radius-md)] px-3 py-2 text-xs disabled:opacity-50"
                style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Zerar o mês
              </button>

              {trabalhando && <Loader2 className="w-4 h-4 animate-spin self-center" style={{ color: "var(--text-muted)" }} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}
