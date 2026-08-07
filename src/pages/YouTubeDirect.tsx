import { useEffect, useState, useRef } from "react";
import { Youtube, Plus, Trash2, Pencil, Loader2, Send, Clock, Upload, Link2, Info, X, History, CheckCircle2, XCircle, ExternalLink, Images, ChevronDown, Image as ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { toast } from "sonner";
import {
  fetchYouTubeAccounts,
  saveYouTubeAccount,
  deleteYouTubeAccount,
  publishToYouTube,
  fetchYouTubeHistory,
  type YouTubeAccount,
  type YouTubeHistoryEntry,
} from "@/services/youtubeService";
import { uploadMedia, getCloudinaryConfig, toDirectUrl } from "@/services/cloudinaryService";
import { apiFetch } from "@/lib/apiClient";
import { rememberMedia } from "@/services/mediaLibraryService";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import SocialCardDialog from "@/components/SocialCardDialog";
import YouTubeAiPanel from "@/components/youtube/YouTubeAiPanel";

const emptyForm = { id: "", label: "", clientId: "", clientSecret: "", refreshToken: "" };

export default function YouTubeDirect() {
  const [accounts, setAccounts] = useState<YouTubeAccount[]>([]);
  const [kvConfigured, setKvConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const [selectedId, setSelectedId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [privacyStatus, setPrivacyStatus] = useState<"public" | "unlisted" | "private">("public");
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [importingLink, setImportingLink] = useState(false);
  const [videoLibraryOpen, setVideoLibraryOpen] = useState(false);
  const [thumbLibraryOpen, setThumbLibraryOpen] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [publishing, setPublishing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [history, setHistory] = useState<YouTubeHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const load = () => {
    setLoading(true);
    fetchYouTubeAccounts()
      .then((data) => {
        setAccounts(data.accounts);
        setKvConfigured(data.kvConfigured);
        setSelectedId((current) => current || data.accounts[0]?.id || "");
      })
      .catch(() => toast.error("Erro ao carregar contas do YouTube"))
      .finally(() => setLoading(false));
  };

  const loadHistory = () => {
    setHistoryLoading(true);
    fetchYouTubeHistory()
      .then(setHistory)
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  };

  useEffect(load, []);
  useEffect(loadHistory, []);

  const selectedAccount = accounts.find((a) => a.id === selectedId);

  const openNewAccountForm = () => {
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEditAccountForm = (acc: YouTubeAccount) => {
    setForm({ id: acc.id, label: acc.label, clientId: acc.clientId, clientSecret: "", refreshToken: "" });
    setShowForm(true);
  };

  const handleSaveAccount = async () => {
    if (!form.label || !form.clientId) {
      toast.error("Preencha nome e Client ID");
      return;
    }
    if (!form.id && (!form.clientSecret || !form.refreshToken)) {
      toast.error("Informe o Client Secret e o Refresh Token");
      return;
    }
    setSaving(true);
    try {
      await saveYouTubeAccount({
        id: form.id || undefined,
        label: form.label,
        clientId: form.clientId,
        clientSecret: form.clientSecret || undefined,
        refreshToken: form.refreshToken || undefined,
      });
      toast.success(form.id ? "Conta atualizada!" : "Conta do YouTube salva!");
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
      await deleteYouTubeAccount(id);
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
      toast.error("Configure o Cloudinary (Cloud name + Upload preset) em Configurações para enviar o vídeo.");
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      setVideoUrl(uploaded.originalUrl);
      // Vai para o acervo: quem envia um vídeo aqui costuma reaproveitá-lo em
      // outra rede depois, e reenviar o mesmo arquivo é trabalho repetido.
      rememberMedia([{ url: uploaded.originalUrl, kind: "video", title: file.name, source: "upload" }]);
      toast.success("Vídeo enviado!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar vídeo");
    } finally {
      setUploading(false);
    }
  };

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error("Cole o link do vídeo");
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
      const name = url.split("/").pop()?.split("?")[0] || "video.mp4";
      const file = new File([blob], name.includes(".") ? name : `${name}.mp4`, { type: blob.type || "video/mp4" });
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
      toast.error("Selecione uma conta do YouTube");
      return;
    }
    if (!videoUrl) {
      toast.error("Envie ou importe um vídeo primeiro");
      return;
    }
    if (!title.trim()) {
      toast.error("Escreva um título para o vídeo");
      return;
    }
    setPublishing(true);
    try {
      const result = await publishToYouTube({
        accountId: selectedAccount.id,
        videoUrl,
        title: title.trim(),
        description,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        privacyStatus,
        scheduledAt: scheduleAt || undefined,
        thumbnailUrl: thumbnailUrl || undefined,
      });
      if (result.ok) {
        toast.success(scheduleAt ? "Vídeo agendado no YouTube! 🗓️" : "Vídeo publicado no YouTube! 🚀");
        // A capa é um segundo pedido depois do vídeo já estar no ar: se ela
        // falhar, a publicação continua válida e o aviso precisa dizer isso.
        if (result.thumbnailError) {
          toast.warning(`O vídeo foi publicado, mas a capa não subiu: ${result.thumbnailError}`, { duration: 12000 });
        }
        setTitle("");
        setDescription("");
        setTags("");
        setVideoUrl(null);
        setThumbnailUrl(null);
        setScheduleAt("");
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
          <Youtube className="w-6 h-6 text-primary" />
          YouTube Direto
        </h1>
        <p className="text-muted-foreground text-sm">
          Publique vídeos direto no YouTube usando suas próprias credenciais do Google Cloud — sem depender do Zernio. Ideal para clientes que já têm um canal e não têm acesso à API do Zernio.
        </p>
      </div>

      {!kvConfigured && (
        <div className="glass rounded-xl p-4 border border-amber-500/30">
          <p className="text-sm text-amber-400">⚠️ Armazenamento (KV) não configurado no Cloudflare. Configure o binding <code>PMIA_KV</code> para salvar contas.</p>
        </div>
      )}

      {/* As instruções são longas por necessidade (o passo a passo do Google
          tem armadilhas reais), mas só importam uma vez: na hora de cadastrar
          o canal. Deixá-las abertas empurrava o formulário de publicação —
          que é o uso do dia a dia — para fora da primeira tela. */}
      <Collapsible open={instructionsOpen} onOpenChange={setInstructionsOpen}>
        <CollapsibleTrigger asChild>
          <Button variant="outline" size="sm" className="gap-2 text-xs">
            <Info className="w-4 h-4 text-blue-400" />
            Como conseguir o Client ID, Client Secret e Refresh Token
            <ChevronDown className={`w-4 h-4 transition-transform ${instructionsOpen ? "rotate-180" : ""}`} />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2">
          <div className="glass rounded-xl p-4 border border-blue-500/20 flex gap-3">
            <Info className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
            <div className="text-xs text-muted-foreground space-y-1">
          <p>1. No <strong>Google Cloud Console</strong> (console.cloud.google.com), crie um projeto e ative a <strong>YouTube Data API v3</strong>.</p>
          <p>2. Em "Credenciais", crie um <strong>OAuth Client ID</strong> do tipo <strong>"Aplicativo da Web"</strong> (Web application) e, em "URIs de redirecionamento autorizados", adicione exatamente <code>https://developers.google.com/oauthplayground</code> — <strong>sem barra no final</strong>, o Google compara o endereço caractere por caractere. Anote o Client ID e o Client Secret.</p>
          <p>3. Acesse o <strong>OAuth 2.0 Playground</strong> (developers.google.com/oauthplayground) → ⚙️ (canto superior direito) → marque "Use your own OAuth credentials", cole seu Client ID/Secret e confirme que <strong>Access type</strong> está em <strong>Offline</strong>.</p>
          <p>4. No passo 1, use "Input your own scopes" e informe os <strong>dois</strong> escopos: <code>https://www.googleapis.com/auth/youtube.upload</code> (publicar) e <code>https://www.googleapis.com/auth/youtube.readonly</code> (ler as métricas do canal). Autorize com a conta do canal e, no passo 2, clique em "Exchange authorization code for tokens" — copie o <strong>Refresh token</strong> gerado.</p>
          <p className="text-yellow-200/80">
            ⚠️ Erro <code>400: redirect_uri_mismatch</code> ao autorizar tem três causas, nesta ordem de frequência: (a) o URI do passo 2 foi salvo com <strong>barra no final</strong> (<code>.../oauthplayground/</code>) — apague a barra; (b) o client é do tipo "App para computador" (Desktop app), que <strong>não funciona</strong> com o Playground desde que o Google desativou esse fluxo em 2022; (c) o URI ainda não foi salvo. Depois de salvar, a mudança leva cerca de um minuto para valer.
          </p>
          <p className="text-yellow-200/80">
            ⚠️ Se você gerou o token antes com só o escopo de upload, ele publica mas <strong>não lê estatísticas</strong> — o Analytics vai mostrar erro 403 para este canal. Refaça o passo 4 com os dois escopos e cole o novo Refresh token aqui.
          </p>
          <p className="text-yellow-200/80">
            ⚠️ Enquanto a tela de consentimento estiver como <strong>"Testing"</strong>, o Refresh token expira em 7 dias e o canal para de publicar sozinho. Publique o app ("In production") na tela de consentimento — mesmo sem verificação ele funciona, só mostra um aviso extra ao autorizar.
          </p>
          <p>
            O mesmo Client ID/Secret serve para todos os canais: repita os passos 3 e 4 logado em cada canal e cadastre um Refresh token por conta aqui embaixo. Atenção à cota do projeto — cada publicação custa 1.600 das 10.000 unidades diárias (~6 vídeos/dia somando todos os canais), e cada capa enviada, mais 50.
          </p>
          <p>
            A <strong>capa (thumbnail)</strong> usa o mesmo escopo <code>youtube.upload</code> — não precisa reautorizar nada. O que o YouTube exige é que o canal esteja <strong>verificado por telefone</strong> (youtube.com/verify) para aceitar capa personalizada.
          </p>
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>

      {/* Accounts */}
      <div className="glass rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-foreground">Contas do YouTube configuradas</h3>
          <Button size="sm" variant="outline" className="gap-1" onClick={() => (showForm ? setShowForm(false) : openNewAccountForm())}>
            <Plus className="w-4 h-4" /> {showForm ? "Cancelar" : "Adicionar conta"}
          </Button>
        </div>

        {showForm && (
          <div className="rounded-lg border border-border p-4 space-y-3">
            {form.id && <p className="text-xs text-primary font-medium">Editando conta existente</p>}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Nome (para identificar) *</Label>
                <Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Ex: Canal do Cliente XPTO" className="text-sm bg-accent/20 border-border" />
              </div>
              <div>
                <Label className="text-xs">Client ID *</Label>
                <Input value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} placeholder="xxxx.apps.googleusercontent.com" className="text-sm bg-accent/20 border-border" />
              </div>
              <div>
                <Label className="text-xs">Client Secret {!form.id && "*"}</Label>
                <Input
                  type="password"
                  value={form.clientSecret}
                  onChange={(e) => setForm({ ...form, clientSecret: e.target.value })}
                  placeholder={form.id ? "Deixe em branco para manter o atual" : "GOCSPX-..."}
                  className="text-sm bg-accent/20 border-border"
                />
              </div>
              <div>
                <Label className="text-xs">Refresh Token {!form.id && "*"}</Label>
                <Input
                  type="password"
                  value={form.refreshToken}
                  onChange={(e) => setForm({ ...form, refreshToken: e.target.value })}
                  placeholder={form.id ? "Deixe em branco para manter o atual" : "1//..."}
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
          <p className="text-sm text-muted-foreground">Nenhuma conta do YouTube cadastrada ainda.</p>
        ) : (
          <div className="space-y-2">
            {accounts.map((acc) => (
              <div
                key={acc.id}
                onClick={() => setSelectedId(acc.id)}
                className={`flex items-center justify-between p-3 rounded-lg border cursor-pointer transition ${selectedId === acc.id ? "border-primary bg-primary/10" : "border-border"}`}
              >
                <div className="flex items-center gap-3">
                  <Youtube className="w-4 h-4 text-red-500" />
                  <div>
                    <p className="text-sm font-medium text-foreground">{acc.label}</p>
                    <p className="text-[11px] text-muted-foreground">Client ID: {acc.clientId.slice(0, 18)}... · Refresh token: {acc.refreshToken}</p>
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
          <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><Send className="w-4 h-4 text-primary" /> Publicar vídeo</h3>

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
            <Label className="text-xs mb-1 block">Vídeo</Label>
            {videoUrl ? (
              <div className="relative inline-block">
                <video src={videoUrl} className="h-32 rounded-lg border border-border" controls />
                <button onClick={() => setVideoUrl(null)} className="absolute -top-2 -right-2 p-1 rounded-full bg-background border border-border">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" className="gap-2" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    {uploading ? "Enviando..." : "Enviar vídeo"}
                  </Button>
                  <Button variant="outline" size="sm" className="gap-2" onClick={() => setVideoLibraryOpen(true)} disabled={uploading}>
                    <Images className="w-4 h-4" />
                    Da biblioteca
                  </Button>
                </div>
                <div className="flex items-center gap-2 max-w-md">
                  <div className="h-px flex-1 bg-border" /><span className="text-[11px] text-muted-foreground">ou por link</span><div className="h-px flex-1 bg-border" />
                </div>
                <div className="flex gap-2 max-w-md">
                  <Input
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleImportLink()}
                    placeholder="Link direto (.mp4) ou do Google Drive"
                    className="text-sm bg-accent/20 border-border"
                  />
                  <Button onClick={handleImportLink} disabled={importingLink || uploading} variant="outline" className="gap-2 shrink-0">
                    {importingLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    Importar
                  </Button>
                </div>
              </div>
            )}
            <input ref={fileRef} type="file" accept="video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
          </div>

          <YouTubeAiPanel
            seed={title}
            onMetadata={(meta) => {
              setTitle(meta.title);
              setDescription(meta.description);
              if (meta.tags.length > 0) setTags(meta.tags.join(", "));
            }}
            onVideo={setVideoUrl}
          />

          <div>
            <Label className="text-xs mb-1 block">Capa (thumbnail) — opcional</Label>
            {thumbnailUrl ? (
              <div className="relative inline-block">
                <img src={thumbnailUrl} alt="Capa do vídeo" className="h-24 rounded-lg border border-border" />
                <button onClick={() => setThumbnailUrl(null)} className="absolute -top-2 -right-2 p-1 rounded-full bg-background border border-border">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <SocialCardDialog
                  postTitle={title}
                  onlyFormatIds={["youtube"]}
                  triggerLabel="Gerar capa 1280×720"
                  onCardsGenerated={(urls) => {
                    if (urls.length > 0) setThumbnailUrl(urls[0]);
                  }}
                />
                <Button variant="outline" size="sm" className="gap-2 text-xs" onClick={() => setThumbLibraryOpen(true)}>
                  <ImageIcon className="w-3.5 h-3.5" />
                  Da biblioteca
                </Button>
              </div>
            )}
            <p className="text-[11px] text-muted-foreground mt-1">
              A capa sobe depois do vídeo, com o mesmo escopo da publicação. O canal precisa estar verificado por telefone para aceitá-la.
            </p>
          </div>

          <div>
            <Label className="text-xs">Título *</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título do vídeo" className="text-sm bg-accent/20 border-border" />
          </div>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Descrição do vídeo (opcional)" className="min-h-[90px] text-sm bg-accent/20 border-border" />
          <div>
            <Label className="text-xs">Tags (separadas por vírgula, opcional)</Label>
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="marketing, dicas, ia" className="text-sm bg-accent/20 border-border" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs mb-1 block">Privacidade</Label>
              <Select value={privacyStatus} onValueChange={(v) => setPrivacyStatus(v as typeof privacyStatus)}>
                <SelectTrigger className="bg-accent/20 border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="public">Público</SelectItem>
                  <SelectItem value="unlisted">Não listado</SelectItem>
                  <SelectItem value="private">Privado</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs mb-1 flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> Agendar (opcional)</Label>
              <Input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className="text-sm bg-accent/20 border-border" />
            </div>
          </div>
          {scheduleAt && (
            <p className="text-[11px] text-muted-foreground -mt-2">Ao agendar, o YouTube mantém o vídeo como privado e o publica automaticamente na data escolhida.</p>
          )}

          <Button onClick={handlePublish} disabled={publishing || !selectedAccount} className="w-full gap-2">
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : scheduleAt ? <Clock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
            {publishing ? "Enviando ao YouTube..." : scheduleAt ? "Agendar" : "Publicar agora"}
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
                  <p className="text-sm font-medium text-foreground truncate">{h.accountLabel} — {h.title}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {new Date(h.createdAt).toLocaleString("pt-BR")}
                    {h.scheduledAt && ` · agendado para ${new Date(h.scheduledAt).toLocaleString("pt-BR")}`}
                  </p>
                  {h.error && <p className="text-[11px] text-red-400 mt-0.5">{h.error}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {h.url ? (
                    <a href={h.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border border-emerald-500/30 text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" /> Ver <ExternalLink className="w-3 h-3" />
                    </a>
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

      <MediaLibraryPicker
        open={videoLibraryOpen}
        onOpenChange={setVideoLibraryOpen}
        accept={["video"]}
        title="Escolher um vídeo da biblioteca"
        onPick={(url) => {
          setVideoUrl(url);
          toast.success("Vídeo escolhido da biblioteca");
        }}
      />
      <MediaLibraryPicker
        open={thumbLibraryOpen}
        onOpenChange={setThumbLibraryOpen}
        accept={["image"]}
        title="Escolher a capa na biblioteca"
        onPick={(url) => {
          setThumbnailUrl(url);
          toast.success("Capa escolhida da biblioteca");
        }}
      />
    </div>
  );
}
