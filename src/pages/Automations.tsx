import { Zap, Play, Pause, Clock, MoreVertical } from "lucide-react";
import EmptyState from "@/components/EmptyState";

const flows = [
  { name: "Auto-repost Instagram → X", description: "Replica posts do Instagram automaticamente no X", active: true, runs: 142, lastRun: "Há 2h" },
  { name: "Relatório Semanal", description: "Envia relatório de métricas por email toda segunda", active: true, runs: 24, lastRun: "Há 2d" },
  { name: "Resposta Automática DM", description: "Responde DMs com IA no Instagram e Facebook", active: false, runs: 89, lastRun: "Há 5d" },
  { name: "Gerador de Hashtags", description: "Sugere hashtags baseado no conteúdo do post", active: true, runs: 312, lastRun: "Há 1h" },
  { name: "Backup de Posts", description: "Exporta todos os posts publicados para Google Drive", active: false, runs: 8, lastRun: "Há 30d" },
];

export default function Automations() {
  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Automações</h1>
          <p className="text-muted-foreground text-sm">Fluxos de automação com n8n</p>
        </div>
        <button className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors">
          <Zap className="w-4 h-4" /> Novo Fluxo
        </button>
      </div>

      {flows.length === 0 ? (
        <EmptyState
          title="Nenhuma automação ainda"
          description="Crie fluxos de automação para turbinar suas redes sociais com o poder do n8n."
        />
      ) : (
        <div className="space-y-3">
          {flows.map((flow, i) => (
            <div
              key={i}
              className="glass rounded-xl p-5 flex items-center justify-between hover:border-primary/20 transition-all"
            >
              <div className="flex items-center gap-4">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${flow.active ? "bg-primary/10 text-primary" : "bg-accent text-muted-foreground"}`}>
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-foreground">{flow.name}</h3>
                  <p className="text-sm text-muted-foreground">{flow.description}</p>
                </div>
              </div>

              <div className="flex items-center gap-6">
                <div className="text-right hidden sm:block">
                  <p className="text-sm font-medium text-foreground">{flow.runs} execuções</p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1 justify-end">
                    <Clock className="w-3 h-3" /> {flow.lastRun}
                  </p>
                </div>

                {/* Toggle */}
                <button
                  className={`relative w-11 h-6 rounded-full transition-colors ${flow.active ? "bg-primary" : "bg-accent"}`}
                >
                  <div
                    className={`absolute top-0.5 w-5 h-5 rounded-full bg-card shadow transition-transform ${
                      flow.active ? "translate-x-5" : "translate-x-0.5"
                    }`}
                  />
                </button>

                <button className="text-muted-foreground hover:text-foreground transition-colors">
                  <MoreVertical className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
