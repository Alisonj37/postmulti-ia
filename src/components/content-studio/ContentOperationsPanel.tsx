import { useEffect, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, DatabaseBackup, Download, Loader2, RotateCcw, ScanSearch, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiFetch } from "@/lib/apiClient";
import type { WordPressSite } from "@/services/wordpressService";
import type { OperationalSummary } from "../../../cf-shared/contentOperations";

type BackupSummary = { id: string; label: string; createdAt: string; counts: Record<string, number> };
type DiagnosticCheck = { id: string; label: string; status: "pass" | "warn" | "block"; detail: string };

async function responseJson(response: Response, fallback: string) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || fallback);
  return data;
}

export function ContentOperationsPanel({ sites }: { sites: WordPressSite[] }) {
  const [section, setSection] = useState<"overview" | "diagnostic" | "backup">("overview");
  const [summary, setSummary] = useState<OperationalSummary | null>(null);
  const [backups, setBackups] = useState<BackupSummary[]>([]);
  const [siteId, setSiteId] = useState("");
  const [checks, setChecks] = useState<DiagnosticCheck[]>([]);
  const [backupLabel, setBackupLabel] = useState("");
  const [busy, setBusy] = useState<"overview" | "diagnostic" | "backup" | "restore" | "download" | null>(null);

  useEffect(() => {
    if (!siteId && sites[0]?.id) setSiteId(sites[0].id);
  }, [siteId, sites]);

  const loadOverview = async () => {
    setBusy("overview");
    try {
      const response = await apiFetch("/api/content-operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "overview" }),
      });
      const data = await responseJson(response, "Não foi possível carregar o relatório operacional.");
      setSummary(data.summary);
      setBackups(data.backups || []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no relatório.");
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => { void loadOverview(); }, []);

  const diagnose = async () => {
    if (!siteId) return toast.error("Escolha o site.");
    setBusy("diagnostic");
    try {
      const response = await apiFetch("/api/content-operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "diagnose", siteId }),
      });
      const data = await responseJson(response, "Não foi possível diagnosticar o site.");
      setChecks(data.checks || []);
      if (data.blockers?.length) toast.error(data.blockers.length + " bloqueio(s) de produção encontrado(s).");
      else if (data.warnings?.length) toast.warning("Diagnóstico concluído com " + data.warnings.length + " aviso(s).");
      else toast.success("Diagnóstico concluído sem bloqueios.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no diagnóstico.");
    } finally {
      setBusy(null);
    }
  };

  const createBackup = async () => {
    setBusy("backup");
    try {
      const response = await apiFetch("/api/content-operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "backup_create", label: backupLabel || "Backup manual do Content Studio" }),
      });
      await responseJson(response, "Não foi possível criar o backup.");
      setBackupLabel("");
      toast.success("Backup operacional criado sem senhas ou chaves de API.");
      await loadOverview();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao criar backup.");
    } finally {
      setBusy(null);
    }
  };

  const downloadBackup = async (backup: BackupSummary) => {
    setBusy("download");
    try {
      const response = await apiFetch("/api/content-operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "backup_get", id: backup.id }),
      });
      const data = await responseJson(response, "Não foi possível exportar o backup.");
      const blob = new Blob([JSON.stringify(data.backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "postmulti-content-backup-" + backup.createdAt.slice(0, 10) + ".json";
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success("Backup exportado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha na exportação.");
    } finally {
      setBusy(null);
    }
  };

  const restoreBackup = async (backup: BackupSummary) => {
    if (!window.confirm("Restaurar este backup? Um backup automático do estado atual será criado antes da restauração.")) return;
    setBusy("restore");
    try {
      const response = await apiFetch("/api/content-operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "backup_restore", id: backup.id, confirmId: backup.id }),
      });
      await responseJson(response, "Não foi possível restaurar o backup.");
      toast.success("Backup restaurado; o estado anterior também foi preservado.");
      await loadOverview();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha na restauração.");
    } finally {
      setBusy(null);
    }
  };

  const statusIcon = (status: DiagnosticCheck["status"]) =>
    status === "pass" ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> :
      status === "warn" ? <AlertTriangle className="w-4 h-4 text-amber-500" /> :
        <ShieldAlert className="w-4 h-4 text-destructive" />;

  return (
    <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold flex items-center gap-2"><Activity className="w-4 h-4 text-primary" /> Operações, diagnóstico e backup</h3>
        <p className="text-xs text-muted-foreground mt-1">Visão de confiabilidade, bloqueios, saúde do WordPress e recuperação dos dados operacionais do Content Studio.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={section === "overview" ? "default" : "outline"} onClick={() => setSection("overview")}><Activity className="w-3.5 h-3.5 mr-1.5" /> Visão geral</Button>
        <Button size="sm" variant={section === "diagnostic" ? "default" : "outline"} onClick={() => setSection("diagnostic")}><ScanSearch className="w-3.5 h-3.5 mr-1.5" /> Diagnóstico</Button>
        <Button size="sm" variant={section === "backup" ? "default" : "outline"} onClick={() => setSection("backup")}><DatabaseBackup className="w-3.5 h-3.5 mr-1.5" /> Backups</Button>
      </div>

      {section === "overview" && (
        <div className="space-y-3">
          <Button size="sm" variant="outline" onClick={() => void loadOverview()} disabled={busy !== null}>{busy === "overview" ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Activity className="w-4 h-4 mr-1.5" />} Atualizar relatório</Button>
          {summary && (
            <>
              <div className={"rounded-lg border p-3 text-xs " + (summary.level === "blocked" ? "border-destructive/40 bg-destructive/5" : summary.level === "attention" ? "border-amber-500/30 bg-amber-500/5" : "border-emerald-500/30 bg-emerald-500/5")}>
                <p className="font-medium">Estado: {summary.level === "healthy" ? "saudável" : summary.level === "attention" ? "requer atenção" : "bloqueado"}</p>
                {summary.blockers.map((message) => <p key={message} className="mt-1 text-destructive">• {message}</p>)}
                {summary.warnings.map((message) => <p key={message} className="mt-1 text-amber-600">• {message}</p>)}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {[
                  ["Lotes", summary.totals.batches],
                  ["Na fila", summary.totals.queuedItems],
                  ["Concluídos", summary.totals.succeededItems],
                  ["Falhas", summary.totals.failedItems],
                  ["Projetos", summary.totals.projects],
                  ["Rollbacks", summary.totals.revisions],
                  ["Web Stories", summary.totals.stories],
                  ["Kits de mídia", summary.totals.mediaKits],
                ].map(([label, value]) => <div key={String(label)} className="rounded-lg border border-border p-3"><p className="text-muted-foreground">{label}</p><p className="text-lg font-semibold mt-1">{value}</p></div>)}
              </div>
            </>
          )}
        </div>
      )}

      {section === "diagnostic" && (
        <div className="space-y-3">
          <div>
            <Label className="text-xs">Site WordPress</Label>
            <Select value={siteId} onValueChange={(value) => { setSiteId(value); setChecks([]); }}>
              <SelectTrigger><SelectValue placeholder="Escolha o site" /></SelectTrigger>
              <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <Button size="sm" onClick={() => void diagnose()} disabled={busy !== null || !siteId}>{busy === "diagnostic" ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <ScanSearch className="w-4 h-4 mr-1.5" />} Executar diagnóstico</Button>
          {checks.map((item) => <div key={item.id} className="rounded-lg border border-border p-3 flex gap-2 text-xs">{statusIcon(item.status)}<span><span className="font-medium">{item.label}</span><span className="block text-muted-foreground mt-1">{item.detail}</span></span></div>)}
        </div>
      )}

      {section === "backup" && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
            <div><Label className="text-xs">Nome do backup</Label><Input value={backupLabel} onChange={(event) => setBackupLabel(event.target.value)} placeholder="Antes da próxima versão" /></div>
            <Button size="sm" onClick={() => void createBackup()} disabled={busy !== null}><DatabaseBackup className="w-4 h-4 mr-1.5" /> Criar backup</Button>
          </div>
          <p className="text-xs text-muted-foreground">Inclui filas, projetos, rollbacks, stories, kits e históricos. Senhas do WordPress e chaves de API não entram no arquivo.</p>
          {backups.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum backup criado.</p> : backups.map((backup) => (
            <div key={backup.id} className="rounded-lg border border-border p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span><span className="font-medium">{backup.label}</span><span className="block text-muted-foreground">{new Date(backup.createdAt).toLocaleString("pt-BR")} · {Object.values(backup.counts).reduce((sum, count) => sum + count, 0)} registros</span></span>
              <span className="flex gap-1.5">
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void downloadBackup(backup)}><Download className="w-3.5 h-3.5" /></Button>
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void restoreBackup(backup)}><RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Restaurar</Button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
