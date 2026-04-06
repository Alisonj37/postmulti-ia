import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, PieChart, Pie, Cell } from "recharts";

const engagementData = [
  { name: "Instagram", value: 4520, fill: "hsl(330, 80%, 60%)" },
  { name: "LinkedIn", value: 3200, fill: "hsl(210, 70%, 55%)" },
  { name: "TikTok", value: 5800, fill: "hsl(0, 0%, 80%)" },
  { name: "X", value: 2100, fill: "hsl(193, 100%, 50%)" },
  { name: "YouTube", value: 3900, fill: "hsl(0, 70%, 50%)" },
  { name: "Facebook", value: 2800, fill: "hsl(220, 70%, 55%)" },
];

const weeklyData = [
  { day: "Seg", impressions: 12000, engagement: 840 },
  { day: "Ter", impressions: 15000, engagement: 1100 },
  { day: "Qua", impressions: 13500, engagement: 950 },
  { day: "Qui", impressions: 18000, engagement: 1400 },
  { day: "Sex", impressions: 22000, engagement: 1800 },
  { day: "Sáb", impressions: 28000, engagement: 2200 },
  { day: "Dom", impressions: 25000, engagement: 1900 },
];

const pieData = [
  { name: "Orgânico", value: 65, color: "hsl(193, 100%, 50%)" },
  { name: "Pago", value: 25, color: "hsl(24, 100%, 50%)" },
  { name: "Referral", value: 10, color: "hsl(145, 63%, 49%)" },
];

export default function Analytics() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Analytics</h1>
        <p className="text-muted-foreground text-sm">Métricas de desempenho por rede social</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Engagement by platform */}
        <div className="glass rounded-xl p-5">
          <h2 className="font-semibold text-foreground mb-4">Engajamento por Plataforma</h2>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={engagementData}>
              <XAxis dataKey="name" tick={{ fill: "hsl(215, 15%, 55%)", fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: "hsl(215, 15%, 55%)", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{ background: "hsl(228, 25%, 9%)", border: "1px solid hsl(228, 15%, 18%)", borderRadius: 8, color: "#fff" }}
              />
              <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                {engagementData.map((entry, i) => (
                  <Cell key={i} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Weekly trend */}
        <div className="glass rounded-xl p-5">
          <h2 className="font-semibold text-foreground mb-4">Tendência Semanal</h2>
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={weeklyData}>
              <XAxis dataKey="day" tick={{ fill: "hsl(215, 15%, 55%)", fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: "hsl(215, 15%, 55%)", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{ background: "hsl(228, 25%, 9%)", border: "1px solid hsl(228, 15%, 18%)", borderRadius: 8, color: "#fff" }}
              />
              <Line type="monotone" dataKey="impressions" stroke="hsl(193, 100%, 50%)" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="engagement" stroke="hsl(24, 100%, 50%)" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Traffic sources */}
        <div className="glass rounded-xl p-5">
          <h2 className="font-semibold text-foreground mb-4">Fontes de Tráfego</h2>
          <div className="flex items-center gap-6">
            <ResponsiveContainer width="50%" height={200}>
              <PieChart>
                <Pie data={pieData} innerRadius={50} outerRadius={80} paddingAngle={4} dataKey="value">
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
        <div className="glass rounded-xl p-5">
          <h2 className="font-semibold text-foreground mb-4">Top Posts</h2>
          <div className="space-y-3">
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
