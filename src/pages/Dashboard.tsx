import { Eye, Heart, Share2, Users, Calendar, Clock } from "lucide-react";
import KpiCard from "@/components/KpiCard";

const kpis = [
  { icon: Eye, label: "Impressões", value: 284500, change: 12.5, color: "primary" as const },
  { icon: Heart, label: "Engajamento", value: 18340, change: 8.2, color: "secondary" as const },
  { icon: Share2, label: "Compartilhamentos", value: 4210, change: -2.1, color: "primary" as const },
  { icon: Users, label: "Novos Seguidores", value: 1580, change: 15.3, color: "secondary" as const },
];

const weekDays = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

const scheduledPosts = [
  { day: 0, time: "09:00", platform: "Instagram", title: "Lançamento produto", color: "bg-pink-500" },
  { day: 0, time: "14:00", platform: "LinkedIn", title: "Artigo técnico", color: "bg-blue-500" },
  { day: 1, time: "10:00", platform: "TikTok", title: "Vídeo trends", color: "bg-foreground" },
  { day: 2, time: "12:00", platform: "X", title: "Thread IA", color: "bg-primary" },
  { day: 3, time: "08:00", platform: "YouTube", title: "Shorts tutorial", color: "bg-red-500" },
  { day: 4, time: "16:00", platform: "Facebook", title: "Promoção semanal", color: "bg-blue-600" },
  { day: 5, time: "11:00", platform: "Pinterest", title: "Infográfico", color: "bg-red-600" },
];

const recentActivity = [
  { platform: "Instagram", action: "Post publicado", time: "Há 2h", status: "success" },
  { platform: "LinkedIn", action: "Agendado", time: "Há 4h", status: "pending" },
  { platform: "TikTok", action: "Rascunho salvo", time: "Há 6h", status: "draft" },
  { platform: "X", action: "Post publicado", time: "Há 1d", status: "success" },
];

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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Weekly Calendar */}
        <div className="lg:col-span-2 glass rounded-xl p-5">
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

        {/* Recent Activity */}
        <div className="glass rounded-xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="w-5 h-5 text-secondary" />
            <h2 className="text-lg font-bold">Atividade Recente</h2>
          </div>
          <div className="space-y-3">
            {recentActivity.map((item, i) => (
              <div key={i} className="flex items-center gap-3 p-3 rounded-lg bg-accent/30 hover:bg-accent/50 transition-colors">
                <div
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    item.status === "success" ? "bg-success" : item.status === "pending" ? "bg-warning" : "bg-muted-foreground"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">{item.platform}</p>
                  <p className="text-xs text-muted-foreground">{item.action}</p>
                </div>
                <span className="text-xs text-muted-foreground shrink-0">{item.time}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
