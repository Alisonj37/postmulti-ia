import { useEffect, useState, useRef } from "react";
import { Facebook, Instagram, Plus, Trash2, Pencil, Loader2, Send, Clock, Upload, Link2, Info, X, History, CheckCircle2, XCircle, Zap, Check, RefreshCw, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import {
  fetchMetaAccounts,
  saveMetaAccount,
  deleteMetaAccount,
  publishToMeta,
  fetchMetaHistory,
  deleteMetaHistory,
  startMetaLogin,
  exchangeMetaCode,
  saveMetaSelectedPages,
  refreshMetaAccount,
  type MetaAccount,
  type MetaHistoryEntry,
  type MetaLoginPage,
  type PostFormat,
} from "@/services/metaService";
import { evaluateTokenValidity } from "../../cf-shared/tokenValidity";
import { uploadMedia, toDirectUrl } from "@/services/cloudinaryService";
import { apiFetch } from "@/lib/apiClient";
import { scheduleDirectPost, toScheduledIso } from "@/services/scheduledPostsService";
import MetaTokenCheck from "@/components/MetaTokenCheck";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Destacado } from "@/components/Destacado";

const emptyForm = { id: "", label: "", pageId: "", pageAccessToken: "", igAccessToken: "", igUserId: "", appId: "" };
// Só o state fica guardado entre a ida e a volta do login — nenhum segredo:
// o App ID e o App Secret ficam no servidor, o navegador nunca os vê.
const META_OAUTH_STATE_KEY = "pmia_meta_oauth_state";

export default function MetaBusiness() {
  const { t, dataHora } = useIdioma();
  const [accounts, setAccounts] = useState<MetaAccount[]>([]);
  const [kvConfigured, setKvConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  // Um token de Usuário do Sistema cobre todas as Páginas/contas do Instagram
  // atribuídas a ele — não precisa ser digitado de novo a cada página. Fica só
  // na memória desta sessão (nunca em localStorage, por ser um segredo) e some
  // ao recarregar a tela, mas poupa a repetição ao cadastrar várias páginas seguidas.
  const [lastPageToken, setLastPageToken] = useState("");
  const [lastIgToken, setLastIgToken] = useState("");

  // Login com Facebook: depois do "exchange", o usuário escolhe aqui quais
  // Páginas quer ligar — não salva tudo de uma vez, porque nem sempre são
  // todas as Páginas do login que interessam ao PostMulti.
  const [oauthConnecting, setOauthConnecting] = useState(false);
  const [pickerPages, setPickerPages] = useState<MetaLoginPage[] | null>(null);
  const [pickerSessionKey, setPickerSessionKey] = useState("");
  const [pickerSelected, setPickerSelected] = useState<Set<string>>(new Set());
  const [pickerLabels, setPickerLabels] = useState<Record<string, string>>({});
  const [pickerSaving, setPickerSaving] = useState(false);
  const redirectUri = `${window.location.origin}/meta-business`;

  const [selectedId, setSelectedId] = useState<string>("");
  const [targets, setTargets] = useState<Set<"facebook" | "instagram">>(new Set(["facebook"]));
  const [message, setMessage] = useState("");
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<"image" | "video" | null>(null);
  const [uploading, setUploading] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [importingLink, setImportingLink] = useState(false);
  const [postFormat, setPostFormat] = useState<PostFormat>("feed");
  const [scheduleAt, setScheduleAt] = useState("");
  const [publishing, setPublishing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [history, setHistory] = useState<MetaHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [renewingId, setRenewingId] = useState<string | null>(null);
  // Apagar em lote confirma no próprio botão, dizendo quantos registros somem.
  const [confirmClear, setConfirmClear] = useState(false);

  // Falha é a tentativa que não publicou em NENHUM destino. Publicação parcial
  // fica: o registro é a prova de que o post saiu em uma das redes.
  const failedCount = history.filter((h) => Object.values(h.success || {}).every((ok) => !ok)).length;

  const handleClearFailed = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setClearing(true);
    try {
      setHistory(await deleteMetaHistory({ onlyFailed: true }));
      toast.success(`${failedCount} registro(s) de falha apagado(s)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao apagar");
    } finally {
      setClearing(false);
      setConfirmClear(false);
    }
  };

  const handleDeleteOne = async (id: string) => {
    setClearing(true);
    try {
      setHistory(await deleteMetaHistory({ ids: [id] }));
      toast.success("Registro apagado");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao apagar");
    } finally {
      setClearing(false);
    }
  };

  const load = () => {
    setLoading(true);
    fetchMetaAccounts()
      .then((data) => {
        setAccounts(data.accounts);
        setKvConfigured(data.kvConfigured);
        setSelectedId((current) => current || data.accounts[0]?.id || "");
      })
      .catch(() => toast.error("Erro ao carregar contas Meta"))
      .finally(() => setLoading(false));
  };

  const loadHistory = () => {
    setHistoryLoading(true);
    fetchMetaHistory()
      .then(setHistory)
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  };

  useEffect(load, []);
  useEffect(loadHistory, []);

  // Volta do login da Meta: ?code=...&state=... na própria URL desta página.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const erro = params.get("error");

    if (erro) {
      toast.error(t("meta.recusouAutorizacao", { motivo: params.get("error_description") || erro }), { duration: 12000 });
      window.history.replaceState({}, "", redirectUri);
      return;
    }
    if (!code) return;

    const stateEsperado = sessionStorage.getItem(META_OAUTH_STATE_KEY);
    window.history.replaceState({}, "", redirectUri);
    sessionStorage.removeItem(META_OAUTH_STATE_KEY);
    // Conferir o state é o que impede alguém de forjar este retorno.
    if (!stateEsperado || state !== stateEsperado) {
      toast.error(t("meta.retornoNaoConfere"), { duration: 12000 });
      return;
    }

    setOauthConnecting(true);
    exchangeMetaCode(code, redirectUri)
      .then((r) => {
        setPickerPages(r.pages);
        setPickerSessionKey(r.sessionKey);
        setPickerSelected(new Set(r.pages.map((p) => p.pageId)));
        setPickerLabels(Object.fromEntries(r.pages.map((p) => [p.pageId, p.pageName])));
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : t("meta.erroConectar"), { duration: 12000 }))
      .finally(() => setOauthConnecting(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const conectarComFacebook = async () => {
    setOauthConnecting(true);
    try {
      const { url, state } = await startMetaLogin(redirectUri);
      sessionStorage.setItem(META_OAUTH_STATE_KEY, state);
      window.location.href = url;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("meta.erroIniciarLogin"), { duration: 12000 });
      setOauthConnecting(false);
    }
  };

  const handleRenewAccount = async (acc: MetaAccount) => {
    setRenewingId(acc.id);
    try {
      const r = await refreshMetaAccount(acc.id, redirectUri);
      if (r.refreshed) {
        toast.success(`Token de "${acc.label}" renovado para os próximos 60 dias!`);
        load();
        return;
      }
      if (r.needsOAuth && r.url && r.state) {
        sessionStorage.setItem(META_OAUTH_STATE_KEY, r.state);
        window.location.href = r.url;
        return;
      }
      toast.info("Cole um novo token de Página/Sistema ou conecte via Facebook OAuth.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao renovar token Meta");
    } finally {
      setRenewingId(null);
    }
  };

  const togglePickerPage = (pageId: string) =>
    setPickerSelected((prev) => {
      const next = new Set(prev);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });

  const closePicker = () => {
    setPickerPages(null);
    setPickerSessionKey("");
    setPickerSelected(new Set());
    setPickerLabels({});
  };

  const savePickerSelection = async () => {
    if (pickerSelected.size === 0) {
      toast.error(t("meta.escolhaUmaPagina"));
      return;
    }
    setPickerSaving(true);
    try {
      const r = await saveMetaSelectedPages(
        pickerSessionKey,
        [...pickerSelected].map((pageId) => ({ pageId, label: pickerLabels[pageId] })),
      );
      toast.success(t("meta.contasConectadas", { quantas: r.saved }));
      closePicker();
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("meta.erroSalvarEscolhidas"), { duration: 12000 });
    } finally {
      setPickerSaving(false);
    }
  };

  const selectedAccount = accounts.find((a) => a.id === selectedId);

  // If the newly selected account has no Instagram ID, drop "instagram" from
  // targets — otherwise the toggle button becomes disabled while still stuck
  // in the "on" state, with no way to turn it off.
  useEffect(() => {
    if (!selectedAccount?.igUserId) {
      setTargets((prev) => {
        if (!prev.has("instagram")) return prev;
        const next = new Set(prev);
        next.delete("instagram");
        return next;
      });
    }
  }, [selectedAccount]);

  const openNewAccountForm = () => {
    // Pré-preenche com o último token usado — quem tem um token de Usuário do
    // Sistema válido para várias páginas não precisa colar de novo em cada uma,
    // só trocar o nome e o ID da Página.
    setForm({ ...emptyForm, pageAccessToken: lastPageToken, igAccessToken: lastIgToken });
    setShowForm(true);
  };

  const openEditAccountForm = (acc: MetaAccount) => {
    setForm({ id: acc.id, label: acc.label, pageId: acc.pageId, pageAccessToken: "", igAccessToken: "", igUserId: acc.igUserId || "", appId: acc.appId || "" });
    setShowForm(true);
  };

  const handleSaveAccount = async () => {
    if (!form.label || !form.pageId) {
      toast.error(t("meta.preenchaNomeId"));
      return;
    }
    if (!form.id && !form.pageAccessToken) {
      toast.error(t("meta.informeToken"));
      return;
    }
    setSaving(true);
    try {
      await saveMetaAccount({
        id: form.id || undefined,
        label: form.label,
        pageId: form.pageId,
        pageAccessToken: form.pageAccessToken || undefined,
        igAccessToken: form.igAccessToken || undefined,
        igUserId: form.igUserId || undefined,
        appId: form.appId || undefined,
      });
      toast.success(form.id ? t("comum.contaAtualizada") : t("meta.contaSalva"));
      if (form.pageAccessToken) setLastPageToken(form.pageAccessToken);
      if (form.igAccessToken) setLastIgToken(form.igAccessToken);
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
      await deleteMetaAccount(id);
      toast.success(t("comum.contaRemovida"));
      if (selectedId === id) setSelectedId("");
      load();
    } catch {
      toast.error(t("comum.erroRemoverConta"));
    }
  };

  const handleFile = async (file: File) => {
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      setMediaUrl(uploaded.originalUrl);
      setMediaType(uploaded.resourceType === "video" ? "video" : "image");
      toast.success(t("comum.midiaEnviada"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("comum.erroEnviarMidia"));
    } finally {
      setUploading(false);
    }
  };

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error(t("comum.coleLink"));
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
      const name = url.split("/").pop()?.split("?")[0] || "media";
      const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
      await handleFile(file);
      setLinkUrl("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("comum.erroImportarLink"), { duration: 9000 });
    } finally {
      setImportingLink(false);
    }
  };

  const toggleTarget = (t: "facebook" | "instagram") =>
    setTargets((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });

  const handlePublish = async () => {
    if (!selectedAccount) {
      toast.error(t("meta.selecioneConta"));
      return;
    }
    if (targets.size === 0) {
      toast.error(t("meta.selecioneDestino"));
      return;
    }
    if (postFormat === "story" && !mediaUrl) {
      toast.error(t("direto.storyPrecisaMidia"));
      return;
    }
    if (targets.has("instagram") && !mediaUrl) {
      toast.error(t("meta.instagramExigeMidia"));
      return;
    }
    const scheduledIso = scheduleAt.trim() ? toScheduledIso(scheduleAt) : undefined;
    if (scheduleAt.trim() && (!scheduledIso || new Date(scheduledIso).getTime() <= Date.now())) {
      toast.error("O horário do agendamento já passou. Escolha um horário no futuro.");
      return;
    }
    setPublishing(true);
    try {
      const targetList = [...targets];
      const scheduledMs = scheduledIso ? new Date(scheduledIso).getTime() : 0;
      const maxNativeAheadMs = (mediaType === "video" ? 180 : 30) * 24 * 60 * 60 * 1000;
      const canUseNativeFb = Boolean(
        scheduledIso &&
        postFormat !== "story" &&
        scheduledMs >= Date.now() + 10 * 60_000 &&
        scheduledMs <= Date.now() + maxNativeAheadMs,
      );
      const nativeTargets: ("facebook" | "instagram")[] = canUseNativeFb
        ? targetList.filter((alvo) => alvo === "facebook")
        : [];
      const queuedTargets: ("facebook" | "instagram")[] = scheduledIso
        ? targetList.filter((alvo) => !nativeTargets.includes(alvo))
        : [];

      if (scheduledIso) {
        const anyErrors: string[] = [];
        let anyOk = false;

        if (nativeTargets.length > 0) {
          const result = await publishToMeta({
            accountId: selectedAccount.id,
            message,
            mediaUrl: mediaUrl || undefined,
            mediaType: mediaType || undefined,
            targets: nativeTargets,
            postType: postFormat,
            scheduledAt: scheduledIso,
          });
          if (result.errors) {
            Object.entries(result.errors).forEach(([k, v]) => anyErrors.push(`${k}: ${v}`));
          }
          if (result.results && Object.keys(result.results).length > 0) anyOk = true;
        }

        if (queuedTargets.length > 0) {
          await scheduleDirectPost({
            platform: "meta",
            accountId: selectedAccount.id,
            accountLabel: selectedAccount.label,
            targets: queuedTargets,
            postType: postFormat,
            message,
            mediaUrls: mediaUrl ? [{ url: mediaUrl, type: mediaType || "image" }] : undefined,
            scheduledAt: scheduledIso,
          });
          anyOk = true;
        }

        anyErrors.forEach((err) => toast.error(err, { duration: 9000 }));
        if (anyOk) {
          toast.success(t("comum.publicacaoAgendada"));
          setMessage("");
          setMediaUrl(null);
          setMediaType(null);
          setScheduleAt("");
        }
        loadHistory();
        return;
      }

      const result = await publishToMeta({
        accountId: selectedAccount.id,
        message,
        mediaUrl: mediaUrl || undefined,
        mediaType: mediaType || undefined,
        targets: targetList,
        postType: postFormat,
      });
      if (result.errors && Object.keys(result.errors).length > 0) {
        Object.entries(result.errors).forEach(([k, v]) => toast.error(`${k}: ${v}`, { duration: 9000 }));
      }
      if (result.results && Object.keys(result.results).length > 0) {
        toast.success(t("comum.publicadoSucesso"));
        setMessage("");
        setMediaUrl(null);
        setMediaType(null);
        setScheduleAt("");
      }
      loadHistory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("comum.erroPublicar"));
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Facebook className="w-6 h-6 text-primary" />
          {t("meta.titulo")}
        </h1>
        <p className="text-muted-foreground text-sm">{t("meta.subtitulo")}</p>
      </div>

      {!kvConfigured && (
        <div className="glass rounded-xl p-4 border border-amber-500/30">
          <p className="text-sm text-amber-400">{t("comum.semKv")}</p>
        </div>
      )}

      <div className="glass rounded-xl p-4 border border-emerald-500/20 flex gap-3">
        <Info className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
        <div className="text-xs text-muted-foreground space-y-1">
          <p><Destacado texto={t("meta.guiaTitulo")} /></p>
          <p><Destacado texto={t("meta.guia1")} /></p>
          <p><Destacado texto={t("meta.guia2")} /></p>
          <p><Destacado texto={t("meta.guia3")} /> <code className="break-all">{redirectUri}</code></p>
          <p><Destacado texto={t("meta.guia4")} /></p>
          <p className="text-muted-foreground/70"><Destacado texto={t("meta.guiaManual")} /></p>
        </div>
      </div>

      {/* Accounts */}
      <div className="glass rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-foreground">{t("meta.contasConfiguradas")}</h3>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="gap-1" onClick={conectarComFacebook} disabled={oauthConnecting}>
              {oauthConnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              {t("meta.conectarFacebook")}
            </Button>
            <Button size="sm" variant="outline" className="gap-1" onClick={() => (showForm ? setShowForm(false) : openNewAccountForm())}>
              <Plus className="w-4 h-4" /> {showForm ? t("comum.cancelar") : t("meta.colarToken")}
            </Button>
          </div>
        </div>

        {pickerPages && (
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-foreground">{t("meta.escolhaPaginas")}</p>
              <button onClick={closePicker} className="text-muted-foreground hover:text-foreground" title={t("comum.cancelar")}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {pickerPages.map((p) => (
                <div key={p.pageId} className="flex items-center gap-2 rounded-lg border border-border p-2">
                  <Checkbox checked={pickerSelected.has(p.pageId)} onCheckedChange={() => togglePickerPage(p.pageId)} />
                  <div className="flex-1 min-w-0">
                    <Input
                      value={pickerLabels[p.pageId] ?? p.pageName}
                      onChange={(e) => setPickerLabels((prev) => ({ ...prev, [p.pageId]: e.target.value }))}
                      className="h-8 text-sm bg-background/60 border-border"
                    />
                    <p className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1">
                      {p.hasInstagram ? (
                        <>
                          <Instagram className="w-3 h-3" /> {t("meta.instagramVinculado")}{p.igUsername ? ` (@${p.igUsername})` : ""}
                        </>
                      ) : (
                        t("meta.semInstagram")
                      )}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <Button size="sm" onClick={savePickerSelection} disabled={pickerSaving} className="gap-2">
              {pickerSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              {t("meta.conectar")} {pickerSelected.size > 0 ? `(${pickerSelected.size})` : ""}
            </Button>
          </div>
        )}

        {showForm && (
          <div className="rounded-lg border border-border p-4 space-y-3">
            {form.id && <p className="text-xs text-primary font-medium">{t("comum.editandoConta")}</p>}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">{t("comum.nomeParaIdentificar")}</Label>
                <Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder={t("comum.exemploCliente")} className="text-sm bg-accent/20 border-border" />
              </div>
              <div>
                <Label className="text-xs">{t("meta.idPagina")}</Label>
                <Input value={form.pageId} onChange={(e) => setForm({ ...form, pageId: e.target.value })} placeholder="1234567890" className="text-sm bg-accent/20 border-border" />
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs">{t("meta.tokenPagina")} {!form.id && "*"}</Label>
                <Input
                  type="password"
                  value={form.pageAccessToken}
                  onChange={(e) => setForm({ ...form, pageAccessToken: e.target.value })}
                  placeholder={form.id ? t("meta.tokenPaginaManter") : "EAAG..."}
                  className="text-sm bg-accent/20 border-border"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  <Destacado texto={t("meta.tokenPaginaAjuda")} />
                </p>
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs">{t("meta.tokenInstagram")}</Label>
                <Input
                  type="password"
                  value={form.igAccessToken}
                  onChange={(e) => setForm({ ...form, igAccessToken: e.target.value })}
                  placeholder={form.id ? t("comum.deixeEmBrancoManter") : t("meta.tokenInstagramVazio")}
                  className="text-sm bg-accent/20 border-border"
                />
                <p className="text-[11px] text-muted-foreground mt-1">{t("meta.tokenInstagramAjuda")}</p>
              </div>
              <div>
                <Label className="text-xs">{t("meta.idInstagram")}</Label>
                <Input value={form.igUserId} onChange={(e) => setForm({ ...form, igUserId: e.target.value })} placeholder="1789..." className="text-sm bg-accent/20 border-border" />
              </div>
              <div>
                <Label className="text-xs">{t("meta.appId")}</Label>
                <Input value={form.appId} onChange={(e) => setForm({ ...form, appId: e.target.value })} placeholder="9876..." className="text-sm bg-accent/20 border-border" />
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
          <p className="text-sm text-muted-foreground">{t("meta.semContas")}</p>
        ) : (
          <div className="space-y-2">
            {accounts.map((acc) => {
              const val = evaluateTokenValidity({
                platform: "meta",
                obtainedAt: acc.obtainedAt,
                expiresAt: acc.expiresAt,
                neverExpires: acc.neverExpires,
              });
              return (
                <div
                  key={acc.id}
                  onClick={() => setSelectedId(acc.id)}
                  className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border cursor-pointer transition ${selectedId === acc.id ? "border-primary bg-primary/10" : "border-border"}`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="flex gap-1 shrink-0">
                      <Facebook className="w-4 h-4 text-blue-400" />
                      {acc.igUserId && <Instagram className="w-4 h-4 text-pink-400" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-medium text-foreground truncate">{acc.label}</p>
                        {val.status === "permanent" && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            Permanente
                          </span>
                        )}
                        {val.status === "healthy" && val.daysRemaining !== null && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            Válido · {val.daysRemaining}d
                          </span>
                        )}
                        {val.status === "expiring" && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                            <AlertTriangle className="w-2.5 h-2.5" /> Expira em {val.daysRemaining}d
                          </span>
                        )}
                        {val.status === "expired" && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/30">
                            <XCircle className="w-2.5 h-2.5" /> Token expirado
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground break-all">
                        {t("meta.linhaConta", { pagina: acc.pageId, tokenFb: acc.pageAccessToken })}
                        {acc.igAccessToken ? t("meta.tokenIgProprio", { token: acc.igAccessToken }) : t("meta.tokenIgDaPagina")}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!val.neverExpires && (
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
                    )}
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

          <div>
            <Label className="text-xs mb-1 block">{t("comum.destino")}</Label>
            <div className="flex gap-2">
              <button onClick={() => toggleTarget("facebook")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition ${targets.has("facebook") ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
                <Facebook className="w-3.5 h-3.5" /> Facebook
              </button>
              <button
                onClick={() => selectedAccount?.igUserId && toggleTarget("instagram")}
                disabled={!selectedAccount?.igUserId}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition disabled:opacity-40 ${targets.has("instagram") ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
                <Instagram className="w-3.5 h-3.5" /> Instagram {!selectedAccount?.igUserId && t("meta.semIdConfigurado")}
              </button>
            </div>
          </div>

          <div>
            <Label className="text-xs mb-1.5 block">{t("direto.formato")}</Label>
            <div className="flex gap-2 flex-wrap">
              {([
                { value: "feed" as const, label: "direto.feed" as const, hint: "direto.feedDica" as const },
                { value: "reel" as const, label: "direto.reel" as const, hint: "direto.reelDica" as const },
                { value: "story" as const, label: "direto.story" as const, hint: "direto.storyDica" as const },
              ]).map((f) => {
                const on = postFormat === f.value;
                return (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setPostFormat(f.value)}
                    title={t(f.hint)}
                    className={`px-3 py-1.5 rounded-lg border text-xs transition ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:border-primary/50"}`}
                  >
                    {t(f.label)}
                  </button>
                );
              })}
            </div>
            {postFormat === "story" && (
              <p className="text-[11px] text-muted-foreground mt-2 flex items-start gap-1">
                <Info className="w-3 h-3 mt-0.5 shrink-0" />
                <span><Destacado texto={t("direto.storyAviso")} /></span>
              </p>
            )}
          </div>

          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("meta.textoPublicacao")} className="min-h-[90px] text-sm bg-accent/20 border-border" />

          <div>
            <Label className="text-xs mb-1 block">{t("meta.midiaObrigatoria")}</Label>
            {mediaUrl ? (
              <div className="relative inline-block">
                {mediaType === "video" ? (
                  <video src={mediaUrl} className="h-32 rounded-lg border border-border" controls />
                ) : (
                  <img src={mediaUrl} className="h-32 rounded-lg border border-border object-cover" />
                )}
                <button onClick={() => { setMediaUrl(null); setMediaType(null); }} className="absolute -top-2 -right-2 p-1 rounded-full bg-background border border-border">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <Button variant="outline" size="sm" className="gap-2" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  {uploading ? t("comum.enviando") : t("comum.enviarImagemOuVideo")}
                </Button>
                <div className="flex items-center gap-2 max-w-md">
                  <div className="h-px flex-1 bg-border" /><span className="text-[11px] text-muted-foreground">{t("comum.ouPorLink")}</span><div className="h-px flex-1 bg-border" />
                </div>
                <div className="flex gap-2 max-w-md">
                  <Input
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleImportLink()}
                    placeholder={t("comum.linkDireto")}
                    className="text-sm bg-accent/20 border-border"
                  />
                  <Button onClick={handleImportLink} disabled={importingLink || uploading} variant="outline" className="gap-2 shrink-0">
                    {importingLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    {t("comum.importar")}
                  </Button>
                </div>
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
          </div>

          <div>
            <Label className="text-xs mb-1 flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {t("meta.agendarApenasFacebook")}</Label>
            <Input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className="text-sm bg-accent/20 border-border max-w-xs" />
            {scheduleAt && targets.has("instagram") && (
              <p className="text-[11px] text-amber-400 mt-1">{t("meta.instagramSemAgendamento")}</p>
            )}
          </div>

          <Button onClick={handlePublish} disabled={publishing || !selectedAccount} className="w-full gap-2">
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : scheduleAt ? <Clock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
            {scheduleAt ? t("comum.agendar") : t("comum.publicarAgora")}
          </Button>
        </div>
      )}

      <MetaTokenCheck />

      {/* History */}
      <div className="glass rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><History className="w-4 h-4 text-primary" /> {t("comum.historico")}</h3>
          {failedCount > 0 && (
            <Button
              variant={confirmClear ? "destructive" : "outline"}
              size="sm"
              className="text-xs"
              onClick={handleClearFailed}
              disabled={clearing}
            >
              {clearing ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Trash2 className="w-3 h-3 mr-1" />}
              {confirmClear ? t("comum.confirmarApagar", { quantas: failedCount }) : t("comum.apagarFalhas", { quantas: failedCount })}
            </Button>
          )}
        </div>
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
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {dataHora(h.createdAt)}
                    {h.scheduledAt && ` · ${t("comum.agendadoPara", { quando: dataHora(h.scheduledAt) })}`}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {h.targets.map((t) => (
                    <span key={t} className={`flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border ${h.success[t] ? "border-emerald-500/30 text-emerald-400" : "border-red-500/30 text-red-400"}`}>
                      {t === "facebook" ? <Facebook className="w-3 h-3" /> : <Instagram className="w-3 h-3" />}
                      {h.success[t] ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                    </span>
                  ))}
                  <button
                    onClick={() => handleDeleteOne(h.id)}
                    disabled={clearing}
                    title={t("comum.apagarRegistro")}
                    className="p-1 rounded text-muted-foreground hover:text-destructive transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
