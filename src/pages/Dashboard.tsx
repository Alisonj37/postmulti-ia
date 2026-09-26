import { useState, useEffect, useCallback } from "react";
import { Eye, Heart, MousePointerClick, ThumbsUp, Users, Plus, TrendingUp, Clock, Loader2, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid } from "recharts";
import MetricCard from "@/components/dashboard/MetricCard";
import PlatformDonut from "@/components/dashboard/PlatformDonut";
import RecentActivity from "@/components/dashboard/RecentActivity";
import EmptyState from "@/components/EmptyState";
import AvisoPerfilSemContas from "@/components/AvisoPerfilSemContas";
import { usePerfilSemContas } from "@/hooks/usePerfilSemContas";
import { apiFetch } from "@/lib/apiClient";
import { fetchDirectAnalytics } from "@/services/directAnalyticsService";
import { pickAnalytics, type AnalyticsSource } from "@/services/mergedAnalytics";
import { useIdioma } from "@/contexts/IdiomaContext";

const periods = ["7d", "14d", "30d"] as const;

const PLATFORM_META: Record<string, { label: string; color: string }> = {
  instagram: { label: "Instagram", color: "#E1306C" },
  facebook: { label: "Facebook", color: "#1877F2" },
  tiktok: { label: "TikTok", color: "#00F2EA" },
  youtube: { label: "YouTube", color: "#FF0000" },
  linkedin: { label: "LinkedIn", color: "#0A66C2" },
  twitter: { label: "X", color: "#8B93A1" },
  pinterest: { label: "Pinterest", color: "#E60023" },
};

const chartConfig: ChartConfig = {
  alcance: { label: "Alcance", color: "hsl(193 100% 50%)" },
  engajamento: { label: "Engajamento", color: "#E1306C" },
};

interface Totals {
  impressions: number;
  reach: number;
  engagement: number;
  followers: number;
  followersGained: number;
  clicks: number;
  likes: number;
}
interface Changes {
  impressions: number;
  reach: number;
  engagement: number;
  clicks: number;
}
interface DailyPoint {
  date: string;
  reach: number;
  engagement: number;
  impressions: number;
}
interface AnalyticsData {
  noAccounts?: boolean;
  totals?: Totals;
  changes?: Changes;
  daily?: DailyPoint[];
}
interface RawPost {
  _id?: string;
  id?: string;
  content?: string;
  caption?: string;
  message?: string;
  platform?: string;
  status?: string;
  publishedAt?: string;
  scheduledFor?: string;
  created_time?: string;
  analytics?: { reach?: number };
  reach?: number;
}

function fmt(n: number | undefined): string {
  return (n ?? 0).toLocaleString("pt-BR");
}

function platformLabel(p: string): string {
  return PLATFORM_META[p]?.label || p || "—";
}

function postDate(p: RawPost): string | null {
  return p.publishedAt || p.scheduledFor || p.created_time || null;
}

function fmtDate(dateStr: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", weekday: "short" });
}
function fmtTime(dateStr: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function mapStatus(s: string | undefined, isFuture: boolean): "published" | "scheduled" | "failed" {
  const t = (s || "").toLowerCase();
  if (t.includes("fail") || t.includes("error") || t.includes("rejeit")) return "failed";
  if (t.includes("schedul") || t.includes("pending") || t.includes("queue") || t.includes("agend") || isFuture) return "scheduled";
  return "published";
}

interface DashboardProps {
  embedded?: boolean;
}

export default function Dashboard({ embedded = false }: DashboardProps) {
  const { t } = useIdioma();
  const perfilSemContas = usePerfilSemContas();
  const [period, setPeriod] = useState<typeof periods[number]>("30d");
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [source, setSource] = useState<AnalyticsSource>("none");
  const [posts, setPosts] = useState<RawPost[]>([]);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, pRes, directRes] = await Promise.all([
        apiFetch("/api/fetch-analytics"),
        apiFetch(`/api/late-proxy?path=${encodeURIComponent("posts?limit=100&sortBy=date&order=desc")}`),
        // As contas diretas são a fonte que de fato tem números aqui: o
        // /analytics da Zernio responde 402 nesta conta e devolve tudo zerado.
        fetchDirectAnalytics({ days: 30 }).catch(() => null),
      ]);
      const aData: AnalyticsData = aRes.ok ? await aRes.json() : {};
      const picked = pickAnalytics(aData.totals, directRes);
      setSource(picked.source);
      setAnalytics(
        picked.fallback
          ? { ...aData, totals: picked.fallback.totals, daily: picked.fallback.daily, noAccounts: false }
          : aData,
      );
      if (pRes.ok) {
        const pData = await pRes.json();
        const list: RawPost[] = Array.isArray(pData) ? pData : pData.posts || pData.data || [];
        setPosts(list);
      } else {
        setPosts([]);
      }
    } catch {
      setAnalytics({});
      setSource("none");
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";

  const totals = analytics?.totals;
  const changes = analytics?.changes;
  const daily = analytics?.daily ?? [];
  const noAccounts = analytics?.noAccounts;

  // Sparklines from real daily data (decorative trend).
  const sparkImpr = daily.map((d) => d.impressions);
  const sparkEng = daily.map((d) => d.engagement);
  const sparkReach = daily.map((d) => d.reach);

  // Chart data sliced to the selected period.
  const days = Number(period.replace("d", ""));
  const chartData = daily.slice(-days).map((d) => ({
    date: new Date(d.date).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }),
    alcance: d.reach,
    engajamento: d.engagement,
  }));

  // Split posts into scheduled (future) and recent, using real dates.
  const now = Date.now();
  const withDates = posts.map((p) => {
    const ds = postDate(p);
    const ts = ds ? new Date(ds).getTime() : 0;
    return { p, ds, ts, future: ts > now };
  });

  const upcoming = withDates
    .filter((x) => x.future || mapStatus(x.p.status, x.future) === "scheduled")
    .sort((a, b) => a.ts - b.ts)
    .slice(0, 5);

  const recent = withDates
    .slice()
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 6)
    .map((x) => ({
      date: `${fmtDate(x.ds)} ${fmtTime(x.ds)}`.trim(),
      platform: platformLabel(x.p.platform || ""),
      type: "Post",
      status: mapStatus(x.p.status, x.future),
      reach: x.p.analytics?.reach ?? x.p.reach ?? 0,
    }));

  // Posts per platform (donut), counted from the real posts list.
  const platformCounts: Record<string, number> = {};
  for (const p of posts) {
    const plat = (p.platform || "other").toLowerCase();
    platformCounts[plat] = (platformCounts[plat] || 0) + 1;
  }
  const platformData = Object.entries(platformCounts).map(([plat, value]) => ({
    name: platformLabel(plat),
    value,
    color: PLATFORM_META[plat]?.color || "#8B93A1",
  }));

  const scheduledToday = withDates.filter((x) => {
    if (!x.ds) return false;
    const d = new Date(x.ds);
    const t = new Date();
    return d.toDateString() === t.toDateString() && (x.future || mapStatus(x.p.status, x.future) === "scheduled");
  }).length;

  if (loading) {
    return (
      <div className={embedded ? "flex min-h-[400px] items-center justify-center" : "flex min-h-[400px] items-center justify-center p-6"}>
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className={embedded ? "space-y-6" : "mx-auto max-w-[1400px] space-y-6 p-4 sm:p-6"}>
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-foreground">{embedded ? "Visão geral" : "Dashboard"}</h2>
          <p className="text-muted-foreground text-sm mt-1">
            {greeting}! Você tem <span className="text-foreground font-medium">{scheduledToday} post{scheduledToday === 1 ? "" : "s"}</span> agendado{scheduledToday === 1 ? "" : "s"} para hoje.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="icon" onClick={load} title="Atualizar">
            <RefreshCw className="w-4 h-4" />
          </Button>
          <Button
            onClick={() => navigate("/compose")}
            className="bg-gradient-to-r from-[hsl(193,100%,50%)] to-[hsl(210,100%,60%)] text-[hsl(228,30%,6%)] font-semibold hover:opacity-90 transition-opacity gap-2"
          >
            <Plus className="w-4 h-4" /> Criar Post
          </Button>
        </div>
      </div>

      {source === "direct" && (
        <p className="text-xs text-muted-foreground -mt-2">
          Números vindos das <strong>{t("painel.conexoesDiretas")}</strong> (Meta, YouTube, LinkedIn) — o plano da
          Zernio não inclui o painel de métricas.
        </p>
      )}

      {noAccounts ? (
        perfilSemContas ? (
          <AvisoPerfilSemContas perfil={perfilSemContas} />
        ) : (
          <EmptyState title={t("painel.nenhumaConta")} description={t("painel.conecteParaVer")} />
        )
      ) : (
        <>
          {/* METRIC CARDS (real) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard icon={Eye} label={t("painel.impressoes")} value={fmt(totals?.impressions)} change={changes?.impressions ?? 0} color="#00C8FF" sparkData={sparkImpr} />
            <MetricCard icon={Heart} label={t("painel.engajamento")} value={fmt(totals?.engagement)} change={changes?.engagement ?? 0} color="#E1306C" sparkData={sparkEng} />
            {/* Nenhuma API grátis de rede (Meta, YouTube, LinkedIn) expõe
                clique de verdade sem permissões de anúncios — mas curtida
                sim. Mostrar "Cliques" zerado nas contas diretas parecia o
                aplicativo quebrado; "Curtidas" aqui é um número real. */}
            {source === "direct" ? (
              <MetricCard icon={ThumbsUp} label={t("painel.curtidas")} value={fmt(totals?.likes)} change={0} color="#3B82F6" sparkData={sparkReach} />
            ) : (
              <MetricCard icon={MousePointerClick} label={t("painel.cliques")} value={fmt(totals?.clicks)} change={changes?.clicks ?? 0} color="#3B82F6" sparkData={sparkReach} />
            )}
            <MetricCard icon={Users} label={t("painel.seguidores")} value={fmt(totals?.followers)} change={0} color="#8B5CF6" sparkData={sparkReach} />
          </div>

          {/* AREA CHART (real daily) */}
          <div className="glass rounded-xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-primary" />
                <h2 className="text-lg font-bold text-foreground">Desempenho dos Últimos {period.replace("d", "")} Dias</h2>
              </div>
              <div className="flex gap-1 bg-muted/60 rounded-lg p-1">
                {periods.map((p) => (
                  <button
                    key={p}
                    onClick={() => setPeriod(p)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                      period === p ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            {chartData.length === 0 ? (
              <p className="text-sm text-muted-foreground py-16 text-center">{t("painel.semDesempenho")}</p>
            ) : (
              <ChartContainer config={chartConfig} className="h-[280px] w-full">
                <AreaChart data={chartData} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gradAlcance" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsl(193 100% 50%)" stopOpacity={0.25} />
                      <stop offset="100%" stopColor="hsl(193 100% 50%)" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gradEngajamento" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#E1306C" stopOpacity={0.2} />
                      <stop offset="100%" stopColor="#E1306C" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(228 15% 18%)" />
                  <XAxis dataKey="date" tick={{ fill: "hsl(215 15% 55%)", fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fill: "hsl(215 15% 55%)", fontSize: 11 }} tickLine={false} axisLine={false} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Area type="monotone" dataKey="alcance" stroke="hsl(193 100% 50%)" strokeWidth={2} fill="url(#gradAlcance)" dot={false} activeDot={{ r: 4, fill: "hsl(193 100% 50%)" }} />
                  <Area type="monotone" dataKey="engajamento" stroke="#E1306C" strokeWidth={2} fill="url(#gradEngajamento)" dot={false} activeDot={{ r: 4, fill: "#E1306C" }} />
                </AreaChart>
              </ChartContainer>
            )}
            <div className="flex items-center gap-6 mt-3 justify-center">
              <div className="flex items-center gap-2 text-xs text-muted-foreground"><span className="w-3 h-1 rounded bg-primary" /> Alcance</div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground"><span className="w-3 h-1 rounded" style={{ backgroundColor: "#E1306C" }} /> Engajamento</div>
            </div>
          </div>

          {/* TWO COLUMNS */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="glass rounded-xl p-5">
              <h2 className="text-lg font-bold text-foreground mb-4">Posts por Plataforma</h2>
              {platformData.length === 0 ? (
                <p className="text-sm text-muted-foreground py-10 text-center">Nenhum post ainda.</p>
              ) : (
                <PlatformDonut data={platformData} />
              )}
            </div>

            <div className="glass rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <Clock className="w-5 h-5 text-secondary" />
                <h2 className="text-lg font-bold text-foreground">{t("painel.proximosAgendamentos")}</h2>
              </div>
              {upcoming.length === 0 ? (
                <p className="text-sm text-muted-foreground py-10 text-center">Nenhum post agendado.</p>
              ) : (
                <div className="space-y-3">
                  {upcoming.map((x, i) => (
                    <div key={i} className="flex items-start gap-3 p-3 rounded-lg bg-accent/30 border border-border/50">
                      <div className="flex flex-col items-center flex-shrink-0">
                        <span className="text-xs font-mono font-semibold text-foreground bg-muted px-2 py-1 rounded">{fmtTime(x.ds) || "--:--"}</span>
                        <span className="text-[10px] text-muted-foreground mt-1">{fmtDate(x.ds)}</span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-semibold text-muted-foreground">{platformLabel(x.p.platform || "")}</span>
                        <p className="text-xs text-foreground/80 line-clamp-1 mt-0.5">{x.p.content || x.p.caption || x.p.message || "Post"}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* RECENT ACTIVITY (real) */}
          <RecentActivity data={recent} />
        </>
      )}
    </div>
  );
}
