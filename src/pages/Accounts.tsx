import { useState, useEffect, useCallback } from "react";
import { NavLink } from "react-router-dom";
import { Check, Plus, ExternalLink, Loader2, RefreshCw, AlertCircle, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchAccounts, type ZernioAccount } from "@/services/lateService";
import { logUserActivity } from "@/services/activityLogService";
import { toast } from "sonner";
import PlatformIcon from "@/components/PlatformIcon";
import EmptyState from "@/components/EmptyState";
import AvisoPerfilSemContas from "@/components/AvisoPerfilSemContas";
import { usePerfilSemContas } from "@/hooks/usePerfilSemContas";
import { apiFetch } from "@/lib/apiClient";
import { CabecalhoDaPagina } from "@/components/CascaDaPagina";
import TokenValidityMonitor from "@/components/TokenValidityMonitor";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { ChaveDeTexto } from "@/lib/i18n";

/** As páginas de publicação direta, agrupadas onde essas contas são configuradas. */
const DIRECT_PAGES: { to: string; icon: string; label: ChaveDeTexto; hint: ChaveDeTexto }[] = [
  { to: "/publicar-direto", icon: "🗂️", label: "contas.direto.publicar", hint: "contas.direto.publicarDica" },
  { to: "/meta-business", icon: "📘", label: "contas.direto.meta", hint: "contas.direto.metaDica" },
  { to: "/youtube-direto", icon: "🎬", label: "contas.direto.youtube", hint: "contas.direto.youtubeDica" },
  { to: "/linkedin-direto", icon: "💼", label: "contas.direto.linkedin", hint: "contas.direto.linkedinDica" },
  { to: "/tiktok-direto", icon: "🎵", label: "contas.direto.tiktok", hint: "contas.direto.tiktokDica" },
];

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
  const { t } = useIdioma();
  const perfilSemContas = usePerfilSemContas();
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
      setError(err instanceof Error ? err.message : t("contas.erro.carregar"));
    } finally {
      setLoading(false);
    }
  }, [t]);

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
      const url = `/api/late-oauth?platform=${encodeURIComponent(platform)}`;
      const res = await apiFetch(url);

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Erro ${res.status}`);
      }

      const data = await res.json();
      const authUrl = data.url || data.authUrl || data.authorization_url;

      if (!authUrl) {
        throw new Error(t("contas.erro.semUrl"));
      }

      logUserActivity({
        category: "account_connection",
        action: "oauth_connect_started",
        title: `Conexão OAuth iniciada: ${platformLabel(platform)}`,
        detail: `Fluxo de autorização aberto para ${platformLabel(platform)}`,
        status: "success",
        actor: "user",
        platform: platformLabel(platform),
      });

      window.open(authUrl, "_blank");
      setShowConnectModal(false);
      toast.success(t("contas.toast.abrindo", { rede: platform }));
    } catch (err) {
      logUserActivity({
        category: "account_connection",
        action: "oauth_connect_failed",
        title: `Falha ao iniciar conexão: ${platformLabel(platform)}`,
        detail: err instanceof Error ? err.message : "Erro ao gerar link OAuth",
        status: "error",
        actor: "user",
        platform: platformLabel(platform),
      });
      toast.error(err instanceof Error ? err.message : t("contas.erro.conectar"));
    } finally {
      setConnecting(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <CabecalhoDaPagina
        titulo={t("contas.titulo")}
        subtitulo={t("contas.subtitulo")}
        Icone={Users}
        acoes={
          <>
            <Button variant="outline" onClick={load} disabled={loading}>
              <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} /> {t("contas.atualizar")}
            </Button>
            <Button
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => setShowConnectModal(true)}
            >
              <Plus className="w-4 h-4 mr-2" /> {t("contas.conectar")}
            </Button>
          </>
        }
      />

      <TokenValidityMonitor onRenewed={load} />

      {/* Connect platform modal */}
      <Dialog open={showConnectModal} onOpenChange={setShowConnectModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("contas.modal.titulo")}</DialogTitle>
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
                  <PlatformIcon platform={p.id} size={28} />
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
          <Button variant="outline" onClick={load}>{t("contas.tentarDeNovo")}</Button>
        </div>
      )}

      {!loading && !error && accounts.length === 0 && perfilSemContas && (
        <AvisoPerfilSemContas perfil={perfilSemContas} />
      )}

      {!loading && !error && accounts.length === 0 && !perfilSemContas && (
        <EmptyState
          title={t("contas.vazio.titulo")}
          description={t("contas.vazio.texto")}
          ctaLabel={t("contas.vazio.cta")}
          onCta={() => setShowConnectModal(true)}
        />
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
                  <div className="w-12 h-12 rounded-xl border-2 border-border mb-3 overflow-hidden bg-card flex items-center justify-center">
                    {account.picture ? (
                      <img src={account.picture} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <PlatformIcon platform={account.platform} size={44} />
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
                      <Check className="w-3 h-3" /> {t("contas.conectado")}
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

      {/* Publicação direta — as páginas que saíram do menu principal.
          Elas são, na prática, a configuração e o envio por API própria de
          cada rede: o lugar delas é aqui, ao lado das contas, e não como mais
          quatro portas competindo com "Criar Post". */}
      <div className="glass rounded-xl p-5">
        <h2 className="font-semibold text-foreground">{t("contas.direto.titulo")}</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          {t("contas.direto.texto")}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
          {DIRECT_PAGES.map((p) => (
            <NavLink
              key={p.to}
              to={p.to}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-border bg-accent/20 hover:bg-accent/40 transition-colors"
            >
              <span className="text-lg leading-none">{p.icon}</span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{t(p.label)}</p>
                <p className="text-xs text-muted-foreground truncate">{t(p.hint)}</p>
              </div>
            </NavLink>
          ))}
        </div>
      </div>
    </div>
  );
}
