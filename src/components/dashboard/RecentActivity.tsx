import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface ActivityRow {
  date: string;
  platform: string;
  type: string;
  status: "published" | "scheduled" | "failed";
  reach: number;
}

interface RecentActivityProps {
  data: ActivityRow[];
}

const statusConfig = {
  published: { label: "Publicado", className: "bg-[hsl(145_63%_49%/0.12)] text-[hsl(145,63%,49%)] border-transparent" },
  scheduled: { label: "Agendado", className: "bg-[hsl(38_92%_50%/0.12)] text-[hsl(38,92%,50%)] border-transparent" },
  failed: { label: "Falhou", className: "bg-[hsl(0_84%_60%/0.12)] text-[hsl(0,84%,60%)] border-transparent" },
};

export default function RecentActivity({ data }: RecentActivityProps) {
  return (
    <div className="glass rounded-xl p-5">
      <h2 className="text-lg font-bold text-foreground mb-4">Atividade Recente</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-muted-foreground text-xs border-b border-border/50">
              <th className="text-left pb-3 font-medium">Data</th>
              <th className="text-left pb-3 font-medium">Plataforma</th>
              <th className="text-left pb-3 font-medium">Tipo</th>
              <th className="text-left pb-3 font-medium">Status</th>
              <th className="text-right pb-3 font-medium">Alcance</th>
            </tr>
          </thead>
          <tbody>
            {data.slice(0, 5).map((row, i) => {
              const sc = statusConfig[row.status];
              return (
                <tr key={i} className="border-b border-border/30 last:border-0">
                  <td className="py-3 text-muted-foreground">{row.date}</td>
                  <td className="py-3 text-foreground">{row.platform}</td>
                  <td className="py-3 text-muted-foreground">{row.type}</td>
                  <td className="py-3">
                    <Badge className={sc.className}>{sc.label}</Badge>
                  </td>
                  <td className="py-3 text-right text-foreground font-medium">
                    {row.reach.toLocaleString("pt-BR")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-4 text-center">
        <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground">
          Ver histórico completo
        </Button>
      </div>
    </div>
  );
}
