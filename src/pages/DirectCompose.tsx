import { useEffect, useState, useRef } from "react";
import { useLocation } from "react-router-dom";
import { Layers, Facebook, Instagram, Youtube, Linkedin, Loader2, Send, Clock, Upload, Link2, X, Info, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { useIdioma } from "@/contexts/IdiomaContext";
import { Destacado } from "@/components/Destacado";
import type { ChaveDeTexto } from "@/lib/i18n";
import { fetchMetaAccounts, type MetaAccount, type PostFormat } from "@/services/metaService";
import { fetchYouTubeAccounts, type YouTubeAccount } from "@/services/youtubeService";
import { fetchLinkedInAccounts, type LinkedInAccount } from "@/services/linkedinService";
import { publishToDirectTargets, type DirectKey, type MetaTarget } from "@/services/directPublish";
import { toScheduledIso } from "@/services/scheduledPostsService";
import { uploadMedia, toDirectUrl } from "@/services/cloudinaryService";
import { resolveFileMime } from "@/lib/tipoDeMidia";
import { apiFetch } from "@/lib/apiClient";
import AiMediaToolbar from "@/components/AiMediaToolbar";
import { rememberMedia } from "@/services/mediaLibraryService";

type Platform = "meta" | "youtube" | "linkedin";
type SelKey = `${Platform}:${string}`;

interface ResultRow {
  label: string;
  ok: boolean;
  detail: string;
}

// Guarda a CHAVE: constante de módulo é avaliada antes de existir idioma.
const FORMATS: { value: PostFormat; label: ChaveDeTexto; hint: ChaveDeTexto }[] = [
  { value: "feed", label: "direto.feed", hint: "direto.feedDica" },
  { value: "reel", label: "direto.reel", hint: "direto.reelDica" },
  { value: "story", label: "direto.story", hint: "direto.storyDica" },
];

export default function DirectCompose() {
  const { t } = useIdioma();
  const [metaAccounts, setMetaAccounts] = useState<MetaAccount[]>([]);
  const [youtubeAccounts, setYoutubeAccounts] = useState<YouTubeAccount[]>([]);
  const [linkedinAccounts, setLinkedinAccounts] = useState<LinkedInAccount[]>([]);
  const [loading, setLoading] = useState(true);

  const [selected, setSelected] = useState<Set<SelKey>>(new Set());
  const [metaTargets, setMetaTargets] = useState<Record<string, Set<"facebook" | "instagram">>>({});

  const location = useLocation();
  const [message, setMessage] = useState("");
  const [title, setTitle] = useState("");
  const [tags, setTags] = useState("");
  const [mediaItems, setMediaItems] = useState<{ url: string; type: "image" | "video" }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [importingLink, setImportingLink] = useState(false);
  const [postFormat, setPostFormat] = useState<PostFormat>("feed");
  const [scheduleAt, setScheduleAt] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [progress, setProgress] = useState("");
  const [results, setResults] = useState<ResultRow[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Texto pronto vindo de outra tela (Content Studio, Central de Scraping).
  // Mesmo idioma que o Criar Post já usava; esta página só não tinha a ponta
  // de recepção, então "abrir no Publicar Direto" chegava com o campo vazio.
  //
  // incomingMedia é a ponta que faltava para o HyperFrames Studio: o vídeo
  // pronto já está hospedado no bucket, então chega por URL e não precisa ser
  // baixado e reenviado — que era o único caminho antes.
  useEffect(() => {
    const state = location.state as {
      scrapedContent?: string;
      incomingMedia?: { url: string; type: "image" | "video" }[];
      suggestedTitle?: string;
    } | null;
    if (state?.scrapedContent) setMessage(state.scrapedContent);
    if (state?.suggestedTitle) setTitle(state.suggestedTitle);
    if (state?.incomingMedia?.length) setMediaItems(state.incomingMedia);
  }, [location.state]);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchMetaAccounts().then((d) => setMetaAccounts(d.accounts)).catch(() => setMetaAccounts([])),
      fetchYouTubeAccounts().then((d) => setYoutubeAccounts(d.accounts)).catch(() => setYoutubeAccounts([])),
      fetchLinkedInAccounts().then((d) => setLinkedinAccounts(d.accounts)).catch(() => setLinkedinAccounts([])),
    ]).finally(() => setLoading(false));
  }, []);

  const hasAnyAccount = metaAccounts.length > 0 || youtubeAccounts.length > 0 || linkedinAccounts.length > 0;
  const hasYouTubeSelected = [...selected].some((k) => k.startsWith("youtube:"));
  const hasLinkedInSelected = [...selected].some((k) => k.startsWith("linkedin:"));
  const hasMetaAccountSelected = [...selected].some((k) => k.startsWith("meta:"));

  const toggleAccount = (platform: Platform, id: string) => {
    const key: SelKey = `${platform}:${id}`;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    if (platform === "meta" && !metaTargets[id]) {
      setMetaTargets((prev) => ({ ...prev, [id]: new Set(["facebook"]) }));
    }
  };

  const toggleMetaTarget = (id: string, target: "facebook" | "instagram") => {
    setMetaTargets((prev) => {
      const current = new Set<"facebook" | "instagram">(prev[id] || ["facebook"]);
      if (current.has(target)) current.delete(target);
      else current.add(target);
      return { ...prev, [id]: current };
    });
  };

  const handleFile = async (rawFile: File) => {
    setUploading(true);
    try {
      const resolvedMime = await resolveFileMime(rawFile);
      const safeName = (rawFile.name || "").trim() || (resolvedMime.startsWith("video/") ? "video.mp4" : "imagem.jpg");
      const file =
        resolvedMime && rawFile.type !== resolvedMime
          ? new File([rawFile], safeName, { type: resolvedMime, lastModified: rawFile.lastModified })
          : rawFile;
      const uploaded = await uploadMedia(file);
      const type: "image" | "video" =
        resolvedMime.startsWith("video/") || uploaded.resourceType === "video" ? "video" : "image";
      setMediaItems((prev) => [...prev, { url: uploaded.originalUrl, type }]);
      rememberMedia([{
        url: uploaded.originalUrl,
        kind: type,
        title: message.split("\n")[0]?.slice(0, 80) || rawFile.name.replace(/\.[^.]+$/, "").trim().slice(0, 80) || undefined,
        source: "upload",
      }]);
      toast.success(t("comum.midiaEnviada"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("comum.erroEnviarMidia"), { duration: 10000 });
    } finally {
      setUploading(false);
    }
  };

  /** Envia vários arquivos em sequência — um erro num deles não cancela os outros. */
  const handleFiles = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      await handleFile(file);
    }
  };

  const handleImportLink = async () => {
    const url = linkUrl.trim();
    if (!url) {
      toast.error(t("direto.coleLink"));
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

  const handlePublish = async () => {
    if (selected.size === 0) {
      toast.error(t("direto.selecioneConta"));
      return;
    }
    // Vários itens podem estar na fila; o YouTube só publica um vídeo por
    // vez, então usa o primeiro que encontrar entre eles.
    const videoItem = mediaItems.find((m) => m.type === "video");
    if (hasYouTubeSelected && !videoItem) {
      toast.error(t("direto.youtubeExigeVideo"));
      return;
    }
    const effectiveTitle = title.trim() || message.split("\n").map((l) => l.trim()).find(Boolean) || "";
    if (hasYouTubeSelected && !effectiveTitle) {
      toast.error(t("direto.informeTitulo"));
      return;
    }
    if (!message.trim() && mediaItems.length === 0) {
      toast.error(t("direto.escrevaOuAnexe"));
      return;
    }
    const hasMetaSelected = [...selected].some((k) => k.startsWith("meta:"));
    if (postFormat === "story" && hasMetaSelected && mediaItems.length === 0) {
      toast.error(t("direto.storyPrecisaMidia"));
      return;
    }

    let scheduledIso: string | undefined;
    if (scheduleAt.trim()) {
      scheduledIso = toScheduledIso(scheduleAt);
      if (!scheduledIso || new Date(scheduledIso).getTime() <= Date.now()) {
        toast.error(t("direto.agendarNoPassado"));
        return;
      }
    }

    setPublishing(true);
    setResults(null);

    // O laço de publicação mora em services/directPublish: a tela Criar Post
    // publica nos mesmos destinos, e duas cópias da mesma regra divergiriam na
    // primeira correção.
    const rows = await publishToDirectTargets({
      selected: [...selected] as DirectKey[],
      accounts: { meta: metaAccounts, youtube: youtubeAccounts, linkedin: linkedinAccounts },
      metaTargets: Object.fromEntries(
        Object.entries(metaTargets).map(([id, set]) => [id, [...set] as MetaTarget[]]),
      ),
      message,
      media: mediaItems,
      title: effectiveTitle,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      postFormat,
      scheduledAt: scheduledIso,
      onProgress: setProgress,
    });

    setResults(rows);
    setProgress("");
    setPublishing(false);
    const failCount = rows.filter((r) => !r.ok).length;
    const todosAgendados = rows.length > 0 && rows.every((r) => r.detail === "Agendado");
    if (failCount === 0) {
      toast.success(scheduledIso
        ? todosAgendados ? t("direto.todasAgendadas") : t("direto.solicitacaoProcessada")
        : t("direto.todasOk"));
      if (scheduledIso) setScheduleAt("");
    } else if (failCount === rows.length) toast.error(t("direto.todasFalharam"));
    else toast.warning(scheduledIso
      ? t("direto.parcialProcessado", { quantas: failCount })
      : t("direto.parcial", { quantas: failCount }));
  };

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Layers className="w-6 h-6 text-primary" />
          {t("direto.titulo")}
        </h1>
        <p className="text-muted-foreground text-sm">
          {t("direto.subtitulo")}
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">{t("direto.carregandoContas")}</p>
      ) : !hasAnyAccount ? (
        <div className="glass rounded-xl p-4 border border-amber-500/30">
          <p className="text-sm text-amber-400">
            <Destacado texto={t("direto.semConta")} />
          </p>
        </div>
      ) : (
        <>
          <div className="glass rounded-xl p-5 space-y-4">
            <h3 className="text-lg font-semibold text-foreground">{t("direto.contas")}</h3>

            {metaAccounts.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Facebook className="w-3.5 h-3.5" /> Meta (Facebook/Instagram)</p>
                <div className="flex flex-wrap gap-2">
                  {metaAccounts.map((acc) => {
                    const key: SelKey = `meta:${acc.id}`;
                    const on = selected.has(key);
                    return (
                      <div key={acc.id} className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
                        <button onClick={() => toggleAccount("meta", acc.id)} className="flex items-center gap-1.5">
                          {on && <CheckCircle2 className="w-3.5 h-3.5" />} {acc.label}
                        </button>
                        {on && (
                          <span className="flex gap-1 border-l pl-2 ml-1" style={{ borderColor: "var(--border-subtle)" }}>
                            <button onClick={() => toggleMetaTarget(acc.id, "facebook")} className={metaTargets[acc.id]?.has("facebook") ? "text-blue-400" : "text-muted-foreground/50"}>
                              <Facebook className="w-3.5 h-3.5" />
                            </button>
                            {acc.igUserId && (
                              <button onClick={() => toggleMetaTarget(acc.id, "instagram")} className={metaTargets[acc.id]?.has("instagram") ? "text-pink-400" : "text-muted-foreground/50"}>
                                <Instagram className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {youtubeAccounts.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Youtube className="w-3.5 h-3.5" /> YouTube</p>
                <div className="flex flex-wrap gap-2">
                  {youtubeAccounts.map((acc) => {
                    const key: SelKey = `youtube:${acc.id}`;
                    const on = selected.has(key);
                    return (
                      <button key={acc.id} onClick={() => toggleAccount("youtube", acc.id)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
                        {on && <CheckCircle2 className="w-3.5 h-3.5" />} {acc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {linkedinAccounts.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Linkedin className="w-3.5 h-3.5" /> LinkedIn</p>
                <div className="flex flex-wrap gap-2">
                  {linkedinAccounts.map((acc) => {
                    const key: SelKey = `linkedin:${acc.id}`;
                    const on = selected.has(key);
                    return (
                      <button key={acc.id} onClick={() => toggleAccount("linkedin", acc.id)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}>
                        {on && <CheckCircle2 className="w-3.5 h-3.5" />} {acc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="glass rounded-xl p-5 space-y-4">
            <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><Send className="w-4 h-4 text-primary" /> {t("direto.conteudo")}</h3>

            {hasMetaAccountSelected && (
              <div>
                <Label className="text-xs mb-1.5 block">{t("direto.formato")}</Label>
                <div className="flex gap-2 flex-wrap">
                  {FORMATS.map((f) => {
                    const on = postFormat === f.value;
                    return (
                      <button
                        key={f.value}
                        onClick={() => setPostFormat(f.value)}
                        title={t(f.hint)}
                        className={`px-3 py-1.5 rounded-lg border text-xs transition ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:border-primary/50"}`}
                      >
                        {t(f.label)}
                      </button>
                    );
                  })}
                </div>
                {/* Só limitação real e documentada da API — nada inventado aqui. */}
                {postFormat === "story" && (
                  <p className="text-[11px] text-muted-foreground mt-2 flex items-start gap-1">
                    <Info className="w-3 h-3 mt-0.5 shrink-0" />
                    <span>
                      <Destacado texto={t("direto.storyAviso")} />
                    </span>
                  </p>
                )}
                {postFormat === "reel" && (
                  <p className="text-[11px] text-muted-foreground mt-2 flex items-start gap-1">
                    <Info className="w-3 h-3 mt-0.5 shrink-0" />
                    <span>{t("direto.reelAviso")}</span>
                  </p>
                )}
              </div>
            )}

            {hasYouTubeSelected && (
              <div>
                <Label className="text-xs">{t("direto.tituloYoutube")}</Label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("direto.tituloVideo")} className="text-sm bg-accent/20 border-border" />
              </div>
            )}

            <Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("direto.textoPlaceholder")} className="min-h-[100px] text-sm bg-accent/20 border-border" />

            <AiMediaToolbar
              content={message}
              onText={setMessage}
              onMedia={(url, kind) => setMediaItems((prev) => [...prev, { url, type: kind }])}
            />

            {hasYouTubeSelected && (
              <div>
                <Label className="text-xs">{t("direto.tags")}</Label>
                <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t("direto.tagsPlaceholder")} className="text-sm bg-accent/20 border-border" />
              </div>
            )}

            <div>
              <Label className="text-xs mb-1 block">{t("direto.midia")} {hasYouTubeSelected && t("direto.midiaYoutube")}</Label>

              {mediaItems.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2">
                  {mediaItems.map((item, i) => (
                    <div key={i} className="relative">
                      {item.type === "video" ? (
                        <video src={item.url} className="h-24 w-24 rounded-lg border border-border object-cover" muted />
                      ) : (
                        <img src={item.url} className="h-24 w-24 rounded-lg border border-border object-cover" />
                      )}
                      <button
                        onClick={() => setMediaItems((prev) => prev.filter((_, idx) => idx !== i))}
                        className="absolute -top-2 -right-2 p-1 rounded-full bg-background border border-border"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <Button variant="outline" size="sm" className="gap-2" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  {uploading ? t("comum.enviando") : mediaItems.length > 0 ? t("direto.enviarMais") : t("direto.enviarMidia")}
                </Button>
                <div className="flex items-center gap-2 max-w-md">
                  <div className="h-px flex-1 bg-border" /><span className="text-[11px] text-muted-foreground">{t("comum.ouPorLink")}</span><div className="h-px flex-1 bg-border" />
                </div>
                <div className="flex gap-2 max-w-md">
                  <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleImportLink()} placeholder={t("direto.linkPlaceholder")} className="text-sm bg-accent/20 border-border" />
                  <Button onClick={handleImportLink} disabled={importingLink || uploading} variant="outline" className="gap-2 shrink-0">
                    {importingLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    {t("comum.importar")}
                  </Button>
                </div>
              </div>

              <input ref={fileRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => { if (e.target.files?.length) handleFiles(e.target.files); e.target.value = ""; }} />
              {mediaItems.length > 1 && (
                <p className="text-[11px] text-muted-foreground mt-1.5">
                  {t("direto.variasMidias")}
                </p>
              )}
              {mediaItems.some((m) => m.type === "video") && hasLinkedInSelected && (
                <p className="text-[11px] text-amber-400 mt-1.5">{t("direto.linkedinSemVideo")}</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between max-w-xs mb-1">
                <Label className="text-xs flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {t("direto.agendar")}</Label>
                {scheduleAt && (
                  <button
                    type="button"
                    onClick={() => setScheduleAt("")}
                    className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                  >
                    <X className="w-3 h-3" /> Limpar
                  </button>
                )}
              </div>
              <Input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className="text-sm bg-accent/20 border-border max-w-xs min-h-[44px]" />
              {scheduleAt && (
                <p className="text-[11px] text-primary mt-1">{t("direto.agendarAviso")}</p>
              )}
            </div>

            <Button onClick={handlePublish} disabled={publishing || selected.size === 0} className="w-full gap-2 min-h-[46px]">
              {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : scheduleAt ? <Clock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              {publishing
                ? progress || (scheduleAt ? t("direto.agendando") : t("direto.publicando"))
                : scheduleAt
                  ? t("direto.agendarEm", { quantas: selected.size || "" })
                  : t("direto.publicarEm", { quantas: selected.size || "" })}
            </Button>
          </div>

          {results && (
            <div className="glass rounded-xl p-4 sm:p-5 space-y-2">
              <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><Info className="w-4 h-4 text-primary" /> {t("direto.resultado")}</h3>
              {results.map((r, i) => (
                <div key={i} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-border">
                  <span className="text-sm text-foreground">{r.label}</span>
                  <span className={`flex items-center gap-1.5 text-xs break-words ${r.ok ? "text-emerald-400" : "text-red-400"}`}>
                    {r.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <XCircle className="w-3.5 h-3.5 shrink-0" />} {r.detail}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
