import { useState, useEffect, useCallback } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Info,
  RefreshCw,
  Loader2,
  ShieldCheck,
  History,
} from "lucide-react";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  fetchSystemStatus,
  type SystemStatus,
  type CheckStatus,
  type StatusLevel,
} from "@/services/statusService";
import { Link } from "react-router-dom";
import { CabecalhoDaPagina } from "@/components/CascaDaPagina";
import TokenValidityMonitor from "@/components/TokenValidityMonitor";

const chartConfig = {
  disponibilidade: { label: "Disponibilidade", color: "hsl(142 71% 45%)" },
};

const OVERALL_META: Record<CheckStatus, { label: string; color: string; Icon: typeof CheckCircle2 }> = {
  ok: { label: "Saudável", color: "hsl(142 71% 45%)", Icon: CheckCircle2 },
  warn: { label: "Atenção", color: "hsl(38 92% 50%)", Icon: AlertTriangle },
  down: { label: "Com falha", color: "hsl(0 72% 51%)", Icon: XCircle },
};

const LEVEL_META: Record<StatusLevel, { label: string; className: string }> = {
  error: { label: "ERRO", className: "bg-red-500/15 text-red-400 border-red-500/30" },
  warning: { label: "AVISO", className: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30" },
  info: { label: "INFO", className: "bg-sky-500/15 text-sky-400 border-sky-500/30" },
};

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

export default function Status() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setStatus(await fetchSystemStatus());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao carregar o status");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const chartData =
    status?.uptime.days.map((d) => ({
      date: new Date(`${d.date}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
      disponibilidade: d.total > 0 ? Math.round((d.ok / d.total) * 1000) / 10 : 0,
    })) ?? [];

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const overall = OVERALL_META[status?.overall ?? "ok"];

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl">
      <CabecalhoDaPagina
        titulo="Painel de Status"
        subtitulo="Saúde da infraestrutura, problemas recentes e histórico de disponibilidade"
        Icone={Activity}
        acoes={
          <Button variant="outline" size="icon" onClick={() => load(true)} disabled={refreshing} title="Atualizar">
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          </Button>
        }
      />

      {/* Three headline cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="glass rounded-xl p-5">
          <p className="text-xs text-muted-foreground mb-2">Saúde da Infra</p>
          <div className="flex items-center gap-2">
            <overall.Icon className="w-6 h-6 shrink-0" style={{ color: overall.color }} />
            <span className="text-xl font-bold" style={{ color: overall.color }}>
              {overall.label}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            {status?.overall === "ok"
              ? "Todos os serviços operando"
              : `${status?.checks.filter((c) => c.status !== "ok").length ?? 0} serviço(s) precisando de atenção`}
          </p>
        </div>

        <div className="glass rounded-xl p-5">
          <p className="text-xs text-muted-foreground mb-2">Logs de Problemas</p>
          <p
            className="text-3xl font-bold"
            style={{ color: (status?.problems24h ?? 0) > 0 ? "hsl(38 92% 50%)" : "hsl(142 71% 45%)" }}
          >
            {status?.problems24h ?? 0}
          </p>
          <p className="text-xs text-muted-foreground mt-2">Avisos e erros nas últimas 24h</p>
        </div>

        <div className="glass rounded-xl p-5">
          <p className="text-xs text-muted-foreground mb-2">Histórico</p>
          <p className="text-3xl font-bold text-foreground">
            {status?.uptime.percent !== null && status?.uptime.percent !== undefined
              ? `${status.uptime.percent}%`
              : "—"}
          </p>
          <p className="text-xs text-muted-foreground mt-2">
            {status?.uptime.percent === null || status?.uptime.percent === undefined
              ? "Ainda coletando as primeiras medições"
              : `Disponibilidade — ${status.uptime.days.length} dia(s)`}
          </p>
        </div>
      </div>

      {/* Availability chart + service checks */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="glass rounded-xl p-5 lg:col-span-2">
          <h2 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2">
            <History className="w-5 h-5 text-primary" /> Disponibilidade
          </h2>
          {chartData.length === 0 ? (
            <p className="text-sm text-muted-foreground py-16 text-center">
              Sem medições ainda. O histórico é preenchido pela verificação automática que roda a cada poucos minutos.
            </p>
          ) : (
            <ChartContainer config={chartConfig} className="h-[240px] w-full">
              <AreaChart data={chartData} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="gradUptime" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(142 71% 45%)" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="hsl(142 71% 45%)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(228 15% 18%)" />
                <XAxis dataKey="date" tick={{ fill: "hsl(215 15% 55%)", fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fill: "hsl(215 15% 55%)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  unit="%"
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Area
                  type="monotone"
                  dataKey="disponibilidade"
                  stroke="hsl(142 71% 45%)"
                  strokeWidth={2}
                  fill="url(#gradUptime)"
                  dot={false}
                  activeDot={{ r: 4, fill: "hsl(142 71% 45%)" }}
                />
              </AreaChart>
            </ChartContainer>
          )}
        </div>

        <div className="glass rounded-xl p-5">
          <h2 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" /> Serviços
          </h2>
          <div className="space-y-3">
            {status?.checks.map((check) => {
              const meta = OVERALL_META[check.status];
              return (
                <div key={check.id} className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <meta.Icon className="w-4 h-4 shrink-0 mt-0.5" style={{ color: meta.color }} />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{check.label}</p>
                      <p className="text-xs text-muted-foreground break-words">{check.detail}</p>
                    </div>
                  </div>
                  {check.actionTo && check.actionLabel && (
                    <Button asChild variant="outline" size="sm" className="h-7 px-2 text-[11px] shrink-0">
                      <Link to={check.actionTo}>{check.actionLabel}</Link>
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <TokenValidityMonitor compact onRenewed={() => load(true)} />

      {/* Recent logs */}
      <div className="glass rounded-xl p-4 sm:p-5">
        <h2 className="text-lg font-bold text-foreground mb-4">Logs Recentes</h2>
        {!status?.events.length ? (
          <div className="py-10 text-center">
            <CheckCircle2 className="w-10 h-10 mx-auto mb-2 text-green-500/60" />
            <p className="text-sm text-muted-foreground">Nenhum problema registrado. Tudo funcionando.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {status.events.map((event) => {
              const meta = LEVEL_META[event.level] ?? LEVEL_META.info;
              return (
                <div
                  key={event.id}
                  className="flex flex-wrap sm:flex-nowrap items-start gap-2 sm:gap-3 py-2.5 border-b border-border last:border-0"
                >
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${meta.className}`}
                  >
                    {meta.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-foreground break-words">{event.message}</p>
                    <p className="text-xs text-muted-foreground">{event.source}</p>
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
                    {formatDateTime(event.at)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-border bg-accent/20 p-3 text-xs text-muted-foreground">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          A verificação dos serviços roda ao abrir esta página. O histórico de disponibilidade é alimentado pelo job
          agendado que já processa a fila de DMs — cada execução bem-sucedida vira uma medição.
          {status?.checkedAt && ` Última verificação: ${formatDateTime(status.checkedAt)}.`}
        </p>
      </div>
    </div>
  );
}
