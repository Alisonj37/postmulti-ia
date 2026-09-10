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
import { useIdioma } from "@/contexts/IdiomaContext";
import { TextoRico } from "@/components/TextoRico";
import { formatarData, type ChaveDeTexto } from "@/lib/i18n";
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

// Guarda a CHAVE: constante de módulo roda antes de existir idioma escolhido.
const PRIVACIDADES: { value: TikTokPrivacy; label: ChaveDeTexto }[] = [
  { value: "SELF_ONLY", label: "tiktok.soEu" },
  { value: "FOLLOWER_OF_CREATOR", label: "tiktok.seguidores" },
  { value: "MUTUAL_FOLLOW_FRIENDS", label: "tiktok.amigos" },
  { value: "PUBLIC_TO_EVERYONE", label: "tiktok.publico" },
];

/** Guardados entre o clique em "conectar" e a volta do TikTok. */
const PENDING_KEY = "pmia_tiktok_pending";

export default function TikTokDirect() {
  const { t, idioma } = useIdioma();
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
      toast.error(t("tiktok.recusouAutorizacao", { motivo: params.get("error_description") || erro }), { duration: 12000 });
      window.history.replaceState({}, "", redirectUri);
      return;
    }
    if (!code) return;

    const pendenteBruto = sessionStorage.getItem(PENDING_KEY);
    window.history.replaceState({}, "", redirectUri);
    if (!pendenteBruto) {
      toast.error(t("tiktok.semDadosConexao"), { duration: 12000 });
      return;
    }

    const pendente = JSON.parse(pendenteBruto) as { state: string; clientKey: string; clientSecret: string };
    sessionStorage.removeItem(PENDING_KEY);
    // Conferir o state é o que impede alguém de forjar este retorno.
    if (state !== pendente.state) {
      toast.error(t("tiktok.stateNaoConfere"), { duration: 12000 });
      return;
    }

    setConnecting(true);
    exchangeTikTokCode({ clientKey: pendente.clientKey, clientSecret: pendente.clientSecret, code, redirectUri })
      .then((r) => {
        toast.success(t("tiktok.contaConectada", { nome: r.account.displayName || r.account.label }));
        if (r.creatorProblem) toast.warning(r.creatorProblem, { duration: 12000 });
        void load();
      })
      .catch((e) => toast.error(e instanceof Error ? e.message : t("tiktok.erroConectar"), { duration: 12000 }))
      .finally(() => setConnecting(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const conectar = async () => {
    if (!clientKey.trim() || !clientSecret.trim()) {
      toast.error(t("tiktok.informeChaves"));
      return;
    }
    setConnecting(true);
    try {
      const { url, state } = await startTikTokLogin(clientKey.trim(), redirectUri);
      // O segredo fica só nesta aba, e some assim que a troca acontece.
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state, clientKey: clientKey.trim(), clientSecret: clientSecret.trim() }));
      window.location.href = url;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("tiktok.erroLogin"));
      setConnecting(false);
    }
  };

  const publicar = async () => {
    if (!accountId) return toast.error(t("tiktok.escolhaConta"));
    if (!videoUrl.trim()) return toast.error(t("tiktok.escolhaVideo"));
    if (!title.trim()) return toast.error(t("tiktok.escrevaLegenda"));

    setPublishing(true);
    setPublishId(null);
    setStatus("");
    try {
      const r = await publishToTikTok({ accountId, videoUrl: videoUrl.trim(), title: title.trim(), privacy });
      setPublishId(r.publishId);
      r.warnings?.forEach((w) => toast.warning(w, { duration: 12000 }));
      toast.success(t("tiktok.videoEnviado"));

      // O TikTok processa depois do envio; sem acompanhar, a tela diria
      // "enviado" para um vídeo que o TikTok recusou por formato.
      for (let i = 0; i < 20; i++) {
        await new Promise((res) => setTimeout(res, 3000));
        const s = await fetchTikTokPublishStatus(accountId, r.publishId);
        setStatus(s.status);
        if (s.done) {
          toast.success(t("tiktok.publicado"));
          return;
        }
        if (s.failed) {
          toast.error(t("tiktok.recusouVideo", { motivo: s.failReason || t("tiktok.semDetalhe") }), { duration: 14000 });
          return;
        }
      }
      setStatus(t("tiktok.aindaProcessando"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("tiktok.erroPublicar"), { duration: 12000 });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Music2 className="w-6 h-6 text-primary" />
          {t("tiktok.titulo")}
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          {t("tiktok.subtitulo")}
        </p>
      </div>

      {/* ── O aviso que evita a dúvida "publiquei e não apareceu" */}
      <div className="rounded-lg border border-amber-500/30 p-3 flex gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p className="text-xs text-amber-300">
          <TextoRico texto={t("tiktok.avisoAuditoria")} />
        </p>
      </div>

      {/* ── Conectar */}
      <div className="glass rounded-xl p-5 space-y-4">
        <h2 className="font-semibold text-foreground">{t("tiktok.conectar")}</h2>

        <div className="rounded-lg p-3 space-y-1.5" style={{ background: "var(--bg-elevated)" }}>
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 shrink-0" /> {t("tiktok.antesDeConectar")}
          </p>
          <ol className="text-[11px] text-muted-foreground list-decimal list-inside space-y-0.5">
            <li><TextoRico texto={t("tiktok.passo1")} /></li>
            <li><TextoRico texto={t("tiktok.passo2")} /></li>
            <li>
              {t("tiktok.passo3")} <code className="break-all">{redirectUri}</code>
            </li>
            <li>
              {t("tiktok.passo4a")}{" "} <code className="break-all">{window.location.origin}/</code> {t("tiktok.passo4b")}
            </li>
            <li>{t("tiktok.passo5")}</li>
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
            <Label className="text-xs">{t("tiktok.clientKey")}</Label>
            <Input value={clientKey} onChange={(e) => setClientKey(e.target.value)} placeholder="aw1234567890abcdef" className="text-sm bg-accent/20 border-border" />
            {/* O erro "client_key" acontece na tela do TikTok, então o app nunca
                fica sabendo. Conferir o formato aqui é a única chance de avisar. */}
            {clientKeyWarning(clientKey) && (
              <p className="text-[11px] mt-1" style={{ color: "var(--accent-warning)" }}>{clientKeyWarning(clientKey)}</p>
            )}
          </div>
          <div>
            <Label className="text-xs">{t("tiktok.clientSecret")}</Label>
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
          {t("tiktok.conectarBotao")}
        </Button>
      </div>

      {/* ── Contas conectadas */}
      <div className="glass rounded-xl p-5 space-y-3">
        <h2 className="font-semibold text-foreground">{t("tiktok.contasConectadas")}</h2>
        {loading ? (
          <p className="text-xs text-muted-foreground py-2">{t("comum.carregando")}</p>
        ) : accounts.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2">{t("tiktok.semConta")}</p>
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
                    ? t("tiktok.validoAte", { quando: formatarData(idioma, new Date(a.refreshExpiresAt)) })
                    : t("tiktok.conectada")}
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
          <h2 className="font-semibold text-foreground">{t("tiktok.publicarVideo")}</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs mb-1 block">{t("comum.conta")}</Label>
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
              <Label className="text-xs mb-1 block">{t("tiktok.quemPodeVer")}</Label>
              <Select value={privacy} onValueChange={(v) => setPrivacy(v as TikTokPrivacy)}>
                <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PRIVACIDADES.map((p) => (
                    <SelectItem key={p.value} value={p.value}>{t(p.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label className="text-xs">{t("hf.video")}</Label>
            <div className="flex gap-2">
              <Input
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder={t("tiktok.urlVideo")}
                className="text-sm bg-accent/20 border-border"
              />
              <Button variant="outline" onClick={() => setLibraryOpen(true)} className="shrink-0">
                {t("tiktok.biblioteca")}
              </Button>
            </div>
          </div>

          <div>
            <Label className="text-xs">{t("tiktok.legenda")}</Label>
            <Textarea
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("tiktok.legendaPlaceholder")}
              className="min-h-[90px] text-sm bg-accent/20 border-border"
            />
          </div>

          <Button onClick={publicar} disabled={publishing} className="w-full gap-2">
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {publishing ? t("comum.enviando") : t("tiktok.publicarBotao")}
          </Button>

          {publishId && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {status.includes("COMPLETE") ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />
              ) : (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>{status || t("tiktok.aguardando")}</span>
            </div>
          )}
        </div>
      )}

      {libraryOpen && (
        <MediaLibraryPicker
          open={libraryOpen}
          onOpenChange={setLibraryOpen}
          accept={["video"]}
          title={t("tiktok.escolherVideo")}
          onPick={(url) => setVideoUrl(url)}
        />
      )}
    </div>
  );
}
