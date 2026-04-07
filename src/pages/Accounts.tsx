import { useState, useEffect } from "react";
import { Check, Plus, ExternalLink, Loader2, RefreshCw, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetchAccounts, isLateConfigured, type LateAccount } from "@/services/lateService";

const PLATFORM_META: Record<string, { icon: string; color: string }> = {
  instagram: { icon: "📸", color: "from-pink-500 to-purple-500" },
  facebook: { icon: "📘", color: "from-blue-600 to-blue-400" },
  tiktok: { icon: "🎵", color: "from-gray-700 to-gray-500" },
  linkedin: { icon: "💼", color: "from-blue-500 to-cyan-400" },
  youtube: { icon: "🎬", color: "from-red-600 to-red-400" },
  twitter: { icon: "✖", color: "from-gray-600 to-gray-400" },
  pinterest: { icon: "📌", color: "from-red-700 to-red-500" },
  reddit: { icon: "🤖", color: "from-orange-600 to-orange-400" },
  bluesky: { icon: "🦋", color: "from-sky-500 to-sky-300" },
  threads: { icon: "🧵", color: "from-gray-500 to-gray-300" },
  telegram: { icon: "✈️", color: "from-sky-500 to-sky-300" },
  snapchat: { icon: "👻", color: "from-yellow-400 to-yellow-300" },
  googlebusiness: { icon: "🏢", color: "from-green-500 to-green-400" },
};

function platformLabel(platform: string): string {
  const labels: Record<string, string> = {
    twitter: "X (Twitter)",
    googlebusiness: "Google Business",
  };
  return labels[platform] || platform.charAt(0).toUpperCase() + platform.slice(1);
}

export default function Accounts() {
  const [accounts, setAccounts] = useState<LateAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!isLateConfigured()) {
      setLoading(false);
      setError("Late API key não configurada. Vá em Configurações para adicionar.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAccounts();
      setAccounts(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar contas");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Contas Conectadas</h1>
          <p className="text-muted-foreground text-sm">Gerencie suas redes sociais via Late API</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
          <Button className="bg-primary text-primary-foreground hover:bg-primary/90">
            <Plus className="w-4 h-4 mr-2" /> Conectar Conta
          </Button>
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      )}

      {error && !loading && (
        <div className="glass rounded-xl p-8 text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-destructive mx-auto" />
          <p className="text-muted-foreground">{error}</p>
          <Button variant="outline" onClick={load}>Tentar novamente</Button>
        </div>
      )}

      {!loading && !error && accounts.length === 0 && (
        <div className="glass rounded-xl p-8 text-center space-y-3">
          <p className="text-muted-foreground">Nenhuma conta conectada ainda.</p>
          <p className="text-xs text-muted-foreground">
            Conecte suas redes sociais na plataforma Late para começar a publicar.
          </p>
        </div>
      )}

      {!loading && !error && accounts.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {accounts.map((account) => {
            const meta = PLATFORM_META[account.platform] ?? { icon: "🌐", color: "from-gray-500 to-gray-400" };
            return (
              <div
                key={account._id}
                className="glass rounded-xl overflow-hidden hover:scale-[1.02] transition-all duration-300 group"
              >
                <div className={`h-16 bg-gradient-to-r ${meta.color} opacity-80`} />
                <div className="p-4 -mt-6">
                  <div className="w-12 h-12 rounded-xl bg-card border-2 border-border flex items-center justify-center text-2xl mb-3 overflow-hidden">
                    {account.picture ? (
                      <img src={account.picture} alt="" className="w-full h-full object-cover rounded-xl" />
                    ) : (
                      meta.icon
                    )}
                  </div>

                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-bold text-foreground">{platformLabel(account.platform)}</h3>
                      <p className="text-xs text-muted-foreground">
                        {account.username ? `@${account.username}` : account.name ?? account._id}
                      </p>
                    </div>
                    <span className="flex items-center gap-1 text-xs font-medium text-green-400 bg-green-500/10 px-2 py-1 rounded-full">
                      <Check className="w-3 h-3" /> Conectado
                    </span>
                  </div>

                  <div className="flex items-center justify-between mt-4 pt-3 border-t border-border">
                    <span className="text-xs text-muted-foreground truncate max-w-[180px]">
                      ID: {account._id.slice(0, 12)}…
                    </span>
                    <button className="text-muted-foreground hover:text-primary transition-colors">
                      <ExternalLink className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
