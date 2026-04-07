import { useState, useEffect } from "react";
import { Eye, MousePointerClick, Heart, UserPlus, TrendingUp, TrendingDown, Loader2, AlertCircle, RefreshCw } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell, CartesianGrid, Legend } from "recharts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const tooltipStyle = {
  background: "hsl(228, 25%, 9%)",
  border: "1px solid hsl(228, 15%, 18%)",
  borderRadius: 8,
  color: "#fff",
};

const axisTick = { fill: "hsl(215, 15%, 55%)", fontSize: 11 };

const pieData = [
  { name: "Orgânico", value: 65, color: "hsl(193, 100%, 50%)" },
  { name: "Pago", value: 25, color: "hsl(24, 100%, 50%)" },
  { name: "Referral", value: 10, color: "hsl(145, 63%, 49%)" },
];

interface KpiData {
  title: string;
  value: number;
  icon: typeof Eye;
  trend: string;
  up: boolean;
}

interface TopPost {
  title: string;
  platform: string;
  reach: string;
  engagement: string;
}

interface PlatformEngData {
  name: string;
  value: number;
  fill: string;
}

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
      <Skeleton className={`w-full`} style={{ height }} />
    </div>
  );
}

export default function Analytics() {
  const [kpis, setKpis] = useState<KpiData[]>([]);
  const [last30Days, setLast30Days] = useState<Array<{ day: string; alcance: number; engajamento: number }>>([]);
  const [topPosts, setTopPosts] = useState<TopPost[]>([]);
  const [platformEngagement, setPlatformEngagement] = useState<PlatformEngData[]>([]);
  const [loading, setLoading] = useState(true);
  const [noAccounts, setNoAccounts] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function fetchAnalytics() {
    setLoading(true);
    setError(null);
    setNoAccounts(false);
    try {
      const resp = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/fetch-analytics`,
        {
          headers: {
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
          },
        }
      );

      if (!resp.ok) {
        throw new Error(`Erro ${resp.status}`);
      }

      const data = await resp.json();

      if (data.noAccounts) {
        setNoAccounts(true);
        return;
      }

      if (data.noData) {
        setError(data.reason || "Sem dados disponíveis");
        return;
      }

      // KPIs
      setKpis([
        { title: "Alcance Total", value: data.reach ?? 0, icon: Eye, trend: "", up: true },
        { title: "Engajamento", value: data.engagement ?? 0, icon: Heart, trend: "", up: true },
        { title: "Cliques", value: data.clicks ?? 0, icon: MousePointerClick, trend: "", up: true },
        { title: "Seguidores Novos", value: data.newFollowers ?? 0, icon: UserPlus, trend: "", up: data.newFollowers >= 0 },
      ]);

      // Daily chart
      if (data.daily?.length) {
        setLast30Days(data.daily.map((d: any) => ({
          day: new Date(d.date).toLocaleDateString("pt-BR", { day: "numeric", month: "numeric" }),
          alcance: d.reach ?? 0,
          engajamento: d.engagement ?? 0,
        })));
      }

      // Top posts
      if (data.topPosts?.length) {
        setTopPosts(data.topPosts);
      }

      // Platform engagement
      if (data.platformEngagement?.length) {
        setPlatformEngagement(data.platformEngagement);
      }
    } catch (err) {
      console.error("Analytics fetch failed:", err);
      setError(err instanceof Error ? err.message : "Erro ao carregar analytics");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchAnalytics();
  }, []);

  // No accounts empty state
  if (!loading && noAccounts) {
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
            Vá em <strong>Contas Conectadas</strong> e vincule suas redes sociais para começar a acompanhar o desempenho dos seus posts.
          </p>
          <Button variant="outline" onClick={() => window.location.href = "/accounts"}>
            Ir para Contas Conectadas
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Analytics</h1>
          <p className="text-muted-foreground text-sm">Métricas de desempenho por rede social</p>
        </div>
        <Button variant="outline" size="sm" onClick={fetchAnalytics} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </div>

      {error && !loading && (
        <div className="glass rounded-xl p-8 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-destructive mx-auto" />
          <p className="text-muted-foreground">{error}</p>
          <Button variant="outline" onClick={fetchAnalytics}>Tentar novamente</Button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {loading ? (
          <>
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
            <KpiSkeleton />
          </>
        ) : (
          kpis.map((k) => (
            <div key={k.title} className="glass rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{k.title}</span>
                <k.icon className="w-4 h-4 text-primary" />
              </div>
              <p className="text-2xl font-bold text-foreground">
                {k.value.toLocaleString("pt-BR")}
              </p>
              {k.trend && (
                <div className={`flex items-center gap-1 text-xs ${k.up ? "text-green-400" : "text-red-400"}`}>
                  {k.up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  <span>{k.trend} vs mês anterior</span>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Line chart */}
      {loading ? (
        <ChartSkeleton />
      ) : last30Days.length > 0 && (
        <div className="glass rounded-xl p-5">
          <h2 className="font-semibold text-foreground mb-4">Desempenho — Últimos 30 dias</h2>
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={last30Days}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(228, 15%, 15%)" />
              <XAxis dataKey="day" tick={axisTick} axisLine={false} tickLine={false} interval={4} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ color: "hsl(210, 20%, 90%)", fontSize: 12 }} />
              <Line type="monotone" dataKey="alcance" name="Alcance" stroke="hsl(193, 100%, 50%)" strokeWidth={2.5} dot={false} />
              <Line type="monotone" dataKey="engajamento" name="Engajamento" stroke="hsl(24, 100%, 50%)" strokeWidth={2.5} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Platform engagement */}
        {loading ? (
          <ChartSkeleton height={300} />
        ) : platformEngagement.length > 0 && (
          <div className="glass rounded-xl p-5">
            <h2 className="font-semibold text-foreground mb-4">Engajamento por Plataforma</h2>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={platformEngagement} layout="vertical">
                <XAxis type="number" tick={axisTick} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" tick={axisTick} axisLine={false} tickLine={false} width={80} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={20}>
                  {platformEngagement.map((entry, i) => (
                    <Cell key={i} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Traffic sources (static) */}
        <div className="glass rounded-xl p-5">
          <h2 className="font-semibold text-foreground mb-4">Fontes de Tráfego</h2>
          <div className="flex items-center gap-6">
            <ResponsiveContainer width="50%" height={220}>
              <PieChart>
                <Pie data={pieData} innerRadius={55} outerRadius={85} paddingAngle={4} dataKey="value">
                  {pieData.map((entry, i) => (
                    <Cell key={i} fill={entry.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="space-y-3">
              {pieData.map((item) => (
                <div key={item.name} className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full" style={{ background: item.color }} />
                  <span className="text-sm text-foreground">{item.name}</span>
                  <span className="text-sm font-bold text-muted-foreground">{item.value}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Top posts */}
        {!loading && topPosts.length > 0 && (
          <div className="glass rounded-xl p-5 lg:col-span-2">
            <h2 className="font-semibold text-foreground mb-4">Top Posts</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {topPosts.map((post, i) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-accent/30 hover:bg-accent/50 transition-colors">
                  <div>
                    <p className="text-sm font-medium text-foreground">{post.title}</p>
                    <p className="text-xs text-muted-foreground">{post.platform}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-primary">{post.reach}</p>
                    <p className="text-xs text-muted-foreground">{post.engagement} eng.</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
