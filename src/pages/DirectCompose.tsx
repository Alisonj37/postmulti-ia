import { useEffect, useState, useRef } from "react";
import { useLocation } from "react-router-dom";
import { Layers, Facebook, Instagram, Youtube, Linkedin, Loader2, Send, Clock, Upload, Link2, X, Info, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { fetchMetaAccounts, publishToMeta, type MetaAccount, type PostFormat } from "@/services/metaService";
import { fetchYouTubeAccounts, publishToYouTube, type YouTubeAccount } from "@/services/youtubeService";
import { fetchLinkedInAccounts, publishToLinkedIn, type LinkedInAccount } from "@/services/linkedinService";
import { uploadMedia, getCloudinaryConfig, toDirectUrl } from "@/services/cloudinaryService";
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

const FORMATS: { value: PostFormat; label: string; hint: string }[] = [
  { value: "feed", label: "Feed", hint: "Post normal no feed (foto, vídeo ou carrossel)." },
  { value: "reel", label: "Reel/Vídeo", hint: "Vídeo vertical. No Instagram já sai como Reel." },
  { value: "story", label: "Story", hint: "Story de 24h. Exige mídia e publica na hora." },
];

export default function DirectCompose() {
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
  useEffect(() => {
    const state = location.state as { scrapedContent?: string } | null;
    if (state?.scrapedContent) setMessage(state.scrapedContent);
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

  const handleFile = async (file: File) => {
    const cfg = await getCloudinaryConfig();
    if (!cfg) {
      toast.error("Configure o Cloudinary (Cloud name + Upload preset) em Configurações para enviar mídia.");
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      const type: "image" | "video" = uploaded.resourceType === "video" ? "video" : "image";
      setMediaItems((prev) => [...prev, { url: uploaded.originalUrl, type }]);
      rememberMedia([{ url: uploaded.originalUrl, title: message.split("\n")[0]?.slice(0, 80), source: "upload" }]);
      toast.success("Mídia enviada!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar mídia");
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
      toast.error("Cole o link da mídia");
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
      toast.error("Selecione ao menos uma conta");
      return;
    }
    // Vários itens podem estar na fila; o YouTube só publica um vídeo por
    // vez, então usa o primeiro que encontrar entre eles.
    const videoItem = mediaItems.find((m) => m.type === "video");
    const imageItems = mediaItems.filter(
      (item): item is { url: string; type: "image" } => item.type === "image",
    );
    if (hasYouTubeSelected && !videoItem) {
      toast.error("O YouTube exige um vídeo — envie ou importe um antes de publicar.");
      return;
    }
    if (hasYouTubeSelected && !title.trim()) {
      toast.error("Informe um título para o YouTube");
      return;
    }
    if (!message.trim() && mediaItems.length === 0) {
      toast.error("Escreva um texto ou anexe uma mídia");
      return;
    }
    // Limitações reais das APIs, checadas antes de gastar uma chamada — e
    // sem "consertar" nada por conta própria: nada de virar post de feed,
    // nada de publicar agora quando o usuário pediu agendamento.
    const hasMetaSelected = [...selected].some((k) => k.startsWith("meta:"));
    if (postFormat === "story" && hasMetaSelected) {
      if (mediaItems.length === 0) {
        toast.error("Story precisa de uma imagem ou vídeo — não existe Story só de texto.");
        return;
      }
      if (scheduleAt) {
        toast.error(
          "A API oficial da Meta não agenda Stories (nem Facebook nem Instagram). Publique agora, ou use a página Compor (Zernio), que mantém o agendamento na fila dela.",
          { duration: 12000 },
        );
        return;
      }
    }

    setPublishing(true);
    setResults(null);
    const rows: ResultRow[] = [];
    const keys = [...selected];

    for (let i = 0; i < keys.length; i++) {
      const [platform, id] = keys[i].split(":") as [Platform, string];

      if (platform === "meta") {
        const acc = metaAccounts.find((a) => a.id === id);
        if (!acc) continue;
        setProgress(`Publicando em ${acc.label} (${i + 1}/${keys.length})...`);
        const targets = [...(metaTargets[id] || new Set(["facebook"]))];
        try {
          const r = await publishToMeta({
            accountId: id,
            message,
            mediaUrls: mediaItems.length > 0 ? mediaItems : undefined,
            targets,
            postType: postFormat,
            scheduledAt: scheduleAt || undefined,
          });
          const formatLabel = postFormat === "story" ? "Story" : postFormat === "reel" ? "Reel" : "Feed";
          targets.forEach((t) => {
            const label = `${acc.label} (${t === "facebook" ? "Facebook" : "Instagram"} · ${formatLabel})`;
            if (r.results?.[t]) rows.push({ label, ok: true, detail: "Publicado" });
            else rows.push({ label, ok: false, detail: r.errors?.[t] || "Erro desconhecido" });
          });
        } catch (err) {
          rows.push({ label: acc.label, ok: false, detail: err instanceof Error ? err.message : "Erro desconhecido" });
        }
      } else if (platform === "youtube") {
        const acc = youtubeAccounts.find((a) => a.id === id);
        if (!acc) continue;
        setProgress(`Enviando ao YouTube: ${acc.label} (${i + 1}/${keys.length})...`);
        try {
          const r = await publishToYouTube({
            accountId: id,
            videoUrl: videoItem!.url,
            title: title.trim(),
            description: message,
            tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
            scheduledAt: scheduleAt || undefined,
          });
          rows.push({ label: acc.label, ok: r.ok, detail: r.ok ? "Publicado" : r.error || "Erro desconhecido" });
        } catch (err) {
          rows.push({ label: acc.label, ok: false, detail: err instanceof Error ? err.message : "Erro desconhecido" });
        }
      } else {
        const acc = linkedinAccounts.find((a) => a.id === id);
        if (!acc) continue;
        setProgress(`Publicando no LinkedIn: ${acc.label} (${i + 1}/${keys.length})...`);
        try {
          const r = await publishToLinkedIn({
            accountId: id,
            message,
            mediaUrls: imageItems.length > 0 ? imageItems : undefined,
          });
          rows.push({ label: acc.label, ok: r.ok, detail: r.ok ? "Publicado" : r.error || "Erro desconhecido" });
        } catch (err) {
          rows.push({ label: acc.label, ok: false, detail: err instanceof Error ? err.message : "Erro desconhecido" });
        }
      }
    }

    setResults(rows);
    setProgress("");
    setPublishing(false);
    const failCount = rows.filter((r) => !r.ok).length;
    if (failCount === 0) toast.success("Publicado em todas as contas selecionadas! 🚀");
    else if (failCount === rows.length) toast.error("Falhou em todas as contas — veja os detalhes abaixo.");
    else toast.warning(`Publicado com ${failCount} falha(s) — veja os detalhes abaixo.`);
  };

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Layers className="w-6 h-6 text-primary" />
          Publicar Direto (várias contas)
        </h1>
        <p className="text-muted-foreground text-sm">
          Escreva uma vez e publique em várias contas do Meta, YouTube e LinkedIn ao mesmo tempo — usando as conexões diretas (sem o Zernio).
        </p>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Carregando contas...</p>
      ) : !hasAnyAccount ? (
        <div className="glass rounded-xl p-4 border border-amber-500/30">
          <p className="text-sm text-amber-400">
            ⚠️ Nenhuma conta direta conectada ainda. Cadastre pelo menos uma em <strong>Meta Business Direto</strong>, <strong>YouTube Direto</strong> ou <strong>LinkedIn Direto</strong> antes de usar esta página.
          </p>
        </div>
      ) : (
        <>
          <div className="glass rounded-xl p-5 space-y-4">
            <h3 className="text-lg font-semibold text-foreground">Contas</h3>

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
            <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><Send className="w-4 h-4 text-primary" /> Conteúdo</h3>

            {hasMetaAccountSelected && (
              <div>
                <Label className="text-xs mb-1.5 block">Formato da publicação (Facebook/Instagram)</Label>
                <div className="flex gap-2 flex-wrap">
                  {FORMATS.map((f) => {
                    const on = postFormat === f.value;
                    return (
                      <button
                        key={f.value}
                        onClick={() => setPostFormat(f.value)}
                        title={f.hint}
                        className={`px-3 py-1.5 rounded-lg border text-xs transition ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:border-primary/50"}`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
                {/* Só limitação real e documentada da API — nada inventado aqui. */}
                {postFormat === "story" && (
                  <p className="text-[11px] text-muted-foreground mt-2 flex items-start gap-1">
                    <Info className="w-3 h-3 mt-0.5 shrink-0" />
                    <span>
                      Story exige imagem ou vídeo (9:16 recomendado; vídeo até 60s no Instagram e 120s no Facebook) e é publicado na hora — a API oficial da Meta
                      não agenda Stories. Para agendar um Story, use a página <strong>Compor</strong>, que publica pelo Zernio. Cada mídia anexada vira um card.
                    </span>
                  </p>
                )}
                {postFormat === "reel" && (
                  <p className="text-[11px] text-muted-foreground mt-2 flex items-start gap-1">
                    <Info className="w-3 h-3 mt-0.5 shrink-0" />
                    <span>No Instagram, vídeo já é publicado como Reel. No Facebook, sai como vídeo da Página.</span>
                  </p>
                )}
              </div>
            )}

            {hasYouTubeSelected && (
              <div>
                <Label className="text-xs">Título (usado no YouTube) *</Label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título do vídeo" className="text-sm bg-accent/20 border-border" />
              </div>
            )}

            <Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Texto/legenda (usado no Facebook, Instagram, LinkedIn e como descrição do YouTube)..." className="min-h-[100px] text-sm bg-accent/20 border-border" />

            <AiMediaToolbar
              content={message}
              onText={setMessage}
              onMedia={(url, kind) => setMediaItems((prev) => [...prev, { url, type: kind }])}
            />

            {hasYouTubeSelected && (
              <div>
                <Label className="text-xs">Tags do YouTube (separadas por vírgula, opcional)</Label>
                <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="marketing, dicas, ia" className="text-sm bg-accent/20 border-border" />
              </div>
            )}

            <div>
              <Label className="text-xs mb-1 block">Mídia {hasYouTubeSelected && "(vídeo obrigatório para o YouTube)"}</Label>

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
                  {uploading ? "Enviando..." : mediaItems.length > 0 ? "Enviar mais mídia" : "Enviar imagens ou vídeo"}
                </Button>
                <div className="flex items-center gap-2 max-w-md">
                  <div className="h-px flex-1 bg-border" /><span className="text-[11px] text-muted-foreground">ou por link</span><div className="h-px flex-1 bg-border" />
                </div>
                <div className="flex gap-2 max-w-md">
                  <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleImportLink()} placeholder="Link direto ou do Google Drive" className="text-sm bg-accent/20 border-border" />
                  <Button onClick={handleImportLink} disabled={importingLink || uploading} variant="outline" className="gap-2 shrink-0">
                    {importingLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    Importar
                  </Button>
                </div>
              </div>

              <input ref={fileRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => { if (e.target.files?.length) handleFiles(e.target.files); e.target.value = ""; }} />
              {mediaItems.length > 1 && (
                <p className="text-[11px] text-muted-foreground mt-1.5">
                  Várias mídias: Instagram publica como carrossel, Facebook como post de várias fotos (só
                  imagens — não misture com vídeo), LinkedIn como post de várias imagens.
                </p>
              )}
              {mediaItems.some((m) => m.type === "video") && hasLinkedInSelected && (
                <p className="text-[11px] text-amber-400 mt-1.5">O LinkedIn ainda não publica vídeo por aqui — as contas do LinkedIn selecionadas vão receber só as imagens (se houver) e o texto.</p>
              )}
            </div>

            <div>
              <Label className="text-xs mb-1 flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> Agendar (opcional)</Label>
              <Input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className="text-sm bg-accent/20 border-border max-w-xs" />
              {scheduleAt && (
                <p className="text-[11px] text-muted-foreground mt-1">Vale para Facebook e YouTube (agendamento nativo). Instagram e LinkedIn não têm agendamento pela API — publicam na hora.</p>
              )}
            </div>

            <Button onClick={handlePublish} disabled={publishing || selected.size === 0} className="w-full gap-2">
              {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {publishing ? progress || "Publicando..." : `Publicar em ${selected.size || ""} conta(s)`}
            </Button>
          </div>

          {results && (
            <div className="glass rounded-xl p-5 space-y-2">
              <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><Info className="w-4 h-4 text-primary" /> Resultado</h3>
              {results.map((r, i) => (
                <div key={i} className="flex items-center justify-between p-2.5 rounded-lg border border-border">
                  <span className="text-sm text-foreground">{r.label}</span>
                  <span className={`flex items-center gap-1.5 text-xs ${r.ok ? "text-emerald-400" : "text-red-400"}`}>
                    {r.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />} {r.detail}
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
