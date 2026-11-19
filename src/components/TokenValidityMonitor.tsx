import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Facebook,
  Linkedin,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { fetchMetaAccounts, refreshMetaAccount, type MetaAccount } from "@/services/metaService";
import { fetchLinkedInAccounts, refreshLinkedInAccount, type LinkedInAccount } from "@/services/linkedinService";
import {
  evaluateTokenValidity,
  summarizeAccountTokens,
  type TokenValiditySummary,
} from "../../cf-shared/tokenValidity";

const META_OAUTH_STATE_KEY = "pmia_meta_oauth_state";
const LINKEDIN_CONNECT_SESSION_KEY = "pmia_linkedin_connect";

interface Props {
  compact?: boolean;
  onRenewed?: () => void;
}

function BadgeDeValidade({ v }: { v: TokenValiditySummary }) {
  if (v.status === "permanent") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
        <CheckCircle2 className="w-3 h-3" /> Permanente
      </span>
    );
  }
  if (v.status === "expired") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-400">
        <XCircle className="w-3 h-3" /> Expirado
      </span>
    );
  }
  if (v.status === "expiring") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400">
        <AlertTriangle className="w-3 h-3" /> Expira em {v.daysRemaining}d
      </span>
    );
  }
  if (v.status === "healthy" && v.daysRemaining !== null) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
        <CheckCircle2 className="w-3 h-3" /> Válido ({v.daysRemaining}d restantes)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-border bg-accent/30 px-2 py-0.5 text-[11px] text-muted-foreground">
      Janela de 60 dias não registrada
    </span>
  );
}

export default function TokenValidityMonitor({ compact = false, onRenewed }: Props) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [metaAccounts, setMetaAccounts] = useState<MetaAccount[]>([]);
  const [linkedinAccounts, setLinkedinAccounts] = useState<LinkedInAccount[]>([]);
  const [renewingKey, setRenewingKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [metaRes, liRes] = await Promise.all([
        fetchMetaAccounts().catch(() => ({ kvConfigured: false, accounts: [] })),
        fetchLinkedInAccounts().catch(() => ({ kvConfigured: false, accounts: [] })),
      ]);
      setMetaAccounts(metaRes.accounts || []);
      setLinkedinAccounts(liRes.accounts || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRenewMeta = async (acc: MetaAccount) => {
    const key = `meta:${acc.id}`;
    setRenewingKey(key);
    try {
      const redirectUri = `${window.location.origin}/meta-business`;
      const r = await refreshMetaAccount(acc.id, redirectUri);
      if (r.refreshed) {
        toast.success(`Token de "${acc.label}" renovado para os próximos 60 dias!`);
        await load();
        onRenewed?.();
        return;
      }
      if (r.needsOAuth && r.url && r.state) {
        sessionStorage.setItem(META_OAUTH_STATE_KEY, r.state);
        window.location.href = r.url;
        return;
      }
      toast.info("Abra Meta Business para reconectar ou colar um novo token.");
      navigate("/meta-business");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível renovar o token Meta");
    } finally {
      setRenewingKey(null);
    }
  };

  const handleRenewLinkedIn = async (acc: LinkedInAccount) => {
    const key = `linkedin:${acc.id}`;
    setRenewingKey(key);
    try {
      const redirectUri = `${window.location.origin}/linkedin-direto`;
      const r = await refreshLinkedInAccount(acc.id, redirectUri);
      if (r.refreshed) {
        toast.success(`Token de "${acc.label}" renovado automaticamente!`);
        await load();
        onRenewed?.();
        return;
      }
      if (r.needsOAuth && r.url) {
        sessionStorage.setItem(
          LINKEDIN_CONNECT_SESSION_KEY,
          JSON.stringify({
            clientId: "",
            clientSecret: "",
            postAsOrg: Boolean(r.postAsOrg),
            renewAccountId: acc.id,
          }),
        );
        window.location.href = r.url;
        return;
      }
      toast.info("Preencha o Client ID e Secret em LinkedIn Direto uma vez para ativar a renovação em 1 clique.", {
        duration: 7000,
      });
      navigate("/linkedin-direto");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível renovar o token do LinkedIn");
    } finally {
      setRenewingKey(null);
    }
  };

  if (loading) return null;
  const summary = summarizeAccountTokens(metaAccounts, linkedinAccounts);
  if (summary.total === 0) return null;

  const hasAlerts = summary.expired > 0 || summary.expiring > 0;

  return (
    <section
      className={`glass rounded-xl p-4 sm:p-5 space-y-3 border ${
        summary.expired > 0
          ? "border-red-500/40"
          : summary.expiring > 0
            ? "border-amber-500/40"
            : "border-border"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-semibold text-foreground flex items-center gap-2">
            {hasAlerts ? (
              <ShieldAlert className={`w-4 h-4 shrink-0 ${summary.expired > 0 ? "text-red-400" : "text-amber-400"}`} />
            ) : (
              <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
            )}
            <span>Monitor de Validade de Tokens (60 dias)</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {summary.expired > 0
              ? `${summary.expired} token(s) expirado(s) e ${summary.expiring} expirando em breve. Renove com 1 clique para evitar falhas na fila.`
              : summary.expiring > 0
                ? `${summary.expiring} conta(s) com vencimento próximo (≤ 10 dias).`
                : `Todas as ${summary.total} conta(s) diretas Meta e LinkedIn monitoradas.`}
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={() => void load()} className="gap-1.5 shrink-0">
          <RefreshCw className="w-3.5 h-3.5" />
          Atualizar validade
        </Button>
      </div>

      <div className={`grid gap-2.5 ${compact ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2"}`}>
        {metaAccounts.map((acc) => {
          const v = evaluateTokenValidity({
            platform: "meta",
            obtainedAt: acc.obtainedAt,
            expiresAt: acc.expiresAt,
            neverExpires: acc.neverExpires,
          });
          const key = `meta:${acc.id}`;
          return (
            <div
              key={key}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/40 p-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Facebook className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="text-sm font-medium text-foreground truncate">{acc.label}</span>
                  <BadgeDeValidade v={v} />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {v.neverExpires
                    ? "Token permanente (Usuário do Sistema)"
                    : v.expiresAt
                      ? `Vence em ${new Date(v.expiresAt).toLocaleDateString("pt-BR")}`
                      : "Conecte via Facebook OAuth ou verifique no Meta Business"}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!v.neverExpires && (
                  <Button
                    type="button"
                    size="sm"
                    variant={v.needsRenewal ? "default" : "outline"}
                    disabled={renewingKey === key}
                    onClick={() => void handleRenewMeta(acc)}
                    className="gap-1.5 h-8 text-xs"
                  >
                    {renewingKey === key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    Renovar em 1 clique
                  </Button>
                )}
                <Button asChild size="sm" variant="ghost" className="h-8 px-2 text-xs">
                  <Link to="/meta-business">Detalhes</Link>
                </Button>
              </div>
            </div>
          );
        })}

        {linkedinAccounts.map((acc) => {
          const v = evaluateTokenValidity({
            platform: "linkedin",
            obtainedAt: acc.obtainedAt,
            expiresAt: acc.expiresAt,
          });
          const key = `linkedin:${acc.id}`;
          return (
            <div
              key={key}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/40 p-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Linkedin className="w-4 h-4 text-sky-400 shrink-0" />
                  <span className="text-sm font-medium text-foreground truncate">{acc.label}</span>
                  <BadgeDeValidade v={v} />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {v.expiresAt
                    ? `Vence em ${new Date(v.expiresAt).toLocaleDateString("pt-BR")} (ciclo de 60 dias)`
                    : "Ciclo de 60 dias do LinkedIn"}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant={v.needsRenewal ? "default" : "outline"}
                  disabled={renewingKey === key}
                  onClick={() => void handleRenewLinkedIn(acc)}
                  className="gap-1.5 h-8 text-xs"
                >
                  {renewingKey === key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Renovar em 1 clique
                </Button>
                <Button asChild size="sm" variant="ghost" className="h-8 px-2 text-xs">
                  <Link to="/linkedin-direto">Detalhes</Link>
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
