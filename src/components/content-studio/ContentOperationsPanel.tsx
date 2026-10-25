import { useEffect, useState, type ChangeEvent } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  DatabaseBackup,
  Download,
  FileCode2,
  Globe,
  Loader2,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiFetch } from "@/lib/apiClient";
import type { WordPressSite } from "@/services/wordpressService";
import type { OperationalSummary } from "../../../cf-shared/contentOperations";
import type {
  RestoreSiteCloneOptions,
  RestoreSiteCloneResult,
  WordPressSiteCloneBundle,
} from "../../../cf-shared/wordpressSiteClone";

type BackupSummary = { id: string; label: string; createdAt: string; counts: Record<string, number> };
type DiagnosticCheck = { id: string; label: string; status: "pass" | "warn" | "block"; detail: string };

async function responseJson(response: Response, fallback: string) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || fallback);
  return data;
}

function triggerFileDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ContentOperationsPanel({ sites }: { sites: WordPressSite[] }) {
  const [section, setSection] = useState<"overview" | "diagnostic" | "backup">("overview");
  const [summary, setSummary] = useState<OperationalSummary | null>(null);
  const [backups, setBackups] = useState<BackupSummary[]>([]);
  const [siteId, setSiteId] = useState("");
  const [targetSiteId, setTargetSiteId] = useState("");
  const [checks, setChecks] = useState<DiagnosticCheck[]>([]);
  const [backupLabel, setBackupLabel] = useState("");
  const [busy, setBusy] = useState<
    "overview" | "diagnostic" | "backup" | "restore" | "download" | "wp_clone_export" | "wp_clone_restore" | null
  >(null);

  const [cloneBundle, setCloneBundle] = useState<WordPressSiteCloneBundle | null>(null);
  const [cloneWxrXml, setCloneWxrXml] = useState<string>("");
  const [restoreResult, setRestoreResult] = useState<RestoreSiteCloneResult | null>(null);
  const [restoreOptions, setRestoreOptions] = useState<RestoreSiteCloneOptions>({
    restorePlugins: true,
    restoreAdsenseAndScripts: true,
    restoreSeoOptions: true,
    restoreThemeMods: true,
    restoreThemeFiles: true,
    restoreCategoriesAndTags: true,
    restorePages: true,
    restorePosts: true,
    restoreMenus: true,
    overwriteExistingPostsAndPages: true,
  });

  useEffect(() => {
    if (!siteId && sites[0]?.id) setSiteId(sites[0].id);
    if (!targetSiteId && sites[0]?.id) setTargetSiteId(sites[0].id);
  }, [siteId, targetSiteId, sites]);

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
      triggerFileDownload(
        JSON.stringify(data.backup, null, 2),
        "postmulti-content-backup-" + backup.createdAt.slice(0, 10) + ".json",
        "application/json"
      );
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

  const exportFullSiteClone = async () => {
    if (!siteId) return toast.error("Escolha o site WordPress de origem.");
    setBusy("wp_clone_export");
    setRestoreResult(null);
    try {
      const response = await apiFetch("/api/content-operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "wp_full_clone_export", siteId }),
      });
      const data = await responseJson(response, "Não foi possível clonar o site WordPress.");
      const bundle = data.bundle as WordPressSiteCloneBundle;
      setCloneBundle(bundle);
      setCloneWxrXml(String(data.wxrXml || ""));
      toast.success(
        `Clone completo gerado: ${bundle.posts.length} post(s), ${bundle.pages.length} página(s), ${bundle.plugins.length} plugin(s) e ${Object.keys(bundle.activeTheme.files || {}).length} arquivo(s) do tema.`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao exportar clone completo.");
    } finally {
      setBusy(null);
    }
  };

  const handleUploadCloneJson = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WordPressSiteCloneBundle;
      if (!parsed || parsed.schemaVersion !== "postmulti-wp-clone/v1") {
        throw new Error("O arquivo selecionado não é um pacote de clone completo do PostMulti IA.");
      }
      setCloneBundle(parsed);
      setCloneWxrXml("");
      setRestoreResult(null);
      toast.success(`Arquivo de clone carregado (${parsed.sourceSite.blogname || parsed.sourceSite.baseUrl}).`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Arquivo JSON inválido.");
    } finally {
      event.target.value = "";
    }
  };

  const restoreFullSiteClone = async () => {
    if (!cloneBundle) return toast.error("Gere ou carregue um arquivo de clone primeiro.");
    if (!targetSiteId) return toast.error("Escolha o site WordPress de destino.");
    const targetSite = sites.find((s) => s.id === targetSiteId);
    const confirmMsg = `Confirmar a restauração/clonagem completa no site "${targetSite?.label || targetSiteId}" (${targetSite?.baseUrl || ""})? Todos os posts, páginas, plugins, tema, SEO e códigos Google AdSense selecionados serão aplicados sem quebrar o site.`;
    if (!window.confirm(confirmMsg)) return;

    setBusy("wp_clone_restore");
    setRestoreResult(null);
    try {
      const response = await apiFetch("/api/content-operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "wp_full_clone_restore",
          targetSiteId,
          bundle: cloneBundle,
          options: restoreOptions,
        }),
      });
      const data = await responseJson(response, "Não foi possível restaurar o clone no site de destino.");
      const result = data.result as RestoreSiteCloneResult;
      setRestoreResult(result);
      toast.success("Site WordPress restaurado com sucesso na hospedagem de destino!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao restaurar clone.");
    } finally {
      setBusy(null);
    }
  };

  const statusIcon = (status: DiagnosticCheck["status"]) =>
    status === "pass" ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> :
      status === "warn" ? <AlertTriangle className="w-4 h-4 text-amber-500" /> :
        <ShieldAlert className="w-4 h-4 text-destructive" />;

  const safeSlug = (cloneBundle?.sourceSite.blogname || "wordpress-site")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "site";

  return (
    <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold flex items-center gap-2"><Activity className="w-4 h-4 text-primary" /> Operações, diagnóstico e backup</h3>
        <p className="text-xs text-muted-foreground mt-1">Visão de confiabilidade, bloqueios, saúde do WordPress, clonagem integral de sites (com Google AdSense, tema e plugins) e recuperação operacional.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={section === "overview" ? "default" : "outline"} onClick={() => setSection("overview")}><Activity className="w-3.5 h-3.5 mr-1.5" /> Visão geral</Button>
        <Button size="sm" variant={section === "diagnostic" ? "default" : "outline"} onClick={() => setSection("diagnostic")}><ScanSearch className="w-3.5 h-3.5 mr-1.5" /> Diagnóstico</Button>
        <Button size="sm" variant={section === "backup" ? "default" : "outline"} onClick={() => setSection("backup")}><DatabaseBackup className="w-3.5 h-3.5 mr-1.5" /> Backups & Clone Completo</Button>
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
        <div className="space-y-5">
          {/* BLOCO 1: CLONE & BACKUP INTEGRAL DO SITE WORDPRESS (PARA HOSPEDAGEM COMPARTILHADA) */}
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-primary flex items-center gap-1.5">
                  <Globe className="w-4 h-4" /> Clone & Backup Integral do Site WordPress (Qualquer Hospedagem Compartilhada)
                </h4>
                <p className="text-xs text-muted-foreground mt-1">
                  Clona o site inteiro sem perder nada e sem quebrar o site: todos os <strong>Posts</strong>, <strong>Páginas</strong>, <strong>Categorias</strong>, <strong>Menus</strong>, <strong>Plugins</strong>, <strong>Tema Ativo (com todos os arquivos PHP/CSS/JS)</strong>, <strong>SEO (Rank Math / Yoast / robots.txt / llms.txt)</strong> e todos os códigos do <strong>Google AdSense (ca-pub, scripts head/footer, widgets e ads.txt)</strong>.
                </p>
              </div>
              <a
                href="/postmulti-connector.php"
                download="postmulti-connector.php"
                className="inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-background px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
              >
                <FileCode2 className="w-3.5 h-3.5" /> Baixar Conector v1.6.0 (mu-plugin)
              </a>
            </div>

            {/* Etapa 1: Exportar Clone Completo */}
            <div className="rounded-lg border border-border bg-background/80 p-3 space-y-3">
              <p className="text-xs font-semibold">1. Clonar / Exportar Site WordPress de Origem</p>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
                <div>
                  <Label className="text-xs">Site WordPress de Origem</Label>
                  <Select value={siteId} onValueChange={setSiteId}>
                    <SelectTrigger><SelectValue placeholder="Escolha o site para clonar" /></SelectTrigger>
                    <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label} ({site.baseUrl})</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <Button size="sm" onClick={() => void exportFullSiteClone()} disabled={busy !== null || !siteId}>
                  {busy === "wp_clone_export" ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <CopyCheck className="w-4 h-4 mr-1.5" />}
                  Clonar Site Inteiro Agora
                </Button>
              </div>

              {cloneBundle && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4" /> Clone Completo Capturado: {cloneBundle.sourceSite.blogname} ({cloneBundle.sourceSite.baseUrl})
                      </p>
                      <p className="text-muted-foreground mt-0.5">
                        Exportado em {new Date(cloneBundle.exportedAt).toLocaleString("pt-BR")} · Tema: <strong>{cloneBundle.activeTheme.name || cloneBundle.activeTheme.stylesheet || "Padrão"}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                    {[
                      ["Posts + SEO", cloneBundle.posts.length],
                      ["Páginas", cloneBundle.pages.length],
                      ["Categorias/Tags", cloneBundle.categories.length + cloneBundle.tags.length],
                      ["Menus", cloneBundle.menus.length],
                      ["Plugins", cloneBundle.plugins.length],
                      ["Arqs. do Tema", Object.keys(cloneBundle.activeTheme.files || {}).length],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="rounded border border-border bg-background/90 p-2">
                        <span className="text-muted-foreground block text-[11px]">{label}</span>
                        <span className="font-semibold text-sm">{val}</span>
                      </div>
                    ))}
                  </div>

                  {/* Relatório de Proteção Google AdSense */}
                  <div className="rounded border border-amber-500/30 bg-amber-500/5 p-2.5 space-y-1">
                    <p className="font-semibold text-amber-700 dark:text-amber-300">
                      Proteção Google AdSense & Códigos de Verificação:
                    </p>
                    <p className="text-muted-foreground">
                      • <strong>Publisher IDs (ca-pub) detectados:</strong>{" "}
                      {cloneBundle.adsenseAndScripts.summary.detectedPublisherIds.length > 0
                        ? cloneBundle.adsenseAndScripts.summary.detectedPublisherIds.join(", ")
                        : "Nenhum ID ca-pub explícito encontrado (scripts de tema/widgets continuam preservados)"}
                    </p>
                    <p className="text-muted-foreground">
                      • <strong>Arquivo ads.txt:</strong>{" "}
                      {cloneBundle.adsenseAndScripts.summary.hasAdsTxt
                        ? `Preservado (${cloneBundle.adsenseAndScripts.summary.adsTxtLineCount} linha(s))`
                        : "Vazio no site de origem"}{" "}
                      · <strong>Scripts Head/Footer/Widgets:</strong> {cloneBundle.adsenseAndScripts.summary.preservedSnippetsCount} bloco(s) preservado(s)
                      {cloneBundle.adsenseAndScripts.summary.sources.length > 0 && ` (${cloneBundle.adsenseAndScripts.summary.sources.join(", ")})`}
                    </p>
                  </div>

                  {/* Botões de Download para Qualquer Hospedagem Compartilhada */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      size="sm"
                      onClick={() =>
                        triggerFileDownload(
                          JSON.stringify(cloneBundle, null, 2),
                          `clone-completo-${safeSlug}-${cloneBundle.exportedAt.slice(0, 10)}.json`,
                          "application/json"
                        )
                      }
                    >
                      <Download className="w-3.5 h-3.5 mr-1.5" /> Baixar Clone Completo (.json)
                    </Button>

                    {cloneWxrXml && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          triggerFileDownload(
                            cloneWxrXml,
                            `wordpress-wxr-${safeSlug}-${cloneBundle.exportedAt.slice(0, 10)}.xml`,
                            "application/xml"
                          )
                        }
                      >
                        <Download className="w-3.5 h-3.5 mr-1.5" /> Baixar XML Nativo WordPress (.xml WXR)
                      </Button>
                    )}

                    {cloneBundle.adsenseAndScripts.adsTxt && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          triggerFileDownload(cloneBundle.adsenseAndScripts.adsTxt, "ads.txt", "text/plain")
                        }
                      >
                        <Download className="w-3.5 h-3.5 mr-1.5" /> Baixar ads.txt (AdSense)
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Etapa 2: Importar / Restaurar em Qualquer Hospedagem Compartilhada */}
            <div className="rounded-lg border border-border bg-background/80 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold">2. Importar / Restaurar Clone em Site WordPress (Qualquer Hospedagem Compartilhada)</p>
                  <p className="text-[11px] text-muted-foreground">
                    Instale um WordPress limpo na nova hospedagem compartilhada (Hostinger, cPanel, HostGator, etc.), coloque o <code>postmulti-connector.php</code> em <code>wp-content/mu-plugins/</code>, conecte o site no PostMulti IA e restaure abaixo em 1 clique.
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 cursor-pointer rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium hover:bg-accent transition-colors">
                  <Upload className="w-3.5 h-3.5" /> Carregar Arquivo .json de Clone
                  <input type="file" accept=".json,application/json" onChange={(e) => void handleUploadCloneJson(e)} className="hidden" />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {[
                  ["restorePlugins", "Instalar e ativar todos os plugins ativos (via WordPress.org)"],
                  ["restoreAdsenseAndScripts", "Restaurar códigos Google AdSense (<head>, <footer>, widgets) e ads.txt"],
                  ["restoreSeoOptions", "Restaurar SEO (Rank Math, Yoast, robots.txt e llms.txt)"],
                  ["restoreThemeMods", "Restaurar personalizações visuais do tema (Customizer / theme_mods)"],
                  ["restoreThemeFiles", "Restaurar arquivos do tema (functions.php, header.php, style.css com checagem PHP)"],
                  ["restorePosts", "Restaurar todos os Posts, Páginas, Categorias, Tags e Menus"],
                ].map(([key, label]) => (
                  <label key={String(key)} className="flex items-center gap-2 rounded border border-border p-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(restoreOptions[key as keyof RestoreSiteCloneOptions])}
                      onChange={(e) =>
                        setRestoreOptions((prev) => ({
                          ...prev,
                          [key]: e.target.checked,
                          ...(key === "restorePosts"
                            ? {
                                restorePages: e.target.checked,
                                restoreCategoriesAndTags: e.target.checked,
                                restoreMenus: e.target.checked,
                              }
                            : {}),
                        }))
                      }
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
                <div>
                  <Label className="text-xs">Site WordPress de Destino (Hospedagem Compartilhada)</Label>
                  <Select value={targetSiteId} onValueChange={setTargetSiteId}>
                    <SelectTrigger><SelectValue placeholder="Escolha o site de destino" /></SelectTrigger>
                    <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label} ({site.baseUrl})</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <Button size="sm" onClick={() => void restoreFullSiteClone()} disabled={busy !== null || !cloneBundle || !targetSiteId}>
                  {busy === "wp_clone_restore" ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <RotateCcw className="w-4 h-4 mr-1.5" />}
                  Restaurar Clone Completo no Destino
                </Button>
              </div>

              {restoreResult && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2 text-xs">
                  <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Restauração Concluída em {restoreResult.targetSiteUrl}
                  </p>
                  <p className="text-muted-foreground">
                    • <strong>Posts restaurados:</strong> {restoreResult.counts.postsRestored} · <strong>Páginas:</strong> {restoreResult.counts.pagesRestored} · <strong>Categorias/Tags:</strong> {restoreResult.counts.categoriesSynced + restoreResult.counts.tagsSynced} · <strong>Menus:</strong> {restoreResult.counts.menusRestored}
                  </p>
                  <p className="text-muted-foreground">
                    • <strong>Plugins instalados/ativados:</strong> {restoreResult.counts.pluginsInstalledOrActivated} · <strong>Arquivos do tema gravados:</strong> {restoreResult.counts.themeFilesSaved} · <strong>Google AdSense & ads.txt:</strong> {restoreResult.adsenseRestored ? "100% Restaurados" : "Aplicados via conteúdo"}
                  </p>
                  {restoreResult.warnings.length > 0 && (
                    <div className="text-amber-600 space-y-0.5 pt-1">
                      {restoreResult.warnings.slice(0, 5).map((w, idx) => <p key={idx}>• {w}</p>)}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* BLOCO 2: BACKUP OPERACIONAL DO CONTENT STUDIO */}
          <div className="rounded-xl border border-border p-3 space-y-3">
            <p className="text-xs font-semibold">Backup Operacional Interno do Content Studio (Filas, Projetos, Rollbacks e Web Stories)</p>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
              <div><Label className="text-xs">Nome do backup</Label><Input value={backupLabel} onChange={(event) => setBackupLabel(event.target.value)} placeholder="Antes da próxima versão" /></div>
              <Button size="sm" onClick={() => void createBackup()} disabled={busy !== null}><DatabaseBackup className="w-4 h-4 mr-1.5" /> Criar backup</Button>
            </div>
            <p className="text-xs text-muted-foreground">Inclui filas, projetos, rollbacks, stories, kits e históricos. Senhas do WordPress e chaves de API não entram no arquivo.</p>
            {backups.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum backup operacional criado.</p> : backups.map((backup) => (
              <div key={backup.id} className="rounded-lg border border-border p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span><span className="font-medium">{backup.label}</span><span className="block text-muted-foreground">{new Date(backup.createdAt).toLocaleString("pt-BR")} · {Object.values(backup.counts).reduce((sum, count) => sum + count, 0)} registros</span></span>
                <span className="flex gap-1.5">
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void downloadBackup(backup)}><Download className="w-3.5 h-3.5" /></Button>
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void restoreBackup(backup)}><RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Restaurar</Button>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
