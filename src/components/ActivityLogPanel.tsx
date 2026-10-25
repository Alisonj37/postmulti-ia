import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  History,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Workflow,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  buildActivityLogCsv,
  clearActivityLog,
  fetchActivityLog,
  isHermesActivityEntry,
  subscribeToActivityLog,
  type ActivityCategory,
  type ActivityLogEntry,
  type ActivityLogSnapshot,
  type ActivityStatus,
} from "@/services/activityLogService";

const CATEGORY_LABELS: Record<ActivityCategory, string> = {
  post_creation: "Posts & Artigos",
  automation_trigger: "Automações",
  account_connection: "Contas & Chaves",
};

const ACTOR_LABELS: Record<ActivityLogEntry["actor"], string> = {
  user: "Usuário",
  automation: "Motor de Automação",
  mcp: "Agente MCP",
  hermes: "Agente Hermes",
};

const STATUS_LABELS: Record<ActivityStatus, string> = {
  success: "Sucesso",
  warning: "Atenção",
  error: "Falha",
};

function formatTimestamp(iso: string): { date: string; time: string } {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return { date: "--/--", time: "--:--:--" };
  }
  return {
    date: parsed.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
    }),
    time: parsed.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  };
}

export function ActivityLogPanel() {
  const [snapshot, setSnapshot] = useState<ActivityLogSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<"all" | ActivityCategory | "hermes_agent">("all");
  const [selectedStatus, setSelectedStatus] = useState<"all" | ActivityStatus>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(15);

  const loadActivityLog = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const data = await fetchActivityLog();
      setSnapshot(data);
    } finally {
      setLoading(false);
      if (!silent) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadActivityLog(true);
    const unsubscribe = subscribeToActivityLog(() => {
      void loadActivityLog(true);
    });
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadActivityLog(true);
      }
    }, 12000);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [loadActivityLog]);

  const filteredEntries = useMemo(() => {
    const entries = snapshot?.entries ?? [];
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((item) => {
      if (selectedCategory === "hermes_agent") {
        if (!isHermesActivityEntry(item)) return false;
      } else if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }
      if (selectedStatus !== "all" && item.status !== selectedStatus) {
        return false;
      }
      if (q) {
        const haystack = `${item.title} ${item.detail} ${item.platform || ""} ${item.action} ${ACTOR_LABELS[item.actor] || ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot?.entries, selectedCategory, selectedStatus, searchQuery]);

  const handleExportCsv = () => {
    if (filteredEntries.length === 0) {
      toast.error("Nenhuma atividade nos filtros atuais para exportar");
      return;
    }
    try {
      const csv = buildActivityLogCsv(filteredEntries);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.setAttribute("download", `postmulti-activity-log-${stamp}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`Exportado arquivo CSV com ${filteredEntries.length} registro(s)`);
    } catch {
      toast.error("Não foi possível exportar o arquivo CSV");
    }
  };

  const handleClearLog = async () => {
    setClearing(true);
    try {
      const reset = await clearActivityLog();
      setSnapshot(reset);
      setConfirmClear(false);
      toast.success("Registro de atividades limpo com sucesso");
    } catch {
      toast.error("Erro ao limpar o registro de atividades");
    } finally {
      setClearing(false);
    }
  };

  if (loading || !snapshot) {
    return (
      <div className="glass rounded-xl p-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
          <span className="text-sm text-muted-foreground">
            Carregando registro de atividades (Activity Log)...
          </span>
        </div>
      </div>
    );
  }

  const { summary } = snapshot;
  const displayedEntries = filteredEntries.slice(0, visibleLimit);

  return (
    <section
      aria-label="Registro de Atividades do Usuário (Activity Log)"
      className="glass rounded-xl p-5 space-y-5 border border-border"
    >
      {/* Cabeçalho e controles principais */}
      <div
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <History className="w-5 h-5 text-primary shrink-0" />
            <h2 className="text-base font-bold text-foreground tracking-tight">
              Registro de Atividades (Activity Log)
            </h2>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              · {summary.total} {summary.total === 1 ? "evento" : "eventos"}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Histórico auditável das ações realizadas na conta: criação e agendamento de posts, gatilhos de automação e conexões de contas ou chaves de API.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void loadActivityLog(false)}
            disabled={refreshing}
            className="gap-1.5 text-xs h-8"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleExportCsv}
            disabled={filteredEntries.length === 0}
            className="gap-1.5 text-xs h-8"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </Button>
          {summary.total > 0 && !confirmClear && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setConfirmClear(true)}
              disabled={clearing}
              className="gap-1.5 text-xs h-8 text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar
            </Button>
          )}
          {confirmClear && (
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="destructive"
                onClick={() => void handleClearLog()}
                disabled={clearing}
                className="text-xs h-8 px-2.5"
              >
                {clearing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Confirmar limpeza"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setConfirmClear(false)}
                disabled={clearing}
                className="text-xs h-8 px-2"
              >
                Cancelar
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* KPI Strip — 4 cartões com números tabulares */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-border bg-accent/15 p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Volume nas Últimas 24h</span>
            <Clock className="w-3.5 h-3.5 text-primary" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-foreground">
              {summary.last24h.toLocaleString("pt-BR")}
            </span>
            <span className="text-xs text-muted-foreground">
              de {summary.total.toLocaleString("pt-BR")} no total
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
            Sucesso: {summary.byStatus.success} · Atenção: {summary.byStatus.warning} · Falhas: {summary.byStatus.error}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-accent/15 p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Posts &amp; Artigos Criados</span>
            <FileText className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-foreground">
              {summary.byCategory.post_creation.toLocaleString("pt-BR")}
            </span>
            <span className="text-xs text-emerald-400">
              Publicações &amp; Agendamentos
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Redes sociais, carrosséis e artigos WordPress
          </p>
        </div>

        <div className="rounded-lg border border-border bg-accent/15 p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Gatilhos de Automação</span>
            <Workflow className="w-3.5 h-3.5 text-primary" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-foreground">
              {summary.byCategory.automation_trigger.toLocaleString("pt-BR")}
            </span>
            <span className="text-xs text-primary">
              Webhooks, Reposts &amp; DMs
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Disparos automáticos e alterações de regras
          </p>
        </div>

        <div className="rounded-lg border border-border bg-accent/15 p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Conexões &amp; Credenciais</span>
            <Link2 className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-foreground">
              {summary.byCategory.account_connection.toLocaleString("pt-BR")}
            </span>
            <span className="text-xs text-amber-400">
              OAuth, Sites &amp; Chaves API
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Integrações sociais, WordPress e chaves salvas
          </p>
        </div>
      </div>

      {/* Barra de filtros por categoria, status e busca */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filtro por categoria ou Agente Hermes">
          {(
            [
              ["all", `Todas (${summary.total})`],
              ["post_creation", `Posts & Artigos (${summary.byCategory.post_creation})`],
              ["automation_trigger", `Automações (${summary.byCategory.automation_trigger})`],
              ["account_connection", `Contas & Chaves (${summary.byCategory.account_connection})`],
              ["hermes_agent", `Agente Hermes (${summary.hermesCount ?? 0})`],
            ] as const
          ).map(([catKey, label]) => (
            <button
              key={catKey}
              type="button"
              role="tab"
              aria-selected={selectedCategory === catKey}
              onClick={() => {
                setSelectedCategory(catKey);
                setVisibleLimit(15);
              }}
              className={`px-2.5 py-1 rounded text-xs font-medium transition font-mono tabular-nums inline-flex items-center gap-1.5 ${
                selectedCategory === catKey
                  ? "bg-primary text-primary-foreground"
                  : "bg-accent/25 text-muted-foreground hover:text-foreground"
              }`}
            >
              {catKey === "hermes_agent" && <Bot className="w-3.5 h-3.5 shrink-0" />}
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded border border-border bg-accent/15 p-0.5">
            {(
              [
                ["all", "Todos"],
                ["success", "Sucesso"],
                ["warning", "Atenção"],
                ["error", "Falha"],
              ] as const
            ).map(([stKey, stLabel]) => (
              <button
                key={stKey}
                type="button"
                onClick={() => setSelectedStatus(stKey)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition ${
                  selectedStatus === stKey
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {stLabel}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-60">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar por ação, rede ou título..."
              className="h-8 pl-8 text-xs bg-accent/20 border-border"
            />
          </div>
        </div>
      </div>

      {/* Tabela de eventos */}
      {displayedEntries.length === 0 ? (
        <div className="rounded-lg border border-border/70 bg-accent/10 p-6 text-center space-y-1.5">
          <p className="text-xs font-medium text-foreground">
            Nenhuma atividade encontrada para os filtros selecionados.
          </p>
          <p className="text-[11px] text-muted-foreground">
            {summary.total === 0
              ? "Assim que você criar posts, acionar ou configurar automações, ou conectar contas e chaves de API, cada evento aparecerá registrado aqui em tempo real."
              : "Experimente limpar o campo de busca ou alternar a categoria selecionada acima."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-lg border border-border overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-accent/20 text-[11px] text-muted-foreground uppercase">
                  <th className="py-2.5 px-3 font-medium">Data &amp; Horário</th>
                  <th className="py-2.5 px-3 font-medium">Categoria &amp; Origem</th>
                  <th className="py-2.5 px-3 font-medium">Ação Realizada</th>
                  <th className="py-2.5 px-3 font-medium">Plataforma / Destino</th>
                  <th className="py-2.5 px-3 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {displayedEntries.map((entry) => {
                  const { date, time } = formatTimestamp(entry.timestamp);
                  return (
                    <tr key={entry.id} className="hover:bg-accent/10 transition-colors">
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono tabular-nums">
                        <span className="text-foreground font-medium">{date}</span>
                        <span className="text-muted-foreground"> · {time}</span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-medium text-foreground">
                          {CATEGORY_LABELS[entry.category]}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {ACTOR_LABELS[entry.actor] || entry.actor} ·{" "}
                          <span className="font-mono">{entry.action}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 max-w-[360px]">
                        <p className="font-medium text-foreground truncate" title={entry.title}>
                          {entry.title}
                        </p>
                        {entry.detail && (
                          <p
                            className="text-[11px] text-muted-foreground truncate mt-0.5"
                            title={entry.detail}
                          >
                            {entry.detail}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-muted-foreground">
                        {entry.platform || "Sistema"}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-right">
                        {entry.status === "success" && (
                          <span className="inline-flex items-center justify-end gap-1.5 text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            {STATUS_LABELS.success}
                          </span>
                        )}
                        {entry.status === "warning" && (
                          <span className="inline-flex items-center justify-end gap-1.5 text-amber-400 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            {STATUS_LABELS.warning}
                          </span>
                        )}
                        {entry.status === "error" && (
                          <span className="inline-flex items-center justify-end gap-1.5 text-destructive font-medium">
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                            {STATUS_LABELS.error}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredEntries.length > visibleLimit && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-muted-foreground font-mono tabular-nums">
                Exibindo {displayedEntries.length} de {filteredEntries.length} registros filtrados
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setVisibleLimit((prev) => prev + 20)}
                className="text-xs h-8"
              >
                Mostrar mais (+20)
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
