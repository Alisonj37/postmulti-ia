import { useEffect, useState, useRef } from "react";
import { Linkedin, Plus, Trash2, Pencil, Loader2, Send, Upload, Link2, Info, X, History, CheckCircle2, XCircle, Copy } from "lucide-react";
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
  type LinkedInAccount,
  type LinkedInHistoryEntry,
} from "@/services/linkedinService";
import { uploadMedia, getCloudinaryConfig, toDirectUrl } from "@/services/cloudinaryService";
import { apiFetch } from "@/lib/apiClient";

const emptyForm = { id: "", label: "", accessToken: "", authorUrn: "" };
const CONNECT_SESSION_KEY = "pmia_linkedin_connect";

function daysAgo(iso?: string): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

export default function LinkedInDirect() {
  const [accounts, setAccounts] = useState<LinkedInAccount[]>([]);
  const [kvConfigured, setKvConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const [connectClientId, setConnectClientId] = useState("");
  const [connectClientSecret, setConnectClientSecret] = useState("");
  const [postAsOrg, setPostAsOrg] = useState(false);
  const [connecting, setConnecting] = useState(false);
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

  const load = () => {
    setLoading(true);
    fetchLinkedInAccounts()
      .then((data) => {
        setAccounts(data.accounts);
        setKvConfigured(data.kvConfigured);
        if (data.accounts.length > 0 && !selectedId) setSelectedId(data.accounts[0].id);
      })
      .catch(() => toast.error("Erro ao carregar contas do LinkedIn"))
      .finally(() => setLoading(false));
  };

  const loadHistory = () => {
    setHistoryLoading(true);
    fetchLinkedInHistory()
      .then(setHistory)
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  };

  useEffect(load, []);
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
    const { clientId, clientSecret, postAsOrg: wasOrg } = JSON.parse(stashed) as { clientId: string; clientSecret: string; postAsOrg: boolean };
    setConnecting(true);
    exchangeLinkedInCode({ code, clientId, clientSecret, redirectUri: `${window.location.origin}${window.location.pathname}` })
      .then((result) => {
        toast.success("Conectado ao LinkedIn! Revise e salve a conta abaixo.");
        setForm({
          id: "",
          label: "",
          accessToken: result.accessToken,
          authorUrn: wasOrg ? "" : result.personUrn || "",
        });
        setShowForm(true);
        if (!result.personUrn) {
          toast.info("Não deu pra identificar o perfil automaticamente — cole o URN manualmente (pessoa ou página).");
        }
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : "Erro ao conectar com o LinkedIn", { duration: 9000 }))
      .finally(() => setConnecting(false));
  }, []);

  const selectedAccount = accounts.find((a) => a.id === selectedId);

  const handleConnect = () => {
    if (!connectClientId || !connectClientSecret) {
      toast.error("Preencha o Client ID e o Client Secret do seu app do LinkedIn");
      return;
    }
    sessionStorage.setItem(CONNECT_SESSION_KEY, JSON.stringify({ clientId: connectClientId, clientSecret: connectClientSecret, postAsOrg }));
    const scope = postAsOrg ? "openid profile w_organization_social" : "openid profile w_member_social";
    const authorizeUrl = `https://www.linkedin.com/oauth/v2/authorization?${new URLSearchParams({
      response_type: "code",
      client_id: connectClientId,
      redirect_uri: redirectUri,
      scope,
    }).toString()}`;
    window.location.href = authorizeUrl;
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
      toast.error("Preencha nome e o URN (pessoa ou página)");
      return;
    }
    if (!form.id && !form.accessToken) {
      toast.error("Conecte com o LinkedIn ou informe o Access Token");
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
      toast.error(err instanceof Error ? err.message : "Erro ao salvar conta");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteLinkedInAccount(id);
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
      toast.error("Configure o Cloudinary (Cloud name + Upload preset) em Configurações para enviar imagem.");
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      setMediaUrl(uploaded.originalUrl);
      toast.success("Imagem enviada!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar imagem");
    } finally {
      setUploading(false);
    }
  };

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error("Cole o link da imagem");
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
      toast.error(err instanceof Error ? err.message : "Erro ao importar link", { duration: 9000 });
    } finally {
      setImportingLink(false);
    }
  };

  const handlePublish = async () => {
    if (!selectedAccount) {
      toast.error("Selecione uma conta do LinkedIn");
      return;
    }
    if (!message.trim() && !mediaUrl) {
      toast.error("Escreva um texto ou anexe uma imagem");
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
        toast.success("Publicado no LinkedIn! 🚀");
        setMessage("");
        setMediaUrl(null);
        loadHistory();
      } else {
        toast.error(result.error || "Erro ao publicar", { duration: 9000 });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao publicar", { duration: 9000 });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Linkedin className="w-6 h-6 text-primary" />
          LinkedIn Direto
        </h1>
        <p className="text-muted-foreground text-sm">
          Publique direto no LinkedIn (perfil pessoal ou Página da empresa) usando seu próprio app do LinkedIn — sem depender do Zernio.
        </p>
      </div>

      {!kvConfigured && (
        <div className="glass rounded-xl p-4 border border-amber-500/30">
          <p className="text-sm text-amber-400">⚠️ Armazenamento (KV) não configurado no Cloudflare. Configure o binding <code>PMIA_KV</code> para salvar contas.</p>
        </div>
      )}

      <div className="glass rounded-xl p-4 border border-amber-500/20 flex gap-3">
        <Info className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs text-muted-foreground space-y-1">
          <p><strong className="text-foreground">Importante — diferente do Meta:</strong> o LinkedIn não emite token de longa duração para apps padrão. O token dura <strong>60 dias</strong> e precisa ser renovado clicando em "Conectar com LinkedIn" de novo quando expirar (sem precisar apagar a conta).</p>
          <p>1. Crie um app em <strong>developer.linkedin.com/apps</strong>, vinculado a uma Página do LinkedIn (obrigatório, mesmo para postar no perfil pessoal).</p>
          <p>2. Em "Products", peça acesso a <strong>"Share on LinkedIn"</strong> e <strong>"Sign In with LinkedIn using OpenID Connect"</strong> (para postar como página, peça também a Community Management API).</p>
          <p>3. Em "Auth", adicione exatamente esta URL como "Authorized redirect URL": <code className="break-all">{redirectUri}</code></p>
          <p>4. Preencha o Client ID/Secret abaixo e clique em "Conectar com LinkedIn" — você será redirecionado para autorizar, e voltará aqui automaticamente.</p>
        </div>
      </div>

      {/* Connect flow */}
      <div className="glass rounded-xl p-5 space-y-4">
        <h3 className="text-lg font-semibold text-foreground">Conectar com LinkedIn</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">Client ID do app do LinkedIn</Label>
            <Input value={connectClientId} onChange={(e) => setConnectClientId(e.target.value)} placeholder="86xxxxxxxxxxx" className="text-sm bg-accent/20 border-border" />
          </div>
          <div>
            <Label className="text-xs">Client Secret</Label>
            <Input type="password" value={connectClientSecret} onChange={(e) => setConnectClientSecret(e.target.value)} placeholder="WPL_AP1..." className="text-sm bg-accent/20 border-border" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Input readOnly value={redirectUri} className="text-xs bg-accent/20 border-border" />
          <Button type="button" size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(redirectUri); toast.success("Copiado!"); }} className="gap-1.5 shrink-0">
            <Copy className="w-3.5 h-3.5" /> Copiar
          </Button>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setPostAsOrg(false)} className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${!postAsOrg ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
            Perfil pessoal
          </button>
          <button onClick={() => setPostAsOrg(true)} className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${postAsOrg ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
            Página da empresa
          </button>
        </div>
        <Button onClick={handleConnect} disabled={connecting} className="gap-2">
          {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Linkedin className="w-4 h-4" />}
          {connecting ? "Conectando..." : "Conectar com LinkedIn"}
        </Button>
      </div>

      {/* Accounts */}
      <div className="glass rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-foreground">Contas do LinkedIn configuradas</h3>
          <Button size="sm" variant="outline" className="gap-1" onClick={() => (showForm ? setShowForm(false) : openNewAccountForm())}>
            <Plus className="w-4 h-4" /> {showForm ? "Cancelar" : "Adicionar manualmente"}
          </Button>
        </div>

        {showForm && (
          <div className="rounded-lg border border-border p-4 space-y-3">
            {form.id && <p className="text-xs text-primary font-medium">Editando conta existente</p>}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Nome (para identificar) *</Label>
                <Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Ex: Perfil do Cliente XPTO" className="text-sm bg-accent/20 border-border" />
              </div>
              <div>
                <Label className="text-xs">URN (pessoa ou página) *</Label>
                <Input value={form.authorUrn} onChange={(e) => setForm({ ...form, authorUrn: e.target.value })} placeholder="urn:li:person:xxxx ou urn:li:organization:xxxx" className="text-sm bg-accent/20 border-border" />
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs">Access Token {!form.id && "*"}</Label>
                <Input
                  type="password"
                  value={form.accessToken}
                  onChange={(e) => setForm({ ...form, accessToken: e.target.value })}
                  placeholder={form.id ? "Deixe em branco para manter o atual" : "Preenchido automaticamente ao conectar acima"}
                  className="text-sm bg-accent/20 border-border"
                />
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
          <p className="text-sm text-muted-foreground">Nenhuma conta do LinkedIn cadastrada ainda.</p>
        ) : (
          <div className="space-y-2">
            {accounts.map((acc) => {
              const age = daysAgo(acc.obtainedAt);
              const expiring = age !== null && age >= 50;
              return (
                <div
                  key={acc.id}
                  onClick={() => setSelectedId(acc.id)}
                  className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition ${selectedId === acc.id ? "border-primary bg-primary/10" : "border-border"}`}
                >
                  <div className="flex items-center gap-3">
                    <Linkedin className="w-4 h-4 text-blue-400" />
                    <div>
                      <p className="text-sm font-medium text-foreground">{acc.label}</p>
                      <p className="text-[11px] text-muted-foreground">{acc.authorUrn} · Token: {acc.accessToken}</p>
                      {expiring && <p className="text-[11px] text-amber-400">⚠️ Token com {age} dias — o LinkedIn expira em 60. Reconecte em breve.</p>}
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
              );
            })}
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

          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Texto da publicação..." className="min-h-[90px] text-sm bg-accent/20 border-border" />

          <div>
            <Label className="text-xs mb-1 block">Imagem (opcional — vídeo ainda não é suportado nesta integração)</Label>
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
                  {uploading ? "Enviando..." : "Enviar imagem"}
                </Button>
                <div className="flex items-center gap-2 max-w-md">
                  <div className="h-px flex-1 bg-border" /><span className="text-[11px] text-muted-foreground">ou por link</span><div className="h-px flex-1 bg-border" />
                </div>
                <div className="flex gap-2 max-w-md">
                  <Input
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleImportLink()}
                    placeholder="Link direto da imagem"
                    className="text-sm bg-accent/20 border-border"
                  />
                  <Button onClick={handleImportLink} disabled={importingLink || uploading} variant="outline" className="gap-2 shrink-0">
                    {importingLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    Importar
                  </Button>
                </div>
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
          </div>

          <p className="text-[11px] text-muted-foreground">O LinkedIn não tem agendamento nativo pela API — a publicação é sempre imediata.</p>

          <Button onClick={handlePublish} disabled={publishing || !selectedAccount} className="w-full gap-2">
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {publishing ? "Publicando..." : "Publicar agora"}
          </Button>
        </div>
      )}

      {/* History */}
      <div className="glass rounded-xl p-5 space-y-3">
        <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><History className="w-4 h-4 text-primary" /> Histórico de publicações</h3>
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
                  <p className="text-[11px] text-muted-foreground mt-0.5">{new Date(h.createdAt).toLocaleString("pt-BR")}</p>
                  {h.error && <p className="text-[11px] text-red-400 mt-0.5">{h.error}</p>}
                </div>
                <div className="shrink-0">
                  {h.postId ? (
                    <span className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border border-emerald-500/30 text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" /> OK
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border border-red-500/30 text-red-400">
                      <XCircle className="w-3 h-3" /> Falhou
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
