import { useState } from "react";
import { Eye, Heart, MousePointerClick, Users, Plus, TrendingUp, Clock, Info } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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

// ── Mock data ──

const periods = ["7d", "14d", "30d", "90d"] as const;

function generateChartData(days: number) {
  const data = [];
  const now = new Date();
  for (let i = days; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    data.push({
      date: d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }),
      alcance: Math.floor(600 + Math.random() * 500 + i * 3),
      engajamento: Math.floor(80 + Math.random() * 120 + i * 1.5),
    });
  }
  return data;
}

const sparkImpressions = [180, 220, 195, 310, 280, 350, 420];
const sparkEngagement = [50, 65, 55, 80, 72, 90, 88];
const sparkClicks = [20, 35, 28, 50, 42, 55, 68];
const sparkFollowers = [8, 12, 10, 18, 15, 22, 25];

const platformData = [
  { name: "Instagram", value: 42, color: "#E1306C" },
  { name: "TikTok", value: 28, color: "#00F2EA" },
  { name: "LinkedIn", value: 15, color: "#0A66C2" },
  { name: "YouTube", value: 10, color: "#FF0000" },
  { name: "X", value: 5, color: "#FFFFFF" },
];

const upcomingPosts = [
  { time: "09:00", platform: "Instagram", icon: "🟣", text: "🚀 Novo produto chegando! Fique ligado..." },
  { time: "11:30", platform: "TikTok", icon: "🔵", text: "5 dicas de marketing digital que funcionam..." },
  { time: "14:00", platform: "LinkedIn", icon: "🔷", text: "Como a IA transforma o marketing de conteúdo..." },
  { time: "16:00", platform: "X", icon: "⬜", text: "Thread: Segredos das campanhas virais 🧵" },
  { time: "18:30", platform: "YouTube", icon: "🔴", text: "Tutorial: Criando conteúdo com IA em 5 min..." },
];

const recentActivity = [
  { date: "08 Abr", platform: "Instagram", type: "Carrossel", status: "published" as const, reach: 4231 },
  { date: "07 Abr", platform: "TikTok", type: "Vídeo", status: "published" as const, reach: 8902 },
  { date: "07 Abr", platform: "LinkedIn", type: "Artigo", status: "published" as const, reach: 1847 },
  { date: "06 Abr", platform: "X", type: "Thread", status: "scheduled" as const, reach: 0 },
  { date: "05 Abr", platform: "Instagram", type: "Story", status: "failed" as const, reach: 0 },
];

const chartConfig: ChartConfig = {
  alcance: { label: "Alcance", color: "hsl(193 100% 50%)" },
  engajamento: { label: "Engajamento", color: "#E1306C" },
};

export default function Dashboard() {
  const [period, setPeriod] = useState<typeof periods[number]>("30d");
  const navigate = useNavigate();

  const chartData = generateChartData(Number(period.replace("d", "")));

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-[1400px] mx-auto">
      {/* ── HEADER ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground">Dashboard</h1>
            <Badge variant="outline" className="text-[10px] border-primary/30 text-primary gap-1">
              <Info className="w-3 h-3" /> Dados de exemplo
            </Badge>
          </div>
          <p className="text-muted-foreground text-sm mt-1">
            {greeting}! Você tem <span className="text-foreground font-medium">3 posts</span> agendados para hoje.
          </p>
        </div>
        <Button
          onClick={() => navigate("/compose")}
          className="bg-gradient-to-r from-[hsl(193,100%,50%)] to-[hsl(210,100%,60%)] text-[hsl(228,30%,6%)] font-semibold hover:opacity-90 transition-opacity gap-2"
        >
          <Plus className="w-4 h-4" /> Criar Post
        </Button>
      </div>

      {/* ── SECTION 1: METRIC CARDS ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard icon={Eye} label="Impressões" value="24.391" change={18} color="#00C8FF" sparkData={sparkImpressions} />
        <MetricCard icon={Heart} label="Engajamento" value="3.847" change={7} color="#E1306C" sparkData={sparkEngagement} />
        <MetricCard icon={MousePointerClick} label="Cliques" value="1.203" change={24} color="#3B82F6" sparkData={sparkClicks} />
        <MetricCard icon={Users} label="Novos Seguidores" value="389" change={11} color="#8B5CF6" sparkData={sparkFollowers} />
      </div>

      {/* ── SECTION 2: AREA CHART ── */}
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
                  period === p
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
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
        <div className="flex items-center gap-6 mt-3 justify-center">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="w-3 h-1 rounded bg-primary" />
            Alcance
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="w-3 h-1 rounded" style={{ backgroundColor: "#E1306C" }} />
            Engajamento
          </div>
        </div>
      </div>

      {/* ── SECTION 3: TWO COLUMNS ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Donut */}
        <div className="glass rounded-xl p-5">
          <h2 className="text-lg font-bold text-foreground mb-4">Posts por Plataforma</h2>
          <PlatformDonut data={platformData} />
        </div>

        {/* Upcoming */}
        <div className="glass rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="w-5 h-5 text-secondary" />
            <h2 className="text-lg font-bold text-foreground">Próximos Agendamentos</h2>
          </div>
          <div className="space-y-3">
            {upcomingPosts.map((post, i) => (
              <div key={i} className="flex items-start gap-3 p-3 rounded-lg bg-accent/30 border border-border/50 hover:border-primary/20 transition-colors">
                <span className="text-xs font-mono font-semibold text-foreground bg-muted px-2 py-1 rounded flex-shrink-0">{post.time}</span>
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-muted-foreground">{post.platform}</span>
                  <p className="text-xs text-foreground/80 line-clamp-1 mt-0.5">{post.text}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 text-center">
            <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground">
              Ver todos
            </Button>
          </div>
        </div>
      </div>

      {/* ── SECTION 4: RECENT ACTIVITY ── */}
      <RecentActivity data={recentActivity} />
    </div>
  );
}
