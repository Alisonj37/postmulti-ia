import { Eye, MousePointerClick, Heart, UserPlus, TrendingUp, TrendingDown } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell, CartesianGrid, Legend } from "recharts";
import KpiCard from "@/components/KpiCard";

const kpis = [
  { title: "Alcance Total", value: 284500, prefix: "", suffix: "", icon: Eye, trend: "+12.5%", up: true },
  { title: "Engajamento", value: 18420, prefix: "", suffix: "", icon: Heart, trend: "+8.3%", up: true },
  { title: "Cliques", value: 9340, prefix: "", suffix: "", icon: MousePointerClick, trend: "+5.1%", up: true },
  { title: "Seguidores Novos", value: 1250, prefix: "+", suffix: "", icon: UserPlus, trend: "-2.4%", up: false },
];

// 30 days data
const last30Days = Array.from({ length: 30 }, (_, i) => {
  const d = new Date();
  d.setDate(d.getDate() - 29 + i);
  return {
    day: `${d.getDate()}/${d.getMonth() + 1}`,
    alcance: Math.floor(6000 + Math.random() * 12000 + i * 200),
    engajamento: Math.floor(400 + Math.random() * 1200 + i * 40),
  };
});

const platformEngagement = [
  { name: "Instagram", value: 4520, fill: "#E1306C" },
  { name: "Facebook", value: 2800, fill: "#1877F2" },
  { name: "TikTok", value: 5800, fill: "#000000" },
  { name: "LinkedIn", value: 3200, fill: "#0A66C2" },
  { name: "YouTube", value: 3900, fill: "#FF0000" },
  { name: "X", value: 2100, fill: "#1DA1F2" },
  { name: "Pinterest", value: 1600, fill: "#E60023" },
];

const pieData = [
  { name: "Orgânico", value: 65, color: "hsl(193, 100%, 50%)" },
  { name: "Pago", value: 25, color: "hsl(24, 100%, 50%)" },
  { name: "Referral", value: 10, color: "hsl(145, 63%, 49%)" },
];

const tooltipStyle = {
  background: "hsl(228, 25%, 9%)",
  border: "1px solid hsl(228, 15%, 18%)",
  borderRadius: 8,
  color: "#fff",
};

const axisTick = { fill: "hsl(215, 15%, 55%)", fontSize: 11 };

export default function Analytics() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Analytics</h1>
        <p className="text-muted-foreground text-sm">Métricas de desempenho por rede social</p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <div key={k.title} className="glass rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{k.title}</span>
              <k.icon className="w-4 h-4 text-primary" />
            </div>
            <p className="text-2xl font-bold text-foreground">
              {k.prefix}{k.value.toLocaleString("pt-BR")}
            </p>
            <div className={`flex items-center gap-1 text-xs ${k.up ? "text-green-400" : "text-red-400"}`}>
              {k.up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
              <span>{k.trend} vs mês anterior</span>
            </div>
          </div>
        ))}
      </div>

      {/* Gráfico de linha 30 dias */}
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Engajamento por plataforma */}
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

        {/* Fontes de tráfego */}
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
        <div className="glass rounded-xl p-5 lg:col-span-2">
          <h2 className="font-semibold text-foreground mb-4">Top Posts</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { title: "Lançamento Multipost v2.0", platform: "Instagram", reach: "45.2K", engagement: "8.5%" },
              { title: "Tutorial IA para Redes Sociais", platform: "YouTube", reach: "38.1K", engagement: "12.3%" },
              { title: "Thread: Futuro do Marketing", platform: "X", reach: "22.8K", engagement: "6.1%" },
              { title: "Dicas de Produtividade", platform: "LinkedIn", reach: "18.5K", engagement: "9.7%" },
            ].map((post, i) => (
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
      </div>
    </div>
  );
}
