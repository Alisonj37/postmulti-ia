import { useState } from "react";
import { ShieldCheck, Loader2, CheckCircle2, XCircle, Copy, Facebook, Instagram } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import type { AccountCheck, ProbeResult } from "../../cf-shared/metaTokenCheck";

/**
 * Mostra o que cada token Meta consegue fazer, capacidade por capacidade.
 *
 * Existe porque descobrir permissão que falta por tentativa e erro é caro: um
 * zero no painel não diz se o problema é o token, a permissão ou a métrica.
 * Aqui cada linha é uma chamada real ao Graph, com a resposta da Meta ao lado.
 */

interface CheckWithSummary extends AccountCheck {
  summary: { total: number; ok: number; failing: string[] };
  missing: string[];
}

function Probe({ p }: { p: ProbeResult }) {
  return (
    <div className="flex items-start gap-2 py-1.5">
      {p.ok ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
      ) : (
        <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
      )}
      <div className="min-w-0">
        <p className={cn("text-xs", p.ok ? "text-foreground" : "text-red-300")}>{p.label}</p>
        {!p.ok && p.detail && <p className="text-[11px] text-muted-foreground break-words">{p.detail}</p>}
        {!p.ok && p.hint && <p className="text-[11px] text-amber-400">{p.hint}</p>}
      </div>
    </div>
  );
}

export default function MetaTokenCheck() {
  const [running, setRunning] = useState(false);
  const [checks, setChecks] = useState<CheckWithSummary[] | null>(null);
  const [reason, setReason] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    setReason(null);
    try {
      const res = await apiFetch("/api/meta-token-check");
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
      setChecks(data.checks || []);
      setReason(data.reason || null);
      const broken = (data.checks || []).filter((c: CheckWithSummary) => c.summary.failing.length > 0).length;
      toast[broken > 0 ? "warning" : "success"](
        broken > 0 ? `${broken} conta(s) com pendência` : "Todos os tokens estão completos",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao verificar os tokens");
    } finally {
      setRunning(false);
    }
  };

  const copyMissing = async (perms: string[]) => {
    try {
      await navigator.clipboard.writeText(perms.join(", "));
      toast.success("Permissões copiadas — cole no Graph API Explorer");
    } catch {
      toast.error("Não consegui copiar");
    }
  };

  return (
    <div className="glass rounded-xl p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" /> Verificar tokens
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Testa cada capacidade direto na API da Meta e diz o que falta.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={run} disabled={running}>
          {running ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ShieldCheck className="w-4 h-4 mr-2" />}
          {running ? "Testando..." : "Testar agora"}
        </Button>
      </div>

      {reason && <p className="text-xs text-muted-foreground">{reason}</p>}

      {checks?.map((c) => (
        <div key={c.accountId} className="rounded-lg border border-border p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">{c.label}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {c.neverExpires ? (
                <span className="text-[11px] px-2 py-0.5 rounded-md border border-emerald-500/30 text-emerald-400">
                  Permanente
                </span>
              ) : c.tokenExpiresAt ? (
                <span className="text-[11px] px-2 py-0.5 rounded-md border border-border text-muted-foreground">
                  Vence em {new Date(c.tokenExpiresAt).toLocaleDateString("pt-BR")}
                </span>
              ) : null}
              <span
                className={cn(
                  "text-[11px] px-2 py-0.5 rounded-md border",
                  c.summary.failing.length === 0
                    ? "border-emerald-500/30 text-emerald-400"
                    : "border-amber-500/30 text-amber-400",
                )}
              >
                {c.summary.ok}/{c.summary.total} funcionando
              </span>
            </div>
          </div>

          {c.facebook.length > 0 && (
            <div>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1 mb-0.5">
                <Facebook className="w-3 h-3" /> Facebook
              </p>
              {c.facebook.map((p) => <Probe key={p.id} p={p} />)}
            </div>
          )}

          {c.instagram.length > 0 && (
            <div>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1 mb-0.5">
                <Instagram className="w-3 h-3" /> Instagram
              </p>
              {c.instagram.map((p) => <Probe key={p.id} p={p} />)}
            </div>
          )}

          {c.missing.length > 0 && (
            <div className="rounded-md bg-amber-500/10 border border-amber-500/20 p-2.5 space-y-1.5">
              <p className="text-[11px] text-amber-300">
                Gere um token novo no Graph API Explorer marcando: <strong>{c.missing.join(", ")}</strong>
              </p>
              <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => copyMissing(c.missing)}>
                <Copy className="w-3 h-3 mr-1" /> Copiar permissões
              </Button>
            </div>
          )}

          {/* Escopos são informativos: ter o escopo não garante que a chamada
              funciona, então eles nunca substituem as sondagens acima. */}
          {c.scopes && c.scopes.length > 0 && (
            <p className="text-[10px] text-muted-foreground break-words">
              Escopos do token: {c.scopes.join(", ")}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
