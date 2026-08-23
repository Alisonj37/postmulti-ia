import { useEffect, useState, useRef } from "react";
import { Facebook, Instagram, Plus, Trash2, Pencil, Loader2, Send, Clock, Upload, Link2, Info, X, History, CheckCircle2, XCircle, Zap, Check } from "lucide-react";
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
  type MetaAccount,
  type MetaHistoryEntry,
  type MetaLoginPage,
} from "@/services/metaService";
import { uploadMedia, getCloudinaryConfig, toDirectUrl } from "@/services/cloudinaryService";
import { apiFetch } from "@/lib/apiClient";
import MetaTokenCheck from "@/components/MetaTokenCheck";

const emptyForm = { id: "", label: "", pageId: "", pageAccessToken: "", igAccessToken: "", igUserId: "", appId: "" };
// Só o state fica guardado entre a ida e a volta do login — nenhum segredo:
// o App ID e o App Secret ficam no servidor, o navegador nunca os vê.
const META_OAUTH_STATE_KEY = "pmia_meta_oauth_state";

export default function MetaBusiness() {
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
  const [scheduleAt, setScheduleAt] = useState("");
  const [publishing, setPublishing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [history, setHistory] = useState<MetaHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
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
      toast.error(`A Meta recusou a autorização: ${params.get("error_description") || erro}`, { duration: 12000 });
      window.history.replaceState({}, "", redirectUri);
      return;
    }
    if (!code) return;

    const stateEsperado = sessionStorage.getItem(META_OAUTH_STATE_KEY);
    window.history.replaceState({}, "", redirectUri);
    sessionStorage.removeItem(META_OAUTH_STATE_KEY);
    // Conferir o state é o que impede alguém de forjar este retorno.
    if (!stateEsperado || state !== stateEsperado) {
      toast.error("O retorno da Meta não confere com o pedido feito aqui. Por segurança, refaça o login.", { duration: 12000 });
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
      .catch((e) => toast.error(e instanceof Error ? e.message : "Erro ao conectar com a Meta", { duration: 12000 }))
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
      toast.error(e instanceof Error ? e.message : "Erro ao iniciar o login com a Meta — confira se o App ID/App Secret estão cadastrados em Configurações", { duration: 12000 });
      setOauthConnecting(false);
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
      toast.error("Escolha ao menos uma Página");
      return;
    }
    setPickerSaving(true);
    try {
      const r = await saveMetaSelectedPages(
        pickerSessionKey,
        [...pickerSelected].map((pageId) => ({ pageId, label: pickerLabels[pageId] })),
      );
      toast.success(`${r.saved} conta(s) conectada(s)!`);
      closePicker();
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao salvar as contas escolhidas", { duration: 12000 });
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
      toast.error("Preencha nome e ID da Página");
      return;
    }
    if (!form.id && !form.pageAccessToken) {
      toast.error("Informe o Token de Acesso da Página");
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
      toast.success(form.id ? "Conta atualizada!" : "Conta Meta salva!");
      if (form.pageAccessToken) setLastPageToken(form.pageAccessToken);
      if (form.igAccessToken) setLastIgToken(form.igAccessToken);
      setForm(emptyForm);
      setShowForm(false);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar conta");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteMetaAccount(id);
      toast.success("Conta removida");
      if (selectedId === id) setSelectedId("");
      load();
    } catch {
      toast.error("Erro ao remover conta");
    }
  };

  const handleFile = async (file: File) => {
    const cfg = await getCloudinaryConfig();
    if (!cfg) {
      toast.error("Configure o Cloudinary (Cloud name + Upload preset) em Configurações para enviar mídia.");
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      setMediaUrl(uploaded.originalUrl);
      setMediaType(uploaded.resourceType === "video" ? "video" : "image");
      toast.success("Mídia enviada!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar mídia");
    } finally {
      setUploading(false);
    }
  };

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error("Cole o link da imagem ou vídeo");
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
      toast.error(err instanceof Error ? err.message : "Erro ao importar link", { duration: 9000 });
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
      toast.error("Selecione uma conta Meta");
      return;
    }
    if (targets.size === 0) {
      toast.error("Selecione ao menos um destino (Facebook e/ou Instagram)");
      return;
    }
    if (targets.has("instagram") && !mediaUrl) {
      toast.error("O Instagram exige uma imagem ou vídeo");
      return;
    }
    setPublishing(true);
    try {
      const result = await publishToMeta({
        accountId: selectedAccount.id,
        message,
        mediaUrl: mediaUrl || undefined,
        mediaType: mediaType || undefined,
        targets: [...targets],
        scheduledAt: scheduleAt || undefined,
      });
      if (result.errors && Object.keys(result.errors).length > 0) {
        Object.entries(result.errors).forEach(([k, v]) => toast.error(`${k}: ${v}`, { duration: 9000 }));
      }
      if (result.results && Object.keys(result.results).length > 0) {
        toast.success(scheduleAt ? "Publicação agendada! 🗓️" : "Publicado com sucesso! 🚀");
        setMessage("");
        setMediaUrl(null);
        setMediaType(null);
        setScheduleAt("");
      }
      loadHistory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao publicar");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Facebook className="w-6 h-6 text-primary" />
          Meta Business Direto
        </h1>
        <p className="text-muted-foreground text-sm">
          Publique direto no Facebook e Instagram usando o seu próprio Meta Business Manager — sem depender do Zernio. Ideal para clientes que já têm App ID, Página e conta comercial do Instagram configurados.
        </p>
      </div>

      {!kvConfigured && (
        <div className="glass rounded-xl p-4 border border-amber-500/30">
          <p className="text-sm text-amber-400">⚠️ Armazenamento (KV) não configurado no Cloudflare. Configure o binding <code>PMIA_KV</code> para salvar contas.</p>
        </div>
      )}

      <div className="glass rounded-xl p-4 border border-emerald-500/20 flex gap-3">
        <Info className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
        <div className="text-xs text-muted-foreground space-y-1">
          <p><strong className="text-foreground">Recomendado — clique em "Conectar com Facebook" acima e escolha as Páginas na tela de login da Meta, sem colar token nenhum:</strong></p>
          <p>1. Crie um app em <strong>developers.facebook.com/apps</strong> (gratuito, é só para autenticação — não precisa publicar nada nele).</p>
          <p>2. Em Configurações → Básico, copie o <strong>App ID</strong> e a <strong>Chave Secreta do App</strong> e cadastre os dois em <strong>Configurações → Meta App ID / Meta App Secret</strong> deste app, uma única vez.</p>
          <p>3. No produto <strong>Login do Facebook</strong> do seu app, cadastre esta URL como Redirecionamento OAuth válido: <code className="break-all">{redirectUri}</code>.</p>
          <p>4. Volte aqui e clique em <strong>Conectar com Facebook</strong> — a Meta mostra suas Páginas e contas do Instagram para você escolher, e o app já grava os tokens sozinho.</p>
          <p className="text-muted-foreground/70">
            Alternativas manuais, para quem prefere não usar o login: um token de <strong>Usuário do Sistema</strong> do Business Manager (marcado "Nunca expira", cobre várias Páginas de uma vez — Configurações do negócio → Usuários → Usuários do sistema) colado em "Colar token manualmente"; ou um token gerado no <strong>Graph API Explorer</strong>, que expira a cada 60 dias.
          </p>
        </div>
      </div>

      {/* Accounts */}
      <div className="glass rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-foreground">Contas Meta configuradas</h3>
          <div className="flex gap-2">
            <Button size="sm" className="gap-1" onClick={conectarComFacebook} disabled={oauthConnecting}>
              {oauthConnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              Conectar com Facebook
            </Button>
            <Button size="sm" variant="outline" className="gap-1" onClick={() => (showForm ? setShowForm(false) : openNewAccountForm())}>
              <Plus className="w-4 h-4" /> {showForm ? "Cancelar" : "Colar token manualmente"}
            </Button>
          </div>
        </div>

        {pickerPages && (
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-foreground">Escolha quais Páginas ligar ao PostMulti</p>
              <button onClick={closePicker} className="text-muted-foreground hover:text-foreground" title="Cancelar">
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
                          <Instagram className="w-3 h-3" /> Instagram vinculado{p.igUsername ? ` (@${p.igUsername})` : ""}
                        </>
                      ) : (
                        "Sem Instagram vinculado a esta Página"
                      )}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <Button size="sm" onClick={savePickerSelection} disabled={pickerSaving} className="gap-2">
              {pickerSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Conectar {pickerSelected.size > 0 ? `(${pickerSelected.size})` : ""}
            </Button>
          </div>
        )}

        {showForm && (
          <div className="rounded-lg border border-border p-4 space-y-3">
            {form.id && <p className="text-xs text-primary font-medium">Editando conta existente</p>}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Nome (para identificar) *</Label>
                <Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Ex: Cliente XPTO" className="text-sm bg-accent/20 border-border" />
              </div>
              <div>
                <Label className="text-xs">ID da Página do Facebook *</Label>
                <Input value={form.pageId} onChange={(e) => setForm({ ...form, pageId: e.target.value })} placeholder="1234567890" className="text-sm bg-accent/20 border-border" />
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs">Token da Página do Facebook (Usuário do Sistema ou long-lived) {!form.id && "*"}</Label>
                <Input
                  type="password"
                  value={form.pageAccessToken}
                  onChange={(e) => setForm({ ...form, pageAccessToken: e.target.value })}
                  placeholder={form.id ? "Deixe em branco para manter o token atual" : "EAAG..."}
                  className="text-sm bg-accent/20 border-border"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Usado para publicar e ler métricas <strong>da Página do Facebook</strong>.
                </p>
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs">Token do Instagram (opcional)</Label>
                <Input
                  type="password"
                  value={form.igAccessToken}
                  onChange={(e) => setForm({ ...form, igAccessToken: e.target.value })}
                  placeholder={form.id ? "Deixe em branco para manter o atual" : "Só se for diferente do token da Página"}
                  className="text-sm bg-accent/20 border-border"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Preencha quando o Instagram e a Página usarem tokens diferentes — é o caso em que um
                  dos dois funciona e o outro devolve <em>Invalid OAuth 2.0 Access Token</em>. Em branco,
                  o Instagram usa o token da Página.
                </p>
              </div>
              <div>
                <Label className="text-xs">ID da conta comercial do Instagram (opcional)</Label>
                <Input value={form.igUserId} onChange={(e) => setForm({ ...form, igUserId: e.target.value })} placeholder="1789..." className="text-sm bg-accent/20 border-border" />
              </div>
              <div>
                <Label className="text-xs">App ID (opcional, referência)</Label>
                <Input value={form.appId} onChange={(e) => setForm({ ...form, appId: e.target.value })} placeholder="9876..." className="text-sm bg-accent/20 border-border" />
              </div>
            </div>
            <Button onClick={handleSaveAccount} disabled={saving} className="gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {form.id ? "Salvar alterações" : "Salvar conta"}
            </Button>
          </div>
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando...</p>
        ) : accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma conta Meta cadastrada ainda.</p>
        ) : (
          <div className="space-y-2">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                onClick={() => setSelectedId(acc.id)}
                className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition ${selectedId === acc.id ? "border-primary bg-primary/10" : "border-border"}`}
              >
                <div className="flex items-center gap-3">
                  <div className="flex gap-1">
                    <Facebook className="w-4 h-4 text-blue-400" />
                    {acc.igUserId && <Instagram className="w-4 h-4 text-pink-400" />}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">{acc.label}</p>
                    <p className="text-[11px] text-muted-foreground">
                      Página: {acc.pageId} · Token FB: {acc.pageAccessToken}
                      {acc.igAccessToken ? ` · Token IG: ${acc.igAccessToken}` : " · Token IG: usa o da Página"}
                    </p>
                  </div>
                </div>
                <div className="flex gap-1">
                  <button onClick={(e) => { e.stopPropagation(); openEditAccountForm(acc); }} className="p-1.5 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={(e) => { e.stopPropagation(); handleDelete(acc.id); }} className="p-1.5 rounded-md text-muted-foreground hover:text-red-400 hover:bg-red-500/10">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Compose / publish */}
      {accounts.length > 0 && (
        <div className="glass rounded-xl p-5 space-y-4">
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><Send className="w-4 h-4 text-primary" /> Publicar</h3>

          <div>
            <Label className="text-xs mb-1 block">Conta</Label>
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
            <Label className="text-xs mb-1 block">Destino</Label>
            <div className="flex gap-2">
              <button onClick={() => toggleTarget("facebook")}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition ${targets.has("facebook") ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
                <Facebook className="w-3.5 h-3.5" /> Facebook
              </button>
              <button
                onClick={() => selectedAccount?.igUserId && toggleTarget("instagram")}
                disabled={!selectedAccount?.igUserId}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition disabled:opacity-40 ${targets.has("instagram") ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
                <Instagram className="w-3.5 h-3.5" /> Instagram {!selectedAccount?.igUserId && "(sem ID configurado)"}
              </button>
            </div>
          </div>

          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Texto da publicação..." className="min-h-[90px] text-sm bg-accent/20 border-border" />

          <div>
            <Label className="text-xs mb-1 block">Mídia (obrigatória para Instagram)</Label>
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
                  {uploading ? "Enviando..." : "Enviar imagem ou vídeo"}
                </Button>
                <div className="flex items-center gap-2 max-w-md">
                  <div className="h-px flex-1 bg-border" /><span className="text-[11px] text-muted-foreground">ou por link</span><div className="h-px flex-1 bg-border" />
                </div>
                <div className="flex gap-2 max-w-md">
                  <Input
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleImportLink()}
                    placeholder="Link direto (.jpg, .mp4) ou do Google Drive"
                    className="text-sm bg-accent/20 border-border"
                  />
                  <Button onClick={handleImportLink} disabled={importingLink || uploading} variant="outline" className="gap-2 shrink-0">
                    {importingLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    Importar
                  </Button>
                </div>
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
          </div>

          <div>
            <Label className="text-xs mb-1 flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> Agendar (opcional — apenas Facebook)</Label>
            <Input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className="text-sm bg-accent/20 border-border max-w-xs" />
            {scheduleAt && targets.has("instagram") && (
              <p className="text-[11px] text-amber-400 mt-1">O Instagram não suporta agendamento pela API — só o Facebook será agendado.</p>
            )}
          </div>

          <Button onClick={handlePublish} disabled={publishing || !selectedAccount} className="w-full gap-2">
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : scheduleAt ? <Clock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
            {scheduleAt ? "Agendar" : "Publicar agora"}
          </Button>
        </div>
      )}

      <MetaTokenCheck />

      {/* History */}
      <div className="glass rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><History className="w-4 h-4 text-primary" /> Histórico de publicações</h3>
          {failedCount > 0 && (
            <Button
              variant={confirmClear ? "destructive" : "outline"}
              size="sm"
              className="text-xs"
              onClick={handleClearFailed}
              disabled={clearing}
            >
              {clearing ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Trash2 className="w-3 h-3 mr-1" />}
              {confirmClear ? `Confirmar: apagar ${failedCount}` : `Apagar falhas (${failedCount})`}
            </Button>
          )}
        </div>
        {historyLoading ? (
          <p className="text-sm text-muted-foreground">Carregando...</p>
        ) : history.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma publicação feita por aqui ainda.</p>
        ) : (
          <div className="space-y-2">
            {history.map((h) => (
              <div key={h.id} className="flex items-start justify-between gap-3 p-3 rounded-lg border border-border">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{h.accountLabel}</p>
                  {h.message && <p className="text-xs text-muted-foreground truncate">{h.message}</p>}
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {new Date(h.createdAt).toLocaleString("pt-BR")}
                    {h.scheduledAt && ` · agendado para ${new Date(h.scheduledAt).toLocaleString("pt-BR")}`}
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
                    title="Apagar este registro"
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
