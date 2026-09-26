import { useState, useEffect, useCallback } from "react";
import {
  Eye, MousePointerClick, Heart, UserPlus, TrendingUp, TrendingDown,
  Loader2, AlertCircle, RefreshCw, Clock, AlertTriangle,
} from "lucide-react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, CartesianGrid, Legend,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import PlatformIcon from "@/components/PlatformIcon";
import EmptyState from "@/components/EmptyState";
import AvisoPerfilSemContas from "@/components/AvisoPerfilSemContas";
import { usePerfilSemContas } from "@/hooks/usePerfilSemContas";
import { apiFetch } from "@/lib/apiClient";
import DirectAnalyticsPanel from "@/components/DirectAnalyticsPanel";
import { fetchDirectAnalytics } from "@/services/directAnalyticsService";
import { pickAnalytics, type AnalyticsSource } from "@/services/mergedAnalytics";
import { useIdioma } from "@/contexts/IdiomaContext";


const tooltipStyle = {
  background: "hsl(228, 25%, 9%)",
  border: "1px solid hsl(228, 15%, 18%)",
  borderRadius: 8,
  color: "#fff",
};
const axisTick = { fill: "hsl(215, 15%, 55%)", fontSize: 11 };

const PLATFORM_COLORS: Record<string, string> = {
  instagram: "#E1306C",
  facebook: "#1877F2",
  tiktok: "#00f2ea",
  youtube: "#FF0000",
  linkedin: "#0A66C2",
  twitter: "#e7e9ea",
  pinterest: "#E60023",
};


const PLATFORM_LABELS: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  twitter: "X",
  pinterest: "Pinterest",
};

interface PostData {
  id: string;
  content: string;
  platform: string;
  publishedAt: string;
  reach: number;
  impressions: number;
  likes: number;
  comments: number;
  shares: number;
  engagement: number;
  engagementRate: number;
}

interface PlatformData {
  platform: string;
  accountName: string;
  impressions: number;
  reach: number;
  engagement: number;
  followers: number;
  followersGained: number;
  clicks: number;
  posts: PostData[];
  daily: { date: string; reach: number; engagement: number; impressions: number }[];
  error?: string;
}

interface AnalyticsData {
  noAccounts: boolean;
  error?: string;
  /** Server-side explanation when noAccounts is true for a non-obvious reason. */
  reason?: string;
  totals?: {
    impressions: number;
    reach: number;
    engagement: number;
    followers: number;
    followersGained: number;
    clicks: number;
    totalPosts: number;
  };
  changes?: {
    impressions: number;
    reach: number;
    engagement: number;
    clicks: number;
  };
  platformChanges?: Record<string, { impressions: number; reach: number; engagement: number }>;
  daily?: { date: string; reach: number; engagement: number; impressions: number }[];
  platforms?: Record<string, PlatformData>;
  topPosts?: PostData[];
  connectedAccounts?: { id: string; platform: string; name: string; picture?: string; status?: string }[];
  /** False when posts came back but carried no metric fields at all. */
  metricsAvailable?: boolean;
  metricsNote?: string;
  /** Which upstream endpoint answered, and its payload shape — for debugging. */
  metricsDiagnosis?: string;
  cachedAt?: string;
}

type PeriodFilter = "7d" | "14d" | "30d";

function KpiSkeleton() {
  return (
    <div className="glass rounded-xl p-4 space-y-2">
      <div className="flex items-center justify-between">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-4 w-4 rounded" />
      </div>
      <Skeleton className="h-8 w-28" />
      <Skeleton className="h-3 w-24" />
    </div>
  );
}

function ChartSkeleton({ height = 320 }: { height?: number }) {
  return (
    <div className="glass rounded-xl p-5 space-y-4">
      <Skeleton className="h-5 w-48" />
      <Skeleton className="w-full" style={{ height }} />
    </div>
  );
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString("pt-BR");
}

function filterDaily(
  daily: { date: string; reach: number; engagement: number; impressions: number }[],
  period: PeriodFilter
) {
  const days = period === "7d" ? 7 : period === "14d" ? 14 : 30;
  return daily.slice(-days);
}

interface AnalyticsProps {
  embedded?: boolean;
}

export default function Analytics({ embedded = false }: AnalyticsProps) {
  const { t } = useIdioma();
  const perfilSemContas = usePerfilSemContas();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [period, setPeriod] = useState<PeriodFilter>("30d");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [source, setSource] = useState<AnalyticsSource>("none");

  const fetchAnalytics = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      const urlParams = forceRefresh ? "?refresh=true" : "";
      const resp = await apiFetch(`/api/fetch-analytics${urlParams}`);
      if (!resp.ok) throw new Error(`Erro ${resp.status}`);
      const json: AnalyticsData = await resp.json();

      // A Zernio devolve 402 nesta conta e zera tudo. Quando não vier número
      // nenhum de lá, as contas diretas assumem — é o que a tela tem de real.
      const direct = await fetchDirectAnalytics({ days: 30, refresh: forceRefresh }).catch(() => null);
      const picked = pickAnalytics(json.totals, direct);
      setSource(picked.source);
      setData(
        picked.fallback
          ? {
              ...json,
              noAccounts: false,
              error: undefined,
              totals: { ...picked.fallback.totals },
              daily: picked.fallback.daily,
              platforms: picked.fallback.platforms,
              topPosts: picked.fallback.topPosts,
            }
          : json,
      );
      setLastUpdated(json.cachedAt ? new Date(json.cachedAt) : new Date());
      if (!json.noAccounts && !json.error) {
        if (forceRefresh) toast.success("✅ Dados atualizados!");
      }
    } catch (err) {
      console.error("Analytics fetch failed:", err);
      setData({ noAccounts: false, error: err instanceof Error ? err.message : "Erro ao carregar" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAnalytics(); }, [fetchAnalytics]);

  // Derive data for active tab
  const getActiveData = () => {
    if (!data || data.noAccounts || data.error) return null;
    if (activeTab === "all") {
      return {
        impressions: data.totals?.impressions ?? 0,
        reach: data.totals?.reach ?? 0,
        engagement: data.totals?.engagement ?? 0,
        followers: data.totals?.followers ?? 0,
        followersGained: data.totals?.followersGained ?? 0,
        clicks: data.totals?.clicks ?? 0,
        daily: data.daily ?? [],
        posts: data.topPosts ?? [],
        changes: data.changes ?? { impressions: 0, reach: 0, engagement: 0, clicks: 0 },
      };
    }
    const p = data.platforms?.[activeTab];
    if (!p) return null;
    const pc = data.platformChanges?.[activeTab];
    return {
      impressions: p.impressions,
      reach: p.reach,
      engagement: p.engagement,
      followers: p.followers,
      followersGained: p.followersGained,
      clicks: p.clicks,
      daily: p.daily,
      posts: p.posts,
      changes: pc ?? { impressions: 0, reach: 0, engagement: 0 },
    };
  };

  const activeData = getActiveData();
  const connectedPlatforms = data?.connectedAccounts
    ? [...new Set(data.connectedAccounts.map((a) => a.platform))]
    : [];

  // Expired token check
  const expiredAccounts = data?.connectedAccounts?.filter(a => a.status === "expired" || a.status === "error") || [];

  // Donut data
  const donutData = data?.platforms
    ? Object.entries(data.platforms).map(([key, p]) => ({
        name: PLATFORM_LABELS[key] || key,
        value: p.posts.length,
        fill: PLATFORM_COLORS[key] || "#888",
      }))
    : [];

  // Relative time
  const relativeTime = lastUpdated
    ? (() => {
        const diff = Math.floor((Date.now() - lastUpdated.getTime()) / 60000);
        if (diff < 1) return "agora";
        if (diff < 60) return `há ${diff} minuto${diff > 1 ? "s" : ""}`;
        return `há ${Math.floor(diff / 60)}h`;
      })()
    : null;

  if (!loading && data?.noAccounts) {
    return (
      <div className={embedded ? "space-y-6" : "mx-auto max-w-[1400px] space-y-6 p-4 md:p-6"}>
        <div>
          <h2 className="text-2xl font-bold text-foreground">{embedded ? "Desempenho detalhado" : "Analytics"}</h2>
          <p className="text-muted-foreground text-sm">{t("analytics.subtitulo")}</p>
        </div>
        {/* The server explains when the emptiness is a profile with no
            accounts — telling that user to "connect a network" is wrong. */}
        {perfilSemContas ? (
          <AvisoPerfilSemContas perfil={perfilSemContas} />
        ) : data.reason ? (
          <EmptyState title="Nenhuma conta neste perfil" description={data.reason} ctaLabel="Gerenciar perfis" ctaHref="/perfis" />
        ) : (
          <EmptyState
            title="Sem dados ainda"
            description={t("analytics.vazio")}
            ctaLabel="Criar primeiro post"
            ctaHref="/compose"
          />
        )}

        {/* The direct backends are independent of Zernio, so they still have
            numbers to show even when Zernio itself returns nothing. */}
        <DirectAnalyticsPanel />
      </div>
    );
  }

  return (
    <div className={embedded ? "space-y-6" : "space-y-6 p-6"}>
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold text-foreground">{embedded ? "Desempenho detalhado" : "Analytics"}</h2>
          <p className="text-muted-foreground text-sm flex items-center gap-2 flex-wrap">
            {source === "direct" ? "Métricas lidas direto de Meta, YouTube e LinkedIn" : "Métricas de desempenho por rede social"}
            {relativeTime && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground/70">
                <Clock className="w-3 h-3" /> Atualizado {relativeTime}
              </span>
            )}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => fetchAnalytics(true)} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </div>

      {/* Posts exist but the API sent no metric fields — say so, because a
          grid of zeros otherwise reads as "nobody saw your posts". Hidden
          once the direct accounts filled in real numbers below: the banner
          talks about "the zeros below", which stops being true then. */}
      {data?.metricsAvailable === false && source !== "direct" && (
        <div className="flex items-start gap-3 rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3">
          <AlertTriangle className="w-5 h-5 text-yellow-400 shrink-0 mt-0.5" />
          <div className="text-sm text-yellow-200">
            <p className="font-semibold mb-0.5">{t("analytics.zeros")}</p>
            <p className="text-yellow-200/80 text-xs leading-relaxed">
              {data.metricsNote ||
                "As publicações voltaram da API, mas sem nenhum campo de métrica. Verifique se as contas têm permissão de insights concedida na rede de origem."}
            </p>
            {/* The technical line: which endpoint answered and what it sent.
                Selectable so it can be copied straight into a bug report. */}
            {data.metricsDiagnosis && (
              <p
                className="mt-2 text-[11px] text-yellow-200/55 leading-relaxed break-words select-all"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {data.metricsDiagnosis}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Numbers straight from each network's API — the ones that don't
          depend on the Zernio plan. Placed above the Zernio charts because
          while /analytics answers 402 these are the only real data here. */}
      <DirectAnalyticsPanel />

      {/* Expired token banners */}
      {expiredAccounts.length > 0 && (
        <div className="space-y-2">
          {expiredAccounts.map((acc) => (
            <div key={acc.id} className="flex items-center gap-3 rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3">
              <AlertTriangle className="w-5 h-5 text-yellow-400 shrink-0" />
              <p className="text-sm text-yellow-200 flex-1">
                Token do <strong>{PLATFORM_LABELS[acc.platform] || acc.platform}</strong> expirado. Reconecte para ver seus dados.
              </p>
              <Button variant="outline" size="sm" onClick={() => (window.location.href = "/accounts")} className="border-yellow-500/40 text-yellow-300 hover:bg-yellow-500/20">
                Reconectar
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* Error banner */}
      {data?.error && !loading && (
        <div className="glass rounded-xl p-6 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-destructive mx-auto" />
          <p className="text-muted-foreground">{data.error}</p>
          <Button variant="outline" onClick={() => fetchAnalytics(true)}>Tentar novamente</Button>
        </div>
      )}

      {/* Platform tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-accent/30 border border-border flex-wrap h-auto gap-1 p-1">
          <TabsTrigger value="all" className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary">
            Todas
          </TabsTrigger>
          {connectedPlatforms.map((p) => {
            const account = data?.connectedAccounts?.find((a) => a.platform === p);
            return (
              <TabsTrigger
                key={p}
                value={p}
                className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary gap-1.5"
              >
                <PlatformIcon platform={p} size={18} />
                <span className="hidden sm:inline">{PLATFORM_LABELS[p] || p}</span>
                {account && (
                  <span className="text-[10px] text-muted-foreground hidden lg:inline">
                    {account.name}
                  </span>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {loading ? (
          <>
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
          </>
        ) : activeData ? (
          <>
            <KpiCard
              icon={Eye}
              label={t("painel.impressoes")}
              value={formatNumber(activeData.impressions)}
              change={activeData.changes?.impressions ?? 0}
              color="hsl(193, 100%, 50%)"
            />
            <KpiCard
              icon={MousePointerClick}
              label={t("painel.alcance")}
              value={formatNumber(activeData.reach)}
              change={activeData.changes?.reach ?? 0}
              color="hsl(24, 100%, 50%)"
            />
            <KpiCard
              icon={Heart}
              label={t("painel.engajamento")}
              value={formatNumber(activeData.engagement)}
              change={activeData.changes?.engagement ?? 0}
              subtitle={activeData.reach > 0 ? `Taxa: ${((activeData.engagement / activeData.reach) * 100).toFixed(1)}%` : undefined}
              color="hsl(330, 80%, 55%)"
            />
            <KpiCard
              icon={UserPlus}
              label={t("painel.seguidores")}
              value={formatNumber(activeData.followers)}
              subtitle={activeData.followersGained !== 0 ? `${activeData.followersGained >= 0 ? "+" : ""}${formatNumber(activeData.followersGained)} no período` : undefined}
              color="hsl(145, 63%, 49%)"
              up={activeData.followersGained >= 0}
            />
          </>
        ) : (
          <div className="col-span-full glass rounded-xl p-6 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-muted-foreground mx-auto" />
            <p className="text-sm text-muted-foreground">
              Não foi possível carregar dados do {PLATFORM_LABELS[activeTab] || activeTab}. Reconecte a conta.
            </p>
            <Button variant="outline" size="sm" onClick={() => (window.location.href = "/accounts")}>
              Reconectar
            </Button>
          </div>
        )}
      </div>

      {/* Line Chart */}
      {loading ? (
        <ChartSkeleton />
      ) : activeData && activeData.daily.length > 0 ? (
        <div className="glass rounded-xl p-5">
          <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
            <h2 className="font-semibold text-foreground">Desempenho — Linha do Tempo</h2>
            <div className="flex gap-1">
              {(["7d", "14d", "30d"] as PeriodFilter[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    period === p
                      ? "bg-primary/20 text-primary"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent/50"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={filterDaily(activeData.daily, period).map((d) => ({
              ...d,
              day: new Date(d.date).toLocaleDateString("pt-BR", { day: "numeric", month: "numeric" }),
            }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(228, 15%, 15%)" />
              <XAxis dataKey="day" tick={axisTick} axisLine={false} tickLine={false} interval="preserveStartEnd" />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(value: number, name: string) => [formatNumber(value), name]}
                labelFormatter={(label) => `Dia ${label}`}
              />
              <Legend wrapperStyle={{ color: "hsl(210, 20%, 90%)", fontSize: 12 }} />
              <Line type="monotone" dataKey="reach" name={t("painel.alcance")} stroke="hsl(193, 100%, 50%)" strokeWidth={2.5} dot={false} />
              <Line type="monotone" dataKey="engagement" name={t("painel.engajamento")} stroke="hsl(330, 80%, 55%)" strokeWidth={2.5} dot={false} />
              <Line type="monotone" dataKey="impressions" name={t("painel.impressoes")} stroke="hsl(24, 100%, 50%)" strokeWidth={2} dot={false} strokeDasharray="5 5" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Donut: posts by platform */}
        {loading ? (
          <ChartSkeleton height={280} />
        ) : donutData.length > 0 && activeTab === "all" ? (
          <div className="glass rounded-xl p-5">
            <h2 className="font-semibold text-foreground mb-4">Posts por Rede</h2>
            <div className="flex items-center gap-6">
              <ResponsiveContainer width="50%" height={220}>
                <PieChart>
                  <Pie data={donutData} innerRadius={55} outerRadius={85} paddingAngle={4} dataKey="value">
                    {donutData.map((entry, i) => (
                      <Cell key={i} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-3">
                {donutData.map((item) => (
                  <div key={item.name} className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full" style={{ background: item.fill }} />
                    <span className="text-sm text-foreground">{item.name}</span>
                    <span className="text-sm font-bold text-muted-foreground">{item.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {activeTab !== "all" && !loading && <div />}
      </div>

      {/* Top posts table */}
      {loading ? (
        <ChartSkeleton height={200} />
      ) : activeData && activeData.posts.length > 0 ? (
        <div className="glass rounded-xl p-5">
          <h2 className="font-semibold text-foreground mb-4">Posts com Melhor Desempenho</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="pb-2 pr-3 font-medium">Rede</th>
                  <th className="pb-2 pr-3 font-medium">{t("analytics.conteudo")}</th>
                  <th className="pb-2 pr-3 font-medium">Data</th>
                  <th className="pb-2 pr-3 font-medium text-right">Alcance</th>
                  <th className="pb-2 pr-3 font-medium text-right">Engajamento</th>
                  <th className="pb-2 font-medium text-right">Likes</th>
                </tr>
              </thead>
              <tbody>
                {activeData.posts.slice(0, 10).map((post, i) => (
                  <tr key={post.id || i} className="border-b border-border/50 hover:bg-accent/20 transition-colors">
                    <td className="py-2.5 pr-3">
                      <span className="inline-flex items-center gap-1.5">
                        <PlatformIcon platform={post.platform} size={20} />
                        <span className="text-xs text-muted-foreground">{PLATFORM_LABELS[post.platform] || post.platform}</span>
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 max-w-[200px] truncate text-foreground">
                      {post.content || "—"}
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground whitespace-nowrap">
                      {post.publishedAt
                        ? new Date(post.publishedAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
                        : "—"}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-medium text-foreground">
                      {formatNumber(post.reach)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-medium text-foreground">
                      {formatNumber(post.engagement)}
                    </td>
                    <td className="py-2.5 text-right font-medium text-foreground">
                      {formatNumber(post.likes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// --- KPI Card component ---
interface KpiCardProps {
  icon: typeof Eye;
  label: string;
  value: string;
  color: string;
  change?: number;
  subtitle?: string;
  up?: boolean;
}

function KpiCard({ icon: Icon, label, value, color, change, subtitle, up }: KpiCardProps) {
  const showChange = change !== undefined && change !== 0;
  const isPositive = change !== undefined ? change >= 0 : up !== false;

  return (
    <div
      className="glass rounded-xl p-4 space-y-2 transition-all duration-300 hover:scale-[1.02]"
      style={{ boxShadow: `0 0 24px ${color}15` }}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        <div className="flex items-center gap-2">
          {showChange && (
            <span
              className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${
                isPositive
                  ? "bg-green-500/15 text-green-400"
                  : "bg-red-500/15 text-red-400"
              }`}
            >
              {isPositive ? "+" : ""}{change}%
            </span>
          )}
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center"
            style={{ backgroundColor: `${color}18`, color }}
          >
            <Icon className="w-4 h-4" />
          </div>
        </div>
      </div>
      <p className="text-2xl font-bold text-foreground">{value}</p>
      {subtitle && (
        <div className={`flex items-center gap-1 text-xs ${up === false ? "text-red-400" : "text-green-400"}`}>
          {up === false ? <TrendingDown className="w-3 h-3" /> : <TrendingUp className="w-3 h-3" />}
          <span>{subtitle}</span>
        </div>
      )}
    </div>
  );
}
