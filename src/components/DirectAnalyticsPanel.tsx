import { useState, useEffect, useCallback } from "react";
import { RefreshCw, Loader2, AlertTriangle, Users, Eye, Heart, MessageCircle, Share2, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import PlatformIcon from "@/components/PlatformIcon";
import {
  fetchDirectAnalytics,
  type DirectAccountAnalytics,
  type DirectAnalyticsResponse,
} from "@/services/directAnalyticsService";

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString("pt-BR");
}

const SOURCE_LABEL: Record<string, string> = {
  meta: "Meta Business Direto",
  youtube: "YouTube Direto",
  linkedin: "LinkedIn Direto",
};

function Stat({ icon: Icon, label, value }: { icon: typeof Eye; label: string; value: number }) {
  return (
    <div className="flex items-center gap-1.5" title={label}>
      <Icon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
      <span className="text-sm font-semibold text-foreground">{formatNumber(value)}</span>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </div>
  );
}

function AccountCard({ account }: { account: DirectAccountAnalytics }) {
  const [expanded, setExpanded] = useState(false);
  const t = account.totals;

  return (
    <div className="glass rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <PlatformIcon platform={account.platform} size={18} />
          <div className="min-w-0">
            <p className="font-semibold text-foreground text-sm truncate">{account.label}</p>
            <p className="text-[11px] text-muted-foreground">{SOURCE_LABEL[account.source] || account.source}</p>
          </div>
        </div>
        {account.followers > 0 && (
          <div className="text-right shrink-0">
            <p className="text-lg font-bold text-foreground leading-none">{formatNumber(account.followers)}</p>
            <p className="text-[11px] text-muted-foreground">seguidores</p>
          </div>
        )}
      </div>

      {account.error ? (
        <div className="flex items-start gap-2 rounded-lg border border-yellow-500/25 bg-yellow-500/5 p-2.5">
          <AlertTriangle className="w-4 h-4 text-yellow-400 shrink-0 mt-0.5" />
          <p className="text-xs text-yellow-200/85 leading-relaxed">{account.error}</p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <Stat icon={Heart} label="curtidas" value={t.likes} />
            <Stat icon={MessageCircle} label="comentários" value={t.comments} />
            {t.shares > 0 && <Stat icon={Share2} label="compart." value={t.shares} />}
            {t.views > 0 && <Stat icon={Eye} label="visualizações" value={t.views} />}
            {t.reach > 0 && <Stat icon={Users} label="alcance" value={t.reach} />}
          </div>

          {account.warning && (
            <p className="text-[11px] text-yellow-200/60 leading-relaxed">⚠️ {account.warning}</p>
          )}

          {account.posts.length > 0 && (
            <>
              <button
                onClick={() => setExpanded((v) => !v)}
                className="text-xs text-primary hover:underline"
              >
                {expanded ? "Ocultar" : `Ver ${account.posts.length} post${account.posts.length > 1 ? "s" : ""}`}
              </button>
              {expanded && (
                <div className="space-y-2 pt-1">
                  {account.posts.map((p) => (
                    <div key={p.id} className="border-t border-border pt-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs text-foreground/90 line-clamp-2 flex-1">{p.content || "(sem texto)"}</p>
                        {p.url && (
                          <a href={p.url} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-primary shrink-0">
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[11px] text-muted-foreground">
                        <span>❤️ {formatNumber(p.likes)}</span>
                        <span>💬 {formatNumber(p.comments)}</span>
                        {p.shares > 0 && <span>🔁 {formatNumber(p.shares)}</span>}
                        {p.views > 0 && <span>👁️ {formatNumber(p.views)}</span>}
                        {p.publishedAt && <span>{new Date(p.publishedAt).toLocaleDateString("pt-BR")}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Numbers read straight from each network's own API.
 *
 * This exists because Zernio's /analytics answers HTTP 402 on this account, so
 * nothing arrives through it. The direct backends already hold their own
 * tokens, and their APIs return engagement for free — so these are the real
 * numbers, independent of any plan.
 */
export default function DirectAnalyticsPanel() {
  const [data, setData] = useState<DirectAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchDirectAnalytics({ refresh }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const accounts = data?.accounts ?? [];
  const working = accounts.filter((a) => !a.error);
  const t = data?.totals;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-bold text-foreground">Métricas diretas das redes</h2>
          <p className="text-xs text-muted-foreground">
            Lidas direto do Meta Business, YouTube e LinkedIn — sem depender da Zernio
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => load(true)} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </div>

      {loading && !data && (
        <div className="flex justify-center py-10">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {!loading && accounts.length === 0 && !error && (
        <p className="text-sm text-muted-foreground">
          Nenhuma conta direta configurada neste perfil. Conecte em Meta Business Direto, YouTube Direto ou LinkedIn Direto.
        </p>
      )}

      {t && working.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="glass rounded-xl p-3">
            <p className="text-xs text-muted-foreground">Seguidores</p>
            <p className="text-2xl font-bold text-foreground">{formatNumber(t.followers)}</p>
          </div>
          <div className="glass rounded-xl p-3">
            <p className="text-xs text-muted-foreground">Engajamento</p>
            <p className="text-2xl font-bold text-foreground">{formatNumber(t.engagement)}</p>
          </div>
          <div className="glass rounded-xl p-3">
            <p className="text-xs text-muted-foreground">Visualizações</p>
            <p className="text-2xl font-bold text-foreground">{formatNumber(t.views)}</p>
          </div>
          <div className="glass rounded-xl p-3">
            <p className="text-xs text-muted-foreground">Posts no período</p>
            <p className="text-2xl font-bold text-foreground">{formatNumber(t.posts)}</p>
          </div>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {accounts.map((a) => (
          <AccountCard key={`${a.source}-${a.platform}-${a.accountId}`} account={a} />
        ))}
      </div>
    </div>
  );
}
