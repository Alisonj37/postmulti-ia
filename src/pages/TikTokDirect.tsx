// TikTok Direto — conectar a conta e publicar sem passar pela Zernio.
//
// POR QUE ESTA PÁGINA EXISTE:
//
// Publicar no TikTok dependia do plano da Zernio. Limite estourado = automação
// parada. Aqui a conta é ligada pela API oficial do TikTok, com o app do
// próprio usuário: sem intermediário e sem limite de terceiro.
//
// O login é em duas etapas por causa do client_secret: o navegador só leva o
// código de autorização, e a troca por tokens acontece no servidor. Mandar o
// segredo ao navegador entregaria o app para qualquer um que abrisse o
// inspetor.

import { useState, useEffect, useCallback } from "react";
import { Music2, Loader2, Trash2, ExternalLink, AlertTriangle, Send, Info, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import MediaLibraryPicker from "@/components/MediaLibraryPicker";
import { clientKeyWarning } from "../../cf-shared/tiktokApi";
import {
  deleteTikTokAccount,
  exchangeTikTokCode,
  fetchTikTokAccounts,
  fetchTikTokPublishStatus,
  publishToTikTok,
  startTikTokLogin,
  type TikTokAccountView,
  type TikTokPrivacy,
} from "@/services/tiktokService";

const PRIVACIDADES: { value: TikTokPrivacy; label: string }[] = [
  { value: "SELF_ONLY", label: "Só eu (privado)" },
  { value: "FOLLOWER_OF_CREATOR", label: "Meus seguidores" },
  { value: "MUTUAL_FOLLOW_FRIENDS", label: "Amigos (seguimos um ao outro)" },
  { value: "PUBLIC_TO_EVERYONE", label: "Público" },
];

/** Guardados entre o clique em "conectar" e a volta do TikTok. */
const PENDING_KEY = "pmia_tiktok_pending";

export default function TikTokDirect() {
  const [accounts, setAccounts] = useState<TikTokAccountView[]>([]);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);

  const [clientKey, setClientKey] = useState("");
  const [clientSecret, setClientSecret] = useState("");

  const [accountId, setAccountId] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [title, setTitle] = useState("");
  const [privacy, setPrivacy] = useState<TikTokPrivacy>("SELF_ONLY");
  const [publishing, setPublishing] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [publishId, setPublishId] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("");

  // A URL de retorno tem que ser EXATAMENTE a cadastrada no portal do TikTok.
  const redirectUri = `${window.location.origin}/tiktok-direto`;

  const load = useCallback(async () => {
    try {
      const r = await fetchTikTokAccounts();
      setAccounts(r.accounts);
      if (r.accounts.length > 0) setAccountId((cur) => cur || r.accounts[0].id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao carregar contas");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Volta do TikTok: ?code=...&state=... na própria URL desta página.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    const erro = params.get("error");

    if (erro) {
      toast.error(`O TikTok recusou a autorização: ${params.get("error_description") || erro}`, { duration: 12000 });
      window.history.replaceState({}, "", redirectUri);
      return;
    }
    if (!code) return;

    const pendenteBruto = sessionStorage.getItem(PENDING_KEY);
    window.history.replaceState({}, "", redirectUri);
    if (!pendenteBruto) {
      toast.error("Não achei os dados desta conexão. Comece o login de novo nesta aba.", { duration: 12000 });
      return;
    }

    const pendente = JSON.parse(pendenteBruto) as { state: string; clientKey: string; clientSecret: string };
    sessionStorage.removeItem(PENDING_KEY);
    // Conferir o state é o que impede alguém de forjar este retorno.
    if (state !== pendente.state) {
      toast.error("O retorno do TikTok não confere com o pedido feito aqui. Por segurança, refaça o login.", { duration: 12000 });
      return;
    }

    setConnecting(true);
    exchangeTikTokCode({ clientKey: pendente.clientKey, clientSecret: pendente.clientSecret, code, redirectUri })
      .then((r) => {
        toast.success(`Conta ${r.account.displayName || r.account.label} conectada!`);
        if (r.creatorProblem) toast.warning(r.creatorProblem, { duration: 12000 });
        void load();
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : "Erro ao conectar", { duration: 12000 }))
      .finally(() => setConnecting(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const conectar = async () => {
    if (!clientKey.trim() || !clientSecret.trim()) {
      toast.error("Informe o Client Key e o Client Secret do seu app TikTok");
      return;
    }
    setConnecting(true);
    try {
      const { url, state } = await startTikTokLogin(clientKey.trim(), redirectUri);
      // O segredo fica só nesta aba, e some assim que a troca acontece.
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state, clientKey: clientKey.trim(), clientSecret: clientSecret.trim() }));
      window.location.href = url;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao iniciar o login");
      setConnecting(false);
    }
  };

  const publicar = async () => {
    if (!accountId) return toast.error("Escolha a conta");
    if (!videoUrl.trim()) return toast.error("Escolha o vídeo");
    if (!title.trim()) return toast.error("Escreva a legenda");

    setPublishing(true);
    setPublishId(null);
    setStatus("");
    try {
      const r = await publishToTikTok({ accountId, videoUrl: videoUrl.trim(), title: title.trim(), privacy });
      setPublishId(r.publishId);
      r.warnings?.forEach((w) => toast.warning(w, { duration: 12000 }));
      toast.success("Vídeo enviado! O TikTok está processando.");

      // O TikTok processa depois do envio; sem acompanhar, a tela diria
      // "enviado" para um vídeo que o TikTok recusou por formato.
      for (let i = 0; i < 20; i++) {
        await new Promise((res) => setTimeout(res, 3000));
        const s = await fetchTikTokPublishStatus(accountId, r.publishId);
        setStatus(s.status);
        if (s.done) {
          toast.success("Publicado no TikTok! ✨");
          return;
        }
        if (s.failed) {
          toast.error(`O TikTok recusou o vídeo: ${s.failReason || "sem detalhe"}`, { duration: 14000 });
          return;
        }
      }
      setStatus("ainda processando — confira no app do TikTok em alguns minutos");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao publicar", { duration: 12000 });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Music2 className="w-6 h-6 text-primary" />
          TikTok Direto
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Publique com a sua própria conta de desenvolvedor do TikTok, sem depender da Zernio nem do limite do plano dela.
        </p>
      </div>

      {/* ── O aviso que evita a dúvida "publiquei e não apareceu" */}
      <div className="rounded-lg border border-amber-500/30 p-3 flex gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p className="text-xs text-amber-300">
          Enquanto o seu app TikTok não passar pela <strong>auditoria do próprio TikTok</strong>, todo vídeo publicado pela
          API fica <strong>privado (só você vê)</strong> — é regra deles, não do app. Para publicar público, envie o app
          para auditoria no portal de desenvolvedores.
        </p>
      </div>

      {/* ── Conectar */}
      <div className="glass rounded-xl p-5 space-y-4">
        <h2 className="font-semibold text-foreground">Conectar uma conta</h2>

        <div className="rounded-lg p-3 space-y-1.5" style={{ background: "var(--bg-elevated)" }}>
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 shrink-0" /> Antes de conectar, no portal do TikTok:
          </p>
          <ol className="text-[11px] text-muted-foreground list-decimal list-inside space-y-0.5">
            <li>Crie um app e ative os produtos <strong>Login Kit</strong> e <strong>Content Posting API</strong>.</li>
            <li>Marque os escopos <code>user.info.basic</code> e <code>video.publish</code>.</li>
            <li>
              Cadastre esta URL de retorno, exatamente assim: <code className="break-all">{redirectUri}</code>
            </li>
            <li>
              Se o TikTok pedir para verificar o site, o arquivo dele já é servido aqui — confira abrindo{" "}
              <code className="break-all">{window.location.origin}/</code> + o nome do arquivo .txt que o portal deu.
            </li>
            <li>Copie o Client Key e o Client Secret e cole abaixo.</li>
          </ol>
          <a
            href="https://developers.tiktok.com/apps"
            target="_blank"
            rel="noreferrer"
            className="text-[11px] text-primary inline-flex items-center gap-1"
          >
            Abrir o portal de desenvolvedores do TikTok <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">Client Key</Label>
            <Input value={clientKey} onChange={(e) => setClientKey(e.target.value)} placeholder="aw1234567890abcdef" className="text-sm bg-accent/20 border-border" />
            {/* O erro "client_key" acontece na tela do TikTok, então o app nunca
                fica sabendo. Conferir o formato aqui é a única chance de avisar. */}
            {clientKeyWarning(clientKey) && (
              <p className="text-[11px] mt-1" style={{ color: "var(--accent-warning)" }}>{clientKeyWarning(clientKey)}</p>
            )}
          </div>
          <div>
            <Label className="text-xs">Client Secret</Label>
            <Input
              type="password"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder="••••••••••••"
              className="text-sm bg-accent/20 border-border"
            />
          </div>
        </div>

        <Button onClick={conectar} disabled={connecting} className="gap-2">
          {connecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Music2 className="w-4 h-4" />}
          Conectar conta do TikTok
        </Button>
      </div>

      {/* ── Contas conectadas */}
      <div className="glass rounded-xl p-5 space-y-3">
        <h2 className="font-semibold text-foreground">Contas conectadas</h2>
        {loading ? (
          <p className="text-xs text-muted-foreground py-2">Carregando...</p>
        ) : accounts.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2">Nenhuma conta conectada ainda.</p>
        ) : (
          accounts.map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-lg border border-border p-2">
              {a.avatarUrl ? (
                <img src={a.avatarUrl} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" />
              ) : (
                <Music2 className="w-5 h-5 text-muted-foreground shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm text-foreground truncate">{a.displayName || a.label}</p>
                <p className="text-[10px] text-muted-foreground">
                  {a.refreshExpiresAt
                    ? `acesso válido até ${new Date(a.refreshExpiresAt).toLocaleDateString("pt-BR")}`
                    : "conectada"}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 p-0 shrink-0"
                onClick={async () => {
                  await deleteTikTokAccount(a.id);
                  void load();
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))
        )}
      </div>

      {/* ── Publicar */}
      {accounts.length > 0 && (
        <div className="glass rounded-xl p-5 space-y-4">
          <h2 className="font-semibold text-foreground">Publicar um vídeo</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs mb-1 block">Conta</Label>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>{a.displayName || a.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs mb-1 block">Quem pode ver</Label>
              <Select value={privacy} onValueChange={(v) => setPrivacy(v as TikTokPrivacy)}>
                <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PRIVACIDADES.map((p) => (
                    <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label className="text-xs">Vídeo</Label>
            <div className="flex gap-2">
              <Input
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="URL do vídeo (ou escolha da biblioteca)"
                className="text-sm bg-accent/20 border-border"
              />
              <Button variant="outline" onClick={() => setLibraryOpen(true)} className="shrink-0">
                Biblioteca
              </Button>
            </div>
          </div>

          <div>
            <Label className="text-xs">Legenda</Label>
            <Textarea
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="A legenda do vídeo, com as hashtags"
              className="min-h-[90px] text-sm bg-accent/20 border-border"
            />
          </div>

          <Button onClick={publicar} disabled={publishing} className="w-full gap-2">
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {publishing ? "Enviando..." : "Publicar no TikTok"}
          </Button>

          {publishId && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {status.includes("COMPLETE") ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />
              ) : (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>{status || "enviado, aguardando o TikTok processar"}</span>
            </div>
          )}
        </div>
      )}

      {libraryOpen && (
        <MediaLibraryPicker
          open={libraryOpen}
          onOpenChange={setLibraryOpen}
          accept={["video"]}
          title="Escolher o vídeo"
          onPick={(url) => setVideoUrl(url)}
        />
      )}
    </div>
  );
}
