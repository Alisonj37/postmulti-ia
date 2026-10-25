import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Cpu,
  Database,
  DollarSign,
  Gauge,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  clearContentStudioCache,
  fetchContentStudioControlData,
  resetContentStudioMetrics,
  subscribeToContentStudioMetrics,
  updateContentStudioPolicy,
  type ContentStudioControlSnapshot,
} from "@/services/contentStudioMetricsService";
import type {
  ContentStudioMetricEvent,
  PrioritizationMode,
  SeoAeoPolicy,
} from "../../cf-shared/contentStudioPrioritization";

const STAGE_LABELS: Record<ContentStudioMetricEvent["stage"], string> = {
  outline: "Pauta (Outline)",
  section: "Seção (H2)",
  article: "Artigo Curto",
  social: "Post Social",
};

const TIER_LABELS: Record<ContentStudioMetricEvent["modelTier"], string> = {
  premium: "Premium SEO/AEO",
  standard: "Standard SEO/AEO",
  economy: "Econômico",
  free: "Roteador Gratuito",
};

export function ContentStudioControlPanel() {
  const [snapshot, setSnapshot] = useState<ContentStudioControlSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [resettingMetrics, setResettingMetrics] = useState(false);
  const [filterIntent, setFilterIntent] = useState<"all" | "high" | "low" | "cache">("all");
  const [lastSyncAt, setLastSyncAt] = useState<string>("");

  const loadSnapshot = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const data = await fetchContentStudioControlData();
      setSnapshot(data);
      setLastSyncAt(
        new Date().toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
      );
    } finally {
      setLoading(false);
      if (!silent) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
    const unsubscribe = subscribeToContentStudioMetrics(() => {
      void loadSnapshot(true);
    });
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadSnapshot(true);
      }
    }, 8000);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [loadSnapshot]);

  const handlePolicyChange = async (
    patch: Partial<ContentStudioControlSnapshot["policy"]>,
    successMsg: string,
  ) => {
    if (!snapshot) return;
    setSavingPolicy(true);
    try {
      const updated = await updateContentStudioPolicy(patch);
      setSnapshot((prev) => (prev ? { ...prev, policy: updated } : prev));
      toast.success(successMsg);
    } catch {
      toast.error("Não foi possível atualizar a política do Content Studio");
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const updated = await clearContentStudioCache();
      setSnapshot((prev) => (prev ? { ...prev, policy: updated } : prev));
      toast.success(`Cache invalidado com sucesso (versão v${updated.cacheVersion})`);
    } catch {
      toast.error("Erro ao limpar o cache de prompts");
    } finally {
      setClearingCache(false);
    }
  };

  const handleResetMetrics = async () => {
    setResettingMetrics(true);
    try {
      await resetContentStudioMetrics();
      await loadSnapshot(true);
      toast.success("Histórico de telemetria do Content Studio zerado");
    } catch {
      toast.error("Erro ao zerar telemetria");
    } finally {
      setResettingMetrics(false);
    }
  };

  const filteredEvents = useMemo(() => {
    const list = snapshot?.summary.recentEvents ?? [];
    if (filterIntent === "high") return list.filter((e) => e.intent === "high");
    if (filterIntent === "low") return list.filter((e) => e.intent === "low");
    if (filterIntent === "cache") return list.filter((e) => e.cacheHit);
    return list;
  }, [snapshot?.summary.recentEvents, filterIntent]);

  if (loading || !snapshot) {
    return (
      <div className="glass rounded-xl p-5 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
          <span className="text-sm text-muted-foreground">
            Carregando telemetria e consumo de créditos do Content Studio...
          </span>
        </div>
      </div>
    );
  }

  const { policy, summary, quota } = snapshot;
  const quotaPercent =
    quota.teto && quota.teto > 0
      ? Math.min(100, Math.round((quota.usado / quota.teto) * 100))
      : 0;
  const totalEvaluatedTokens = summary.totalTokensUsed + summary.totalTokensSaved;
  const tokenSavingsRatio =
    totalEvaluatedTokens > 0
      ? Math.round((summary.totalTokensSaved / totalEvaluatedTokens) * 100)
      : 0;

  return (
    <section
      aria-label="Painel de Controle de Créditos e Performance do Content Studio"
      className="glass rounded-xl p-5 space-y-5 border border-primary/20"
    >
      {/* Cabeçalho com status em tempo real */}
      <div
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Gauge className="w-5 h-5 text-primary shrink-0" />
            <h2 className="text-base font-bold text-foreground tracking-tight">
              Content Studio — Controle de Créditos, Cache e Priorização SEO/AEO
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-mono text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              AO VIVO {lastSyncAt ? `· ${lastSyncAt}` : ""}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Roteamento inteligente de modelos por intenção de busca e cache determinístico no KV para reduzir tokens mantendo SEO/AEO completo em conteúdos comerciais.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void loadSnapshot(false)}
            disabled={refreshing}
            className="gap-1.5 text-xs h-8"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleClearCache}
            disabled={clearingCache}
            className="gap-1.5 text-xs h-8"
          >
            {clearingCache ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5 text-amber-400" />
            )}
            Invalidar Cache (v{policy.cacheVersion})
          </Button>
        </div>
      </div>

      {/* KPI Strip — 4 cartões com números tabulares */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Cota mensal de créditos de IA */}
        <div className="rounded-lg border border-border bg-accent/15 p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Créditos IA no Mês ({quota.mes})</span>
            <Zap className="w-3.5 h-3.5 text-primary" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-foreground">
              {quota.usado.toLocaleString("pt-BR")}
              <span className="text-xs font-normal text-muted-foreground">
                {" "}
                / {quota.teto === null ? "Ilimitado" : quota.teto.toLocaleString("pt-BR")}
              </span>
            </span>
            <span className="text-xs uppercase font-semibold text-primary">
              Plano {quota.faixa}
            </span>
          </div>
          {quota.teto !== null ? (
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-sm bg-accent/40 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    quotaPercent >= 85
                      ? "bg-red-500"
                      : quotaPercent >= 65
                        ? "bg-amber-400"
                        : "bg-primary"
                  }`}
                  style={{ width: `${quotaPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {Math.max(0, quota.teto - quota.usado)} gerações restantes · Cache HIT não debita cota
              </p>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Cota ilimitada ativa · Cache poupa tokens do provedor
            </p>
          )}
        </div>

        {/* 2. Economia de tokens */}
        <div className="rounded-lg border border-border bg-accent/15 p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Tokens Economizados</span>
            <TrendingDown className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-emerald-400">
              +{summary.totalTokensSaved.toLocaleString("pt-BR")}
            </span>
            <span className="text-xs text-emerald-400/90 font-semibold">
              {tokenSavingsRatio}% poupado
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
            Consumidos: {summary.totalTokensUsed.toLocaleString("pt-BR")} tok ({summary.totalInputTokens.toLocaleString("pt-BR")} in / {summary.totalOutputTokens.toLocaleString("pt-BR")} out)
          </p>
        </div>

        {/* 3. Custo estimado e economia em USD */}
        <div className="rounded-lg border border-border bg-accent/15 p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Custo de API vs. Economia</span>
            <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-foreground">
              ${summary.totalCostUsd.toFixed(4)}
            </span>
            <span className="text-xs text-emerald-400 font-semibold">
              -${summary.totalSavedUsd.toFixed(4)} poupado
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
            Econômico: {summary.byModelTier.economy + summary.byModelTier.free} · Standard/Premium: {summary.byModelTier.standard + summary.byModelTier.premium}
          </p>
        </div>

        {/* 4. Cache Hit Rate e Latência */}
        <div className="rounded-lg border border-border bg-accent/15 p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium">Taxa de Cache &amp; Latência</span>
            <Database className="w-3.5 h-3.5 text-primary" />
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
            <span className="text-xl font-bold text-foreground">
              {summary.cacheHitRate}%
            </span>
            <span className="text-xs text-muted-foreground">
              {summary.avgLatencyMs.toLocaleString("pt-BR")} ms méd.
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground font-mono tabular-nums">
            {summary.cacheHits} hits / {summary.cacheMisses} misses ({summary.totalRequests} chamadas)
          </p>
        </div>
      </div>

      {/* Priorização SEO/AEO por intenção + Controles de política */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Coluna de regras e ajustes (7 cols) */}
        <div className="lg:col-span-7 rounded-lg border border-border bg-accent/10 p-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-primary" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                Política de Roteamento de Modelos e SEO/AEO
              </h3>
            </div>
            {savingPolicy && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs mb-1 block">Modo de Priorização de Modelos</Label>
              <Select
                value={policy.prioritizationMode}
                onValueChange={(v) =>
                  void handlePolicyChange(
                    { prioritizationMode: v as PrioritizationMode },
                    "Modo de priorização de modelos atualizado",
                  )
                }
              >
                <SelectTrigger className="h-9 text-xs bg-accent/20 border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="smart">
                    Economia Inteligente (Forte na Pauta, Econômico nas Seções)
                  </SelectItem>
                  <SelectItem value="max_saver">
                    Máxima Economia (Sempre Luna / OpenRouter Grátis)
                  </SelectItem>
                  <SelectItem value="manual">
                    Manual (Usar modelo exato selecionado no estúdio)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs mb-1 block">Regra de Priorização SEO/AEO + GEO</Label>
              <Select
                value={policy.seoAeoPolicy}
                onValueChange={(v) =>
                  void handlePolicyChange(
                    { seoAeoPolicy: v as SeoAeoPolicy },
                    "Regra de priorização SEO/AEO atualizada",
                  )
                }
              >
                <SelectTrigger className="h-9 text-xs bg-accent/20 border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="high_intent_only">
                    Apenas Alta Intenção (Reviews, Comparativos e Guias Comerciais)
                  </SelectItem>
                  <SelectItem value="always">
                    Sempre aplicar SEO/AEO completo (Maior gasto de tokens)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs mb-1 block">TTL do Cache Determinístico no KV</Label>
              <Select
                value={String(policy.cacheTtlSeconds)}
                onValueChange={(v) =>
                  void handlePolicyChange(
                    { cacheTtlSeconds: Number(v) },
                    "TTL do cache ajustado",
                  )
                }
              >
                <SelectTrigger className="h-9 text-xs bg-accent/20 border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="3600">1 hora (Notícias rápidas)</SelectItem>
                  <SelectItem value="21600">6 horas (Recomendado)</SelectItem>
                  <SelectItem value="86400">24 horas (Pautas evergreen)</SelectItem>
                  <SelectItem value="604800">7 dias (Economia máxima)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={() =>
                  void handlePolicyChange(
                    { cacheEnabled: !policy.cacheEnabled },
                    policy.cacheEnabled
                      ? "Cache determinístico pausado"
                      : "Cache determinístico ativado",
                  )
                }
                className={`w-full h-9 px-3 rounded-lg border text-xs font-medium transition flex items-center justify-center gap-1.5 ${
                  policy.cacheEnabled
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border text-muted-foreground"
                }`}
              >
                <Database className="w-3.5 h-3.5 text-primary" />
                Cache de Prompts: {policy.cacheEnabled ? "Ativo (KV + Local)" : "Desativado"}
              </button>
            </div>
          </div>
        </div>

        {/* Coluna de resumo de intenção (5 cols) */}
        <div className="lg:col-span-5 rounded-lg border border-border bg-accent/10 p-4 flex flex-col justify-between space-y-3">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                Separação por Intenção Editorial
              </h3>
            </div>
            <p className="text-xs text-muted-foreground">
              O motor avalia modo, palavra-chave, produto e sinais comerciais antes de montar o prompt:
            </p>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5 space-y-1">
              <div className="flex items-center justify-between font-mono tabular-nums">
                <span className="font-semibold text-emerald-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> Alta Intenção (SEO/AEO + GEO)
                </span>
                <span className="text-foreground font-bold">{summary.highIntentCount} chamadas</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Reviews, comparativos e buscas de decisão (“melhor”, “vale a pena”, “preço”, “vs”, FAQs) recebem estrutura AEO completa, quickAnswer, takeaways e JSON-LD.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-accent/20 p-2.5 space-y-1">
              <div className="flex items-center justify-between font-mono tabular-nums">
                <span className="font-semibold text-foreground">
                  Baixa Intenção (Modo Enxuto)
                </span>
                <span className="text-muted-foreground font-bold">{summary.lowIntentCount} chamadas</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Notas rápidas, posts sociais e pautas informativas sem intenção comercial usam prompt compacto (-45% tokens de entrada) e modelo econômico.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Tabela de execuções em tempo real */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
              Execuções Recentes do Content Studio ({filteredEvents.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", "Todas"],
                ["high", "Alta Intenção (SEO/AEO)"],
                ["low", "Baixa Intenção (Econômico)"],
                ["cache", "Cache HIT"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterIntent(key)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition ${
                  filterIntent === key
                    ? "bg-primary text-primary-foreground"
                    : "bg-accent/25 text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}

            {summary.totalRequests > 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={handleResetMetrics}
                disabled={resettingMetrics}
                className="h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Zerar histórico
              </Button>
            )}
          </div>
        </div>

        {filteredEvents.length === 0 ? (
          <div className="rounded-lg border border-border/70 bg-accent/10 p-6 text-center space-y-1">
            <p className="text-xs font-medium text-foreground">
              Nenhuma chamada registrada neste filtro ainda.
            </p>
            <p className="text-[11px] text-muted-foreground">
              Assim que você gerar uma pauta, artigo, seção ou post social no Content Studio, o consumo de tokens, o modelo roteado e a economia de cache aparecerão aqui em tempo real.
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-border overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-accent/20 text-[11px] text-muted-foreground uppercase">
                  <th className="py-2 px-3 font-medium">Horário / Etapa</th>
                  <th className="py-2 px-3 font-medium">Tópico</th>
                  <th className="py-2 px-3 font-medium">Intenção &amp; SEO/AEO</th>
                  <th className="py-2 px-3 font-medium">Modelo Utilizado</th>
                  <th className="py-2 px-3 font-medium text-right">Tokens (In/Out)</th>
                  <th className="py-2 px-3 font-medium text-right">Economia</th>
                  <th className="py-2 px-3 font-medium text-right">Latência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 font-mono tabular-nums">
                {filteredEvents.slice(0, 12).map((ev) => {
                  const hora = new Date(ev.timestamp).toLocaleTimeString("pt-BR", {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  });
                  return (
                    <tr key={ev.id} className="hover:bg-accent/10 transition-colors">
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className="text-muted-foreground">{hora}</span>{" "}
                        <span className="font-sans font-medium text-foreground">
                          · {STAGE_LABELS[ev.stage]}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-sans max-w-[200px] truncate text-foreground" title={ev.topic}>
                        {ev.topic}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap font-sans">
                        {ev.seoAeoApplied ? (
                          <span className="text-emerald-400 font-medium">
                            Alta · SEO/AEO Ativo
                          </span>
                        ) : (
                          <span className="text-muted-foreground">
                            Baixa · Prompt Enxuto
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className="text-foreground">{ev.actualModel}</span>
                        <span className="block text-[10px] font-sans text-muted-foreground">
                          {TIER_LABELS[ev.modelTier]}
                          {ev.cacheHit ? " · CACHE HIT" : ""}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        {ev.cacheHit ? (
                          <span className="text-emerald-400">0 / 0 (Cache)</span>
                        ) : (
                          <span>
                            {ev.inputTokens.toLocaleString("pt-BR")} /{" "}
                            {ev.outputTokens.toLocaleString("pt-BR")}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap text-emerald-400">
                        +{ev.tokensSaved.toLocaleString("pt-BR")} tok
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap text-muted-foreground">
                        {ev.latencyMs.toLocaleString("pt-BR")} ms
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
