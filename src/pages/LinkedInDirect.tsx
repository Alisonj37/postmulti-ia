import { useCallback, useEffect, useState, useRef } from "react";
import { Linkedin, Plus, Trash2, Pencil, Loader2, Send, Upload, Link2, Info, X, History, CheckCircle2, XCircle, Copy, RefreshCw, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  fetchLinkedInAccounts,
  saveLinkedInAccount,
  deleteLinkedInAccount,
  publishToLinkedIn,
  fetchLinkedInHistory,
  exchangeLinkedInCode,
  startLinkedInLogin,
  refreshLinkedInAccount,
  type LinkedInAccount,
  type LinkedInHistoryEntry,
} from "@/services/linkedinService";
import { evaluateTokenValidity } from "../../cf-shared/tokenValidity";
import { hasApiKey } from "@/services/apiKeyService";
import { uploadMedia, getCloudinaryConfig, toDirectUrl } from "@/services/cloudinaryService";
import { apiFetch } from "@/lib/apiClient";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Destacado } from "@/components/Destacado";

const emptyForm = { id: "", label: "", accessToken: "", authorUrn: "" };
const CONNECT_SESSION_KEY = "pmia_linkedin_connect";

export default function LinkedInDirect() {
  const { t, dataHora } = useIdioma();
  const [accounts, setAccounts] = useState<LinkedInAccount[]>([]);
  const [kvConfigured, setKvConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const [connectClientId, setConnectClientId] = useState("");
  const [connectClientSecret, setConnectClientSecret] = useState("");
  const [hasSavedCredentials, setHasSavedCredentials] = useState(false);
  const [postAsOrg, setPostAsOrg] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [renewingId, setRenewingId] = useState<string | null>(null);
  const redirectUri = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : "";

  const [selectedId, setSelectedId] = useState<string>("");
  const [message, setMessage] = useState("");
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [importingLink, setImportingLink] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [history, setHistory] = useState<LinkedInHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(() => {
    setLoading(true);
    fetchLinkedInAccounts()
      .then((data) => {
        setAccounts(data.accounts);
        setKvConfigured(data.kvConfigured);
        setSelectedId((current) => current || data.accounts[0]?.id || "");
      })
      .catch(() => toast.error(tRef.current("li.erroCarregarContas")))
      .finally(() => setLoading(false));
  }, []);

  const loadHistory = () => {
    setHistoryLoading(true);
    fetchLinkedInHistory()
      .then(setHistory)
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  };

  useEffect(() => {
    load();
    hasApiKey("linkedin_client_id").then(setHasSavedCredentials).catch(() => {});
  }, [load]);
  useEffect(loadHistory, []);

  // Second half of the "Conectar com LinkedIn" flow: LinkedIn redirects back
  // to this same page with ?code=... — pick up the state we stashed before
  // navigating away and finish the token exchange.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const oauthError = params.get("error_description") || params.get("error");
    if (oauthError) {
      toast.error(`LinkedIn: ${oauthError}`, { duration: 9000 });
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }
    if (!code) return;
    const stashed = sessionStorage.getItem(CONNECT_SESSION_KEY);
    window.history.replaceState({}, "", window.location.pathname);
    if (!stashed) return;
    sessionStorage.removeItem(CONNECT_SESSION_KEY);
    const { clientId, clientSecret, postAsOrg: wasOrg, renewAccountId } = JSON.parse(stashed) as {
      clientId?: string;
      clientSecret?: string;
      postAsOrg?: boolean;
      renewAccountId?: string;
    };
    setConnecting(true);
    exchangeLinkedInCode({
      code,
      clientId: clientId || undefined,
      clientSecret: clientSecret || undefined,
      redirectUri: `${window.location.origin}${window.location.pathname}`,
      accountId: renewAccountId,
    })
      .then((result) => {
        if (result.updatedAccount) {
          toast.success(`Token de "${result.updatedAccount.label}" renovado com sucesso!`);
          load();
          return;
        }
        toast.success(t("li.conectado"));
        setHasSavedCredentials(true);
        setForm({
          id: "",
          label: "",
          accessToken: result.accessToken,
          authorUrn: wasOrg ? "" : result.personUrn || "",
        });
        setShowForm(true);
        if (!result.personUrn) {
          toast.info(t("li.semUrnAutomatico"));
        }
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : t("li.erroConectar"), { duration: 9000 }))
      .finally(() => setConnecting(false));
    // Roda UMA vez: o ?code= do LinkedIn só pode ser trocado por token uma
    // vez, e já é apagado da URL aqui em cima. Reagir a `t` faria este efeito
    // rodar de novo ao trocar de idioma, sobre um código já gasto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedAccount = accounts.find((a) => a.id === selectedId);

  const handleConnect = async () => {
    const hasManual = Boolean(connectClientId.trim() && connectClientSecret.trim());
    if (!hasManual && !hasSavedCredentials) {
      toast.error(t("li.preenchaClient"));
      return;
    }
    if (hasManual) {
      sessionStorage.setItem(
        CONNECT_SESSION_KEY,
        JSON.stringify({ clientId: connectClientId.trim(), clientSecret: connectClientSecret.trim(), postAsOrg }),
      );
      const scope = postAsOrg ? "openid profile w_organization_social" : "openid profile w_member_social";
      const authorizeUrl = `https://www.linkedin.com/oauth/v2/authorization?${new URLSearchParams({
        response_type: "code",
        client_id: connectClientId.trim(),
        redirect_uri: redirectUri,
        scope,
      }).toString()}`;
      window.location.href = authorizeUrl;
      return;
    }
    setConnecting(true);
    try {
      const r = await startLinkedInLogin({ redirectUri, postAsOrg });
      sessionStorage.setItem(
        CONNECT_SESSION_KEY,
        JSON.stringify({ clientId: "", clientSecret: "", postAsOrg }),
      );
      window.location.href = r.url;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("li.erroConectar"), { duration: 9000 });
      setConnecting(false);
    }
  };

  const handleRenewAccount = async (acc: LinkedInAccount) => {
    setRenewingId(acc.id);
    try {
      const r = await refreshLinkedInAccount(acc.id, redirectUri);
      if (r.refreshed) {
        toast.success(`Token de "${acc.label}" renovado automaticamente!`);
        load();
        return;
      }
      if (r.needsOAuth && r.url) {
        sessionStorage.setItem(
          CONNECT_SESSION_KEY,
          JSON.stringify({ clientId: "", clientSecret: "", postAsOrg: Boolean(r.postAsOrg), renewAccountId: acc.id }),
        );
        window.location.href = r.url;
        return;
      }
      toast.info("Preencha o Client ID e Secret acima uma vez e conecte para habilitar a renovação em 1 clique.", {
        duration: 7000,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao renovar token do LinkedIn");
    } finally {
      setRenewingId(null);
    }
  };

  const openNewAccountForm = () => {
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEditAccountForm = (acc: LinkedInAccount) => {
    setForm({ id: acc.id, label: acc.label, accessToken: "", authorUrn: acc.authorUrn });
    setShowForm(true);
  };

  const handleSaveAccount = async () => {
    if (!form.label || !form.authorUrn) {
      toast.error(t("li.preenchaNomeUrn"));
      return;
    }
    if (!form.id && !form.accessToken) {
      toast.error(t("li.conecteOuToken"));
      return;
    }
    setSaving(true);
    try {
      await saveLinkedInAccount({
        id: form.id || undefined,
        label: form.label,
        accessToken: form.accessToken || undefined,
        authorUrn: form.authorUrn,
      });
      toast.success(form.id ? "Conta atualizada!" : "Conta do LinkedIn salva!");
      setForm(emptyForm);
      setShowForm(false);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("comum.erroSalvarConta"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteLinkedInAccount(id);
      toast.success(t("comum.contaRemovida"));
      if (selectedId === id) setSelectedId("");
      load();
    } catch {
      toast.error(t("comum.erroRemoverConta"));
    }
  };

  const handleFile = async (file: File) => {
    const cfg = await getCloudinaryConfig();
    if (!cfg) {
      toast.error(t("li.configureCloudinaryImagem"));
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      setMediaUrl(uploaded.originalUrl);
      toast.success(t("li.imagemEnviada"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar imagem");
    } finally {
      setUploading(false);
    }
  };

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error(t("li.coleLinkImagem"));
      return;
    }
    setImportingLink(true);
    try {
      const res = await apiFetch(`/api/fetch-video?url=${encodeURIComponent(toDirectUrl(url))}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `Erro ${res.status}` }));
        throw new Error(err.error || `Erro ${res.status}`);
      }
      const blob = await res.blob();
      const name = url.split("/").pop()?.split("?")[0] || "image";
      const file = new File([blob], name, { type: blob.type || "image/jpeg" });
      await handleFile(file);
      setLinkUrl("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("comum.erroImportarLink"), { duration: 9000 });
    } finally {
      setImportingLink(false);
    }
  };

  const handlePublish = async () => {
    if (!selectedAccount) {
      toast.error(t("li.selecioneConta"));
      return;
    }
    if (!message.trim() && !mediaUrl) {
      toast.error(t("li.escrevaTextoOuImagem"));
      return;
    }
    setPublishing(true);
    try {
      const result = await publishToLinkedIn({
        accountId: selectedAccount.id,
        message,
        mediaUrl: mediaUrl || undefined,
        mediaType: mediaUrl ? "image" : undefined,
      });
      if (result.ok) {
        toast.success(t("li.publicado"));
        setMessage("");
        setMediaUrl(null);
        loadHistory();
      } else {
        toast.error(result.error || t("comum.erroPublicar"), { duration: 9000 });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("comum.erroPublicar"), { duration: 9000 });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Linkedin className="w-6 h-6 text-primary" />
          {t("li.titulo")}
        </h1>
        <p className="text-muted-foreground text-sm">{t("li.subtitulo")}</p>
      </div>

      {!kvConfigured && (
        <div className="glass rounded-xl p-4 border border-amber-500/30">
          <p className="text-sm text-amber-400">{t("comum.semKv")}</p>
        </div>
      )}

      <div className="glass rounded-xl p-4 border border-amber-500/20 flex gap-3">
        <Info className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs text-muted-foreground space-y-1">
          <p><Destacado texto={t("li.avisoToken")} /></p>
          <p><Destacado texto={t("li.guia1")} /></p>
          <p><Destacado texto={t("li.guia2")} /></p>
          <p><Destacado texto={t("li.guia3")} /> <code className="break-all">{redirectUri}</code></p>
          <p><Destacado texto={t("li.guia4")} /></p>
        </div>
      </div>

      {/* Connect flow */}
      <div className="glass rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-foreground">{t("li.conectar")}</h3>
          {hasSavedCredentials && (
            <span className="text-[11px] px-2 py-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              Credenciais salvas no cofre (1 clique ativo)
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">{t("li.clientId")}</Label>
            <Input value={connectClientId} onChange={(e) => setConnectClientId(e.target.value)} placeholder="86xxxxxxxxxxx" className="text-sm bg-accent/20 border-border" />
          </div>
          <div>
            <Label className="text-xs">Client Secret</Label>
            <Input type="password" value={connectClientSecret} onChange={(e) => setConnectClientSecret(e.target.value)} placeholder="WPL_AP1..." className="text-sm bg-accent/20 border-border" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Input readOnly value={redirectUri} className="text-xs bg-accent/20 border-border" />
          <Button type="button" size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(redirectUri); toast.success(t("li.copiado")); }} className="gap-1.5 shrink-0">
            <Copy className="w-3.5 h-3.5" /> {t("li.copiar")}
          </Button>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setPostAsOrg(false)} className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${!postAsOrg ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
            {t("li.perfilPessoal")}
          </button>
          <button onClick={() => setPostAsOrg(true)} className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${postAsOrg ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
            {t("li.paginaEmpresa")}
          </button>
        </div>
        <Button onClick={handleConnect} disabled={connecting} className="gap-2">
          {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Linkedin className="w-4 h-4" />}
          {connecting ? t("li.conectando") : t("li.conectar")}
        </Button>
      </div>

      {/* Accounts */}
      <div className="glass rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-foreground">{t("li.contasConfiguradas")}</h3>
          <Button size="sm" variant="outline" className="gap-1" onClick={() => (showForm ? setShowForm(false) : openNewAccountForm())}>
            <Plus className="w-4 h-4" /> {showForm ? t("comum.cancelar") : t("li.adicionarManual")}
          </Button>
        </div>

        {showForm && (
          <div className="rounded-lg border border-border p-4 space-y-3">
            {form.id && <p className="text-xs text-primary font-medium">{t("comum.editandoConta")}</p>}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">{t("comum.nomeParaIdentificar")}</Label>
                <Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder={t("li.exemploPerfil")} className="text-sm bg-accent/20 border-border" />
              </div>
              <div>
                <Label className="text-xs">{t("li.urn")}</Label>
                <Input value={form.authorUrn} onChange={(e) => setForm({ ...form, authorUrn: e.target.value })} placeholder={t("li.urnPlaceholder")} className="text-sm bg-accent/20 border-border" />
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs">Access Token {!form.id && "*"}</Label>
                <Input
                  type="password"
                  value={form.accessToken}
                  onChange={(e) => setForm({ ...form, accessToken: e.target.value })}
                  placeholder={form.id ? t("comum.deixeEmBrancoManter") : t("li.tokenAoConectar")}
                  className="text-sm bg-accent/20 border-border"
                />
              </div>
            </div>
            <Button onClick={handleSaveAccount} disabled={saving} className="gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {form.id ? t("comum.salvarAlteracoes") : t("comum.salvarConta")}
            </Button>
          </div>
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">{t("comum.carregando")}</p>
        ) : accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("li.semContas")}</p>
        ) : (
          <div className="space-y-2">
            {accounts.map((acc) => {
              const val = evaluateTokenValidity({
                platform: "linkedin",
                obtainedAt: acc.obtainedAt,
                expiresAt: acc.expiresAt,
              });
              return (
                <div
                  key={acc.id}
                  onClick={() => setSelectedId(acc.id)}
                  className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border cursor-pointer transition ${selectedId === acc.id ? "border-primary bg-primary/10" : "border-border"}`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <Linkedin className="w-4 h-4 text-blue-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-medium text-foreground truncate">{acc.label}</p>
                        {val.status === "healthy" && val.daysRemaining !== null && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            Válido · {val.daysRemaining}d
                          </span>
                        )}
                        {val.status === "expiring" && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                            <AlertTriangle className="w-2.5 h-2.5" /> {t("li.tokenExpirando", { dias: val.daysElapsed ?? 50 })}
                          </span>
                        )}
                        {val.status === "expired" && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/30">
                            <XCircle className="w-2.5 h-2.5" /> Token expirado
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground break-all">{t("li.linhaConta", { urn: acc.authorUrn, token: acc.accessToken })}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant={val.needsRenewal ? "default" : "outline"}
                      disabled={renewingId === acc.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRenewAccount(acc);
                      }}
                      className="h-7 px-2 text-[11px] gap-1"
                      title="Renovar token em 1 clique"
                    >
                      {renewingId === acc.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                      Renovar
                    </Button>
                    <button onClick={(e) => { e.stopPropagation(); openEditAccountForm(acc); }} className="p-1.5 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); handleDelete(acc.id); }} className="p-1.5 rounded-md text-muted-foreground hover:text-red-400 hover:bg-red-500/10">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Compose / publish */}
      {accounts.length > 0 && (
        <div className="glass rounded-xl p-5 space-y-4">
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><Send className="w-4 h-4 text-primary" /> {t("comum.publicar")}</h3>

          <div>
            <Label className="text-xs mb-1 block">{t("comum.conta")}</Label>
            <div className="flex flex-wrap gap-2">
              {accounts.map((acc) => (
                <button key={acc.id} onClick={() => setSelectedId(acc.id)}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${selectedId === acc.id ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
                  {acc.label}
                </button>
              ))}
            </div>
          </div>

          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("meta.textoPublicacao")} className="min-h-[90px] text-sm bg-accent/20 border-border" />

          <div>
            <Label className="text-xs mb-1 block">{t("li.imagemOpcional")}</Label>
            {mediaUrl ? (
              <div className="relative inline-block">
                <img src={mediaUrl} className="h-32 rounded-lg border border-border object-cover" />
                <button onClick={() => setMediaUrl(null)} className="absolute -top-2 -right-2 p-1 rounded-full bg-background border border-border">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <Button variant="outline" size="sm" className="gap-2" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  {uploading ? t("comum.enviando") : t("li.enviarImagem")}
                </Button>
                <div className="flex items-center gap-2 max-w-md">
                  <div className="h-px flex-1 bg-border" /><span className="text-[11px] text-muted-foreground">{t("comum.ouPorLink")}</span><div className="h-px flex-1 bg-border" />
                </div>
                <div className="flex gap-2 max-w-md">
                  <Input
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleImportLink()}
                    placeholder={t("li.linkImagem")}
                    className="text-sm bg-accent/20 border-border"
                  />
                  <Button onClick={handleImportLink} disabled={importingLink || uploading} variant="outline" className="gap-2 shrink-0">
                    {importingLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    {t("comum.importar")}
                  </Button>
                </div>
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
          </div>

          <p className="text-[11px] text-muted-foreground">{t("li.semAgendamento")}</p>

          <Button onClick={handlePublish} disabled={publishing || !selectedAccount} className="w-full gap-2">
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {publishing ? t("li.publicando") : t("comum.publicarAgora")}
          </Button>
        </div>
      )}

      {/* History */}
      <div className="glass rounded-xl p-5 space-y-3">
        <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><History className="w-4 h-4 text-primary" /> {t("comum.historico")}</h3>
        {historyLoading ? (
          <p className="text-sm text-muted-foreground">{t("comum.carregando")}</p>
        ) : history.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("comum.semPublicacoes")}</p>
        ) : (
          <div className="space-y-2">
            {history.map((h) => (
              <div key={h.id} className="flex items-start justify-between gap-3 p-3 rounded-lg border border-border">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{h.accountLabel}</p>
                  {h.message && <p className="text-xs text-muted-foreground truncate">{h.message}</p>}
                  <p className="text-[11px] text-muted-foreground mt-0.5">{dataHora(h.createdAt)}</p>
                  {h.error && <p className="text-[11px] text-red-400 mt-0.5">{h.error}</p>}
                </div>
                <div className="shrink-0">
                  {h.postId ? (
                    <span className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border border-emerald-500/30 text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" /> OK
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border border-red-500/30 text-red-400">
                      <XCircle className="w-3 h-3" /> {t("li.falhou")}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
