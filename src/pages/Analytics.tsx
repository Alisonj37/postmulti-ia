import { useState, useEffect, useCallback } from "react";
import {
  Eye, MousePointerClick, Heart, UserPlus, TrendingUp, TrendingDown,
  Loader2, AlertCircle, RefreshCw, Clock,
} from "lucide-react";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, CartesianGrid, Legend,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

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

const PLATFORM_ICONS: Record<string, string> = {
  instagram: "📸",
  facebook: "📘",
  tiktok: "🎵",
  youtube: "🎬",
  linkedin: "💼",
  twitter: "✖",
  pinterest: "📌",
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
  daily: { date: string; reach: number; engagement: number }[];
  error?: string;
}

interface AnalyticsData {
  noAccounts: boolean;
  error?: string;
  totals?: {
    impressions: number;
    reach: number;
    engagement: number;
    followers: number;
    followersGained: number;
    clicks: number;
    totalPosts: number;
  };
  daily?: { date: string; reach: number; engagement: number }[];
  platforms?: Record<string, PlatformData>;
  topPosts?: PostData[];
  connectedAccounts?: { id: string; platform: string; name: string; picture?: string }[];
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
  daily: { date: string; reach: number; engagement: number }[],
  period: PeriodFilter
) {
  const days = period === "7d" ? 7 : period === "14d" ? 14 : 30;
  return daily.slice(-days);
}

export default function Analytics() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [period, setPeriod] = useState<PeriodFilter>("30d");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch(`${SUPABASE_URL}/functions/v1/fetch-analytics`, {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      });
      if (!resp.ok) throw new Error(`Erro ${resp.status}`);
      const json: AnalyticsData = await resp.json();
      setData(json);
      setLastUpdated(new Date());
      if (!json.noAccounts && !json.error) {
        toast.success("Dados atualizados!");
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
      };
    }
    const p = data.platforms?.[activeTab];
    if (!p) return null;
    return {
      impressions: p.impressions,
      reach: p.reach,
      engagement: p.engagement,
      followers: p.followers,
      followersGained: p.followersGained,
      clicks: p.clicks,
      daily: p.daily,
      posts: p.posts,
    };
  };

  const activeData = getActiveData();
  const connectedPlatforms = data?.connectedAccounts
    ? [...new Set(data.connectedAccounts.map((a) => a.platform))]
    : [];

  // Donut data: posts by platform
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

  // No accounts state
  if (!loading && data?.noAccounts) {
    return (
      <div className="p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Analytics</h1>
          <p className="text-muted-foreground text-sm">Métricas de desempenho por rede social</p>
        </div>
        <div className="glass rounded-xl p-12 text-center space-y-4">
          <AlertCircle className="w-12 h-12 text-muted-foreground mx-auto" />
          <h2 className="text-lg font-semibold text-foreground">Conecte uma conta para ver métricas reais</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            Vá em <strong>Contas Conectadas</strong> e vincule suas redes sociais para começar a acompanhar o desempenho.
          </p>
          <Button variant="outline" onClick={() => (window.location.href = "/accounts")}>
            Ir para Contas Conectadas
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Analytics</h1>
          <p className="text-muted-foreground text-sm flex items-center gap-2">
            Métricas de desempenho por rede social
            {relativeTime && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground/70">
                <Clock className="w-3 h-3" /> Atualizado {relativeTime}
              </span>
            )}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={fetchAnalytics} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </div>

      {/* Error banner */}
      {data?.error && !loading && (
        <div className="glass rounded-xl p-6 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-destructive mx-auto" />
          <p className="text-muted-foreground">{data.error}</p>
          <Button variant="outline" onClick={fetchAnalytics}>Tentar novamente</Button>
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
                <span>{PLATFORM_ICONS[p] || "🌐"}</span>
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
              label="Impressões"
              value={formatNumber(activeData.impressions)}
              color="hsl(193, 100%, 50%)"
            />
            <KpiCard
              icon={MousePointerClick}
              label="Alcance"
              value={formatNumber(activeData.reach)}
              color="hsl(24, 100%, 50%)"
            />
            <KpiCard
              icon={Heart}
              label="Engajamento"
              value={formatNumber(activeData.engagement)}
              subtitle={activeData.reach > 0 ? `Taxa: ${((activeData.engagement / activeData.reach) * 100).toFixed(1)}%` : undefined}
              color="hsl(330, 80%, 55%)"
            />
            <KpiCard
              icon={UserPlus}
              label="Seguidores"
              value={formatNumber(activeData.followers)}
              subtitle={activeData.followersGained !== 0 ? `${activeData.followersGained >= 0 ? "+" : ""}${formatNumber(activeData.followersGained)} no período` : undefined}
              color="hsl(145, 63%, 49%)"
              up={activeData.followersGained >= 0}
            />
          </>
        ) : (
          <div className="col-span-full glass rounded-xl p-6 text-center">
            <p className="text-sm text-muted-foreground">
              Não foi possível carregar dados de {PLATFORM_LABELS[activeTab] || activeTab}.
              Tente reconectar a conta.
            </p>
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
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ color: "hsl(210, 20%, 90%)", fontSize: 12 }} />
              <Line type="monotone" dataKey="reach" name="Alcance" stroke="hsl(193, 100%, 50%)" strokeWidth={2.5} dot={false} />
              <Line type="monotone" dataKey="engagement" name="Engajamento" stroke="hsl(330, 80%, 55%)" strokeWidth={2.5} dot={false} />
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

        {/* Empty space for layout when donut is hidden */}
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
                  <th className="pb-2 pr-3 font-medium">Conteúdo</th>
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
                        <span>{PLATFORM_ICONS[post.platform] || "🌐"}</span>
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
  subtitle?: string;
  up?: boolean;
}

function KpiCard({ icon: Icon, label, value, color, subtitle, up }: KpiCardProps) {
  return (
    <div
      className="glass rounded-xl p-4 space-y-2 transition-all duration-300 hover:scale-[1.02]"
      style={{ boxShadow: `0 0 24px ${color}15` }}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center"
          style={{ backgroundColor: `${color}18`, color }}
        >
          <Icon className="w-4 h-4" />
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
