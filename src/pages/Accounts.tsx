import { useState, useEffect, useCallback } from "react";
import { Check, Plus, ExternalLink, Loader2, RefreshCw, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchAccounts, type ZernioAccount } from "@/services/lateService";
import { toast } from "sonner";
import PlatformIcon from "@/components/PlatformIcon";
import EmptyState from "@/components/EmptyState";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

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

const CONNECT_PLATFORMS = [
  { id: "instagram", label: "Instagram", icon: "📸" },
  { id: "facebook", label: "Facebook", icon: "📘" },
  { id: "tiktok", label: "TikTok", icon: "🎵" },
  { id: "linkedin", label: "LinkedIn", icon: "💼" },
  { id: "youtube", label: "YouTube", icon: "🎬" },
  { id: "twitter", label: "X (Twitter)", icon: "✖" },
  { id: "pinterest", label: "Pinterest", icon: "📌" },
];

function platformLabel(platform: string): string {
  const labels: Record<string, string> = {
    twitter: "X (Twitter)",
    googlebusiness: "Google Business",
  };
  return labels[platform] || platform.charAt(0).toUpperCase() + platform.slice(1);
}

export default function Accounts() {
  const [accounts, setAccounts] = useState<ZernioAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [connecting, setConnecting] = useState<string | null>(null);

  const load = useCallback(async () => {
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
  }, []);

  useEffect(() => { load(); }, [load]);

  // Listen for window focus to auto-refresh after OAuth redirect
  useEffect(() => {
    const onFocus = () => { load(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  const handleConnect = async (platform: string) => {
    setConnecting(platform);
    try {
      const url = `${SUPABASE_URL}/functions/v1/late-oauth?platform=${encodeURIComponent(platform)}`;
      const res = await fetch(url, {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Erro ${res.status}`);
      }

      const data = await res.json();
      const authUrl = data.url || data.authUrl || data.authorization_url;

      if (!authUrl) {
        throw new Error("URL de autorização não retornada pela API");
      }

      window.open(authUrl, "_blank");
      setShowConnectModal(false);
      toast.success(`Abrindo autorização para ${platform}. Conclua na nova aba.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao conectar");
    } finally {
      setConnecting(null);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Contas Conectadas</h1>
          <p className="text-muted-foreground text-sm">Gerencie suas redes sociais via Zernio API</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setShowConnectModal(true)}
          >
            <Plus className="w-4 h-4 mr-2" /> Conectar Conta
          </Button>
        </div>
      </div>

      {/* Connect platform modal */}
      <Dialog open={showConnectModal} onOpenChange={setShowConnectModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Conectar Rede Social</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 pt-2">
            {CONNECT_PLATFORMS.map((p) => (
              <button
                key={p.id}
                onClick={() => handleConnect(p.id)}
                disabled={connecting !== null}
                className="flex items-center gap-3 p-3 rounded-xl border border-border bg-card hover:bg-accent/50 transition-all disabled:opacity-50"
              >
                {connecting === p.id ? (
                  <Loader2 className="w-5 h-5 animate-spin text-primary" />
                ) : (
                  <span className="text-xl">{p.icon}</span>
                )}
                <span className="text-sm font-medium text-foreground">{p.label}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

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
            Clique em "Conectar Conta" para vincular suas redes sociais.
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
