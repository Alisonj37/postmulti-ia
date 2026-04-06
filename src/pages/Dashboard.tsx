import { Eye, Heart, Share2, Users, Calendar, Clock, TrendingUp } from "lucide-react";
import KpiCard from "@/components/KpiCard";
import { Badge } from "@/components/ui/badge";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { LineChart, Line, XAxis, YAxis, CartesianGrid } from "recharts";

const kpis = [
  { icon: Eye, label: "Impressões", value: 284500, change: 12.5, color: "primary" as const },
  { icon: Heart, label: "Engajamento", value: 18340, change: 8.2, color: "secondary" as const },
  { icon: Share2, label: "Compartilhamentos", value: 4210, change: -2.1, color: "primary" as const },
  { icon: Users, label: "Novos Seguidores", value: 1580, change: 15.3, color: "secondary" as const },
];

const platforms = [
  { name: "Instagram", color: "bg-pink-500" },
  { name: "Facebook", color: "bg-blue-600" },
  { name: "TikTok", color: "bg-foreground" },
  { name: "LinkedIn", color: "bg-blue-500" },
  { name: "YouTube", color: "bg-red-500" },
  { name: "X", color: "bg-foreground" },
  { name: "Pinterest", color: "bg-red-600" },
  { name: "Reddit", color: "bg-orange-500" },
];

const weekDays = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

const scheduledPosts = [
  { day: 0, time: "09:00", platform: "Instagram", title: "Lançamento produto", color: "bg-pink-500" },
  { day: 0, time: "14:00", platform: "LinkedIn", title: "Artigo técnico", color: "bg-blue-500" },
  { day: 1, time: "10:00", platform: "TikTok", title: "Vídeo trends", color: "bg-foreground" },
  { day: 2, time: "12:00", platform: "X", title: "Thread IA", color: "bg-primary" },
  { day: 3, time: "08:00", platform: "YouTube", title: "Shorts tutorial", color: "bg-red-500" },
  { day: 3, time: "15:00", platform: "Facebook", title: "Live Q&A", color: "bg-blue-600" },
  { day: 4, time: "16:00", platform: "Facebook", title: "Promoção semanal", color: "bg-blue-600" },
  { day: 5, time: "11:00", platform: "Pinterest", title: "Infográfico", color: "bg-red-600" },
  { day: 6, time: "10:00", platform: "Reddit", title: "AMA session", color: "bg-orange-500" },
];

const upcomingPosts = [
  { time: "09:00", platform: "Instagram", color: "text-pink-500", text: "🚀 Novo produto chegando! Fique ligado para o lançamento..." },
  { time: "11:30", platform: "TikTok", color: "text-foreground", text: "5 dicas que ninguém te conta sobre marketing digital..." },
  { time: "14:00", platform: "LinkedIn", color: "text-blue-500", text: "Como a IA está transformando o marketing de conteúdo..." },
  { time: "16:00", platform: "X", color: "text-primary", text: "Thread: Os segredos por trás de campanhas virais 🧵" },
  { time: "18:30", platform: "YouTube", color: "text-red-500", text: "Tutorial: Criando conteúdo com IA em 5 minutos..." },
];

// Generate 30 days of mock data
const chartData = Array.from({ length: 30 }, (_, i) => ({
  day: `${i + 1}`,
  alcance: Math.floor(3000 + Math.random() * 7000 + i * 100),
  engajamento: Math.floor(800 + Math.random() * 2500 + i * 40),
}));

const chartConfig: ChartConfig = {
  alcance: { label: "Alcance", color: "hsl(var(--primary))" },
  engajamento: { label: "Engajamento", color: "hsl(var(--secondary))" },
};

export default function Dashboard() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
        <p className="text-muted-foreground text-sm">Visão geral da sua presença digital</p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <KpiCard key={kpi.label} {...kpi} />
        ))}
      </div>

      {/* Active Platforms */}
      <div className="glass rounded-xl p-5">
        <h2 className="text-sm font-semibold text-muted-foreground mb-3">Plataformas Ativas</h2>
        <div className="flex flex-wrap gap-2">
          {platforms.map((p) => (
            <div
              key={p.name}
              className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-accent/60 border border-border/50 text-sm font-medium text-foreground"
            >
              <span className={`w-2.5 h-2.5 rounded-full ${p.color}`} />
              {p.name}
            </div>
          ))}
        </div>
      </div>

      {/* Main grid: calendar + chart + queue */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left column: calendar + chart */}
        <div className="lg:col-span-2 space-y-6">
          {/* Weekly Calendar */}
          <div className="glass rounded-xl p-5">
            <div className="flex items-center gap-2 mb-4">
              <Calendar className="w-5 h-5 text-primary" />
              <h2 className="text-lg font-bold">Calendário Semanal</h2>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {weekDays.map((day, i) => (
                <div key={day} className="text-center">
                  <p className="text-xs font-medium text-muted-foreground mb-2">{day}</p>
                  <div className="space-y-1.5 min-h-[120px]">
                    {scheduledPosts
                      .filter((p) => p.day === i)
                      .map((post, j) => (
                        <div
                          key={j}
                          className="rounded-md p-2 bg-accent/50 border border-border/50 hover:border-primary/30 transition-colors cursor-pointer"
                        >
                          <div className={`w-2 h-2 rounded-full ${post.color} mb-1`} />
                          <p className="text-[10px] font-medium text-foreground truncate">{post.title}</p>
                          <p className="text-[9px] text-muted-foreground">{post.time}</p>
                        </div>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Performance Chart */}
          <div className="glass rounded-xl p-5">
            <div className="flex items-center gap-2 mb-4">
              <TrendingUp className="w-5 h-5 text-primary" />
              <h2 className="text-lg font-bold">Desempenho — Últimos 30 dias</h2>
            </div>
            <ChartContainer config={chartConfig} className="h-[280px] w-full">
              <LineChart data={chartData} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis
                  dataKey="day"
                  tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line
                  type="monotone"
                  dataKey="alcance"
                  stroke="hsl(var(--primary))"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, fill: "hsl(var(--primary))" }}
                />
                <Line
                  type="monotone"
                  dataKey="engajamento"
                  stroke="hsl(var(--secondary))"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, fill: "hsl(var(--secondary))" }}
                />
              </LineChart>
            </ChartContainer>
            <div className="flex items-center gap-6 mt-3 justify-center">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="w-3 h-0.5 bg-primary rounded" />
                Alcance
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="w-3 h-0.5 bg-secondary rounded" />
                Engajamento
              </div>
            </div>
          </div>
        </div>

        {/* Right column: upcoming posts queue */}
        <div className="glass rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="w-5 h-5 text-secondary" />
            <h2 className="text-lg font-bold">Fila do Dia</h2>
          </div>
          <div className="space-y-3">
            {upcomingPosts.map((post, i) => (
              <div
                key={i}
                className="p-3 rounded-lg bg-accent/30 border border-border/50 hover:border-primary/20 transition-colors"
              >
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="text-xs font-mono font-semibold text-foreground bg-muted px-2 py-0.5 rounded">
                    {post.time}
                  </span>
                  <span className={`text-xs font-semibold ${post.color}`}>
                    {post.platform}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                  {post.text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
