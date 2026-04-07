import { useState, useEffect } from "react";
import { Zap, Clock, MoreVertical, Loader2 } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Automation {
  id: string;
  name: string;
  description: string | null;
  type: string;
  is_active: boolean;
  runs: number;
  last_run: string | null;
}

function timeAgo(dateStr: string | null): string {
  if (!dateStr) return "Nunca";
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `Há ${mins}min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Há ${hours}h`;
  const days = Math.floor(hours / 24);
  return `Há ${days}d`;
}

export default function Automations() {
  const [flows, setFlows] = useState<Automation[]>([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const { data, error } = await supabase
        .from("automations")
        .select("id, name, description, type, is_active, runs, last_run")
        .order("created_at", { ascending: true });

      if (error) {
        console.error("Failed to load automations:", error);
        toast.error("Erro ao carregar automações");
      } else {
        setFlows((data as Automation[]) ?? []);
      }
      setLoading(false);
    }
    load();
  }, []);

  const toggleActive = async (automation: Automation) => {
    setToggling(automation.id);
    const newActive = !automation.is_active;

    const { error } = await supabase
      .from("automations")
      .update({ is_active: newActive, updated_at: new Date().toISOString() })
      .eq("id", automation.id);

    if (error) {
      toast.error("Erro ao atualizar automação");
      console.error(error);
    } else {
      setFlows((prev) =>
        prev.map((f) => (f.id === automation.id ? { ...f, is_active: newActive } : f))
      );
      toast.success(newActive ? `${automation.name} ativada` : `${automation.name} pausada`);
    }
    setToggling(null);
  };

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

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : flows.length === 0 ? (
        <EmptyState
          title="Nenhuma automação ainda"
          description="Crie fluxos de automação para turbinar suas redes sociais com o poder do n8n."
        />
      ) : (
        <div className="space-y-3">
          {flows.map((flow) => (
            <div
              key={flow.id}
              className="glass rounded-xl p-5 flex items-center justify-between hover:border-primary/20 transition-all"
            >
              <div className="flex items-center gap-4">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${flow.is_active ? "bg-primary/10 text-primary" : "bg-accent text-muted-foreground"}`}>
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
                    <Clock className="w-3 h-3" /> {timeAgo(flow.last_run)}
                  </p>
                </div>

                <button
                  onClick={() => toggleActive(flow)}
                  disabled={toggling === flow.id}
                  className={`relative w-11 h-6 rounded-full transition-colors ${flow.is_active ? "bg-primary" : "bg-accent"}`}
                >
                  {toggling === flow.id ? (
                    <Loader2 className="w-4 h-4 animate-spin absolute top-1 left-3.5 text-foreground" />
                  ) : (
                    <div
                      className={`absolute top-0.5 w-5 h-5 rounded-full bg-card shadow transition-transform ${
                        flow.is_active ? "translate-x-5" : "translate-x-0.5"
                      }`}
                    />
                  )}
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
