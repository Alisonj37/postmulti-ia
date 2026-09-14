import { useMemo, useState } from "react";
import { BookOpenCheck, Loader2, RefreshCcw, RotateCcw, Save, ScanSearch, Video } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/apiClient";
import { generateRaw } from "@/services/aiService";
import type { WordPressSite } from "@/services/wordpressService";
import { evaluateContentQuality } from "../../../cf-shared/contentQuality";
import {
  buildRewritePrompt,
  parseArticleRevision,
  type ArticleRevisionDraft,
} from "../../../cf-shared/articleRevision";

type LoadedPost = {
  id: number;
  title: string;
  url: string;
  status: string;
  excerpt: string;
  bodyHtml: string;
  seo: { metaTitle?: string; metaDescription?: string; focusKeyword?: string; canonicalUrl?: string };
};

type RevisionSummary = { id: string; reason: string; createdAt: string };

type YouTubeSource = {
  videoId: string;
  videoUrl: string;
  title: string;
  author?: string | null;
  thumbnailUrl?: string | null;
  transcript: string;
  captionLanguage?: string | null;
  captionError?: string | null;
};

async function responseJson(response: Response, fallback: string) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || fallback) as Error & { data?: unknown };
    error.data = data;
    throw error;
  }
  return data;
}

export function ContentAdvancedAuthoringPanel({
  sites,
  modelId,
  onUseYouTubeSource,
}: {
  sites: WordPressSite[];
  modelId: string;
  onUseYouTubeSource: (source: { title: string; sourceMaterial: string; videoUrl: string }) => void;
}) {
  const [section, setSection] = useState<"youtube" | "editor">("youtube");
  const [siteId, setSiteId] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [youtube, setYoutube] = useState<YouTubeSource | null>(null);
  const [transcript, setTranscript] = useState("");
  const [youtubeBusy, setYoutubeBusy] = useState(false);

  const [postId, setPostId] = useState("");
  const [loaded, setLoaded] = useState<LoadedPost | null>(null);
  const [revisions, setRevisions] = useState<RevisionSummary[]>([]);
  const [draft, setDraft] = useState<ArticleRevisionDraft>({ title: "", excerpt: "", bodyHtml: "" });
  const [instruction, setInstruction] = useState("Atualize a estrutura, aprofunde respostas diretas e remova trechos repetitivos.");
  const [saveMode, setSaveMode] = useState<"draft_copy" | "replace">("draft_copy");
  const [editorBusy, setEditorBusy] = useState<"load" | "rewrite" | "save" | "rollback" | null>(null);

  const quality = useMemo(() => evaluateContentQuality({
    mode: "article",
    experience: "research",
    title: draft.title,
    metaTitle: draft.metaTitle,
    metaDescription: draft.metaDescription,
    focusKeyword: draft.focusKeyword,
    bodyHtml: draft.bodyHtml,
    sourceMaterial: loaded?.bodyHtml || "",
  }), [draft, loaded]);

  const extractYoutube = async () => {
    if (!youtubeUrl.trim()) return toast.error("Cole a URL do vídeo do YouTube.");
    setYoutubeBusy(true);
    try {
      const response = await apiFetch("/api/youtube-article-source", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: youtubeUrl, preferredLanguage: "pt" }),
      });
      const data = await responseJson(response, "Não foi possível ler o vídeo.");
      setYoutube(data);
      setTranscript(data.transcript || "");
      if (data.transcript) toast.success("Metadados e legendas carregados.");
      else toast.warning(data.captionError || "Cole a transcrição manualmente.", { duration: 10000 });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao importar o vídeo.");
    } finally {
      setYoutubeBusy(false);
    }
  };

  const useYoutube = () => {
    if (!youtube) return;
    if (transcript.trim().length < 80) return toast.error("A transcrição precisa ter conteúdo suficiente para fundamentar o artigo.");
    const sourceMaterial = [
      "Fonte: vídeo do YouTube",
      "Título: " + youtube.title,
      youtube.author ? "Canal: " + youtube.author : "",
      "URL: " + youtube.videoUrl,
      "TRANSCRIÇÃO:",
      transcript.trim().slice(0, 60000),
    ].filter(Boolean).join("\n");
    onUseYouTubeSource({ title: youtube.title, sourceMaterial, videoUrl: youtube.videoUrl });
    toast.success("Vídeo enviado ao gerador principal. Revise o tema e clique em Gerar artigo.");
  };

  const loadPost = async () => {
    if (!siteId) return toast.error("Escolha o site.");
    if (!/^\d+$/.test(postId)) return toast.error("Informe o ID numérico do post.");
    setEditorBusy("load");
    try {
      const response = await apiFetch("/api/wp-content-editor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "load", siteId, postId: Number(postId) }),
      });
      const data = await responseJson(response, "Não foi possível carregar o post.");
      setLoaded(data.post);
      setRevisions(data.revisions || []);
      setDraft({
        title: data.post.title,
        excerpt: data.post.excerpt || "",
        bodyHtml: data.post.bodyHtml || "",
        metaTitle: data.post.seo?.metaTitle || data.post.title,
        metaDescription: data.post.seo?.metaDescription || "",
        focusKeyword: data.post.seo?.focusKeyword || "",
        canonicalUrl: data.post.seo?.canonicalUrl || data.post.url,
      });
      toast.success("Post carregado no editor com " + (data.revisions?.length || 0) + " ponto(s) de rollback.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao carregar post.");
    } finally {
      setEditorBusy(null);
    }
  };

  const rewrite = async () => {
    if (!loaded) return;
    setEditorBusy("rewrite");
    try {
      const generated = await generateRaw(buildRewritePrompt(draft, instruction), modelId, 7000);
      const parsed = parseArticleRevision(generated.content, draft);
      if (!parsed.bodyHtml || parsed.bodyHtml.length < 200) throw new Error("A reescrita voltou incompleta.");
      setDraft(parsed);
      toast.success("Reescrita pronta no editor. Revise antes de salvar.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha na reescrita.");
    } finally {
      setEditorBusy(null);
    }
  };

  const save = async () => {
    if (!loaded) return;
    if (quality.blockers.length) return toast.error("Corrija os bloqueios de qualidade antes de salvar.");
    if (saveMode === "replace" && !window.confirm("Substituir o conteúdo atual do post? Um ponto de rollback será criado antes da alteração.")) return;
    setEditorBusy("save");
    try {
      const response = await apiFetch("/api/wp-content-editor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          siteId,
          postId: loaded.id,
          saveMode,
          reason: instruction,
          title: draft.title,
          excerpt: draft.excerpt,
          bodyHtml: draft.bodyHtml,
          metaTitle: draft.metaTitle,
          metaDescription: draft.metaDescription,
          focusKeyword: draft.focusKeyword,
          canonicalUrl: draft.canonicalUrl,
          sourceMaterial: loaded.bodyHtml,
        }),
      });
      const data = await responseJson(response, "Não foi possível salvar a revisão.");
      toast.success(saveMode === "draft_copy" ? "Cópia de revisão criada como rascunho, sem mexer no post original." : "Post atualizado com ponto de rollback criado.");
      if (data.action === "replace") await loadPost();
    } catch (error) {
      const data = (error as Error & { data?: { quality?: { blockers?: string[] } } }).data;
      if (data?.quality?.blockers?.length) toast.error(data.quality.blockers.join(" "), { duration: 12000 });
      else toast.error(error instanceof Error ? error.message : "Falha ao salvar.");
    } finally {
      setEditorBusy(null);
    }
  };

  const rollback = async (revision: RevisionSummary) => {
    if (!loaded || !window.confirm("Restaurar esta versão? O conteúdo atual do post será substituído.")) return;
    setEditorBusy("rollback");
    try {
      const response = await apiFetch("/api/wp-content-editor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rollback", siteId, revisionId: revision.id }),
      });
      await responseJson(response, "Não foi possível restaurar a revisão.");
      toast.success("Versão anterior restaurada no WordPress.");
      await loadPost();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no rollback.");
    } finally {
      setEditorBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold flex items-center gap-2"><BookOpenCheck className="w-4 h-4 text-primary" /> Escritor avançado e atualização de conteúdo</h3>
        <p className="text-xs text-muted-foreground mt-1">Transforme vídeos em fontes de artigo ou carregue um post real para editar, reescrever, criar rascunho de staging e restaurar versões.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={section === "youtube" ? "default" : "outline"} onClick={() => setSection("youtube")} className="gap-1.5"><Video className="w-3.5 h-3.5" /> YouTube → Artigo</Button>
        <Button size="sm" variant={section === "editor" ? "default" : "outline"} onClick={() => setSection("editor")} className="gap-1.5"><RefreshCcw className="w-3.5 h-3.5" /> Editor/Reescrita</Button>
      </div>

      {section === "youtube" && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
            <div><Label className="text-xs">URL do vídeo</Label><Input value={youtubeUrl} onChange={(event) => { setYoutubeUrl(event.target.value); setYoutube(null); }} placeholder="https://www.youtube.com/watch?v=..." /></div>
            <Button size="sm" onClick={() => void extractYoutube()} disabled={youtubeBusy} className="gap-1.5">
              {youtubeBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />} Importar vídeo
            </Button>
          </div>
          {youtube && (
            <div className="space-y-3">
              <div className="rounded-lg border border-border p-3 flex gap-3 text-xs">
                {youtube.thumbnailUrl && <img src={youtube.thumbnailUrl} alt="" className="w-28 aspect-video object-cover rounded" />}
                <div><p className="font-medium">{youtube.title}</p><p className="text-muted-foreground mt-1">{youtube.author || "Canal não identificado"}{youtube.captionLanguage ? " · legendas " + youtube.captionLanguage : ""}</p></div>
              </div>
              <div><Label className="text-xs">Transcrição/fonte factual</Label><Textarea rows={9} value={transcript} onChange={(event) => setTranscript(event.target.value)} placeholder="Quando as legendas não estiverem disponíveis, cole aqui a transcrição ou suas anotações." /></div>
              {youtube.captionError && !youtube.transcript && <p className="text-xs text-amber-500">{youtube.captionError}</p>}
              <Button size="sm" onClick={useYoutube} className="gap-1.5"><Video className="w-4 h-4" /> Usar no gerador de artigo</Button>
            </div>
          )}
        </div>
      )}

      {section === "editor" && (
        <div className="space-y-3">
          <div>
            <Label className="text-xs">Site WordPress</Label>
            <Select value={siteId} onValueChange={(value) => { setSiteId(value); setLoaded(null); }}>
              <SelectTrigger><SelectValue placeholder="Escolha o site" /></SelectTrigger>
              <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
            <div><Label className="text-xs">ID do post</Label><Input value={postId} onChange={(event) => { setPostId(event.target.value); setLoaded(null); }} placeholder="123" inputMode="numeric" /></div>
            <Button size="sm" onClick={() => void loadPost()} disabled={editorBusy !== null || !siteId} className="gap-1.5">
              {editorBusy === "load" ? <Loader2 className="w-4 h-4 animate-spin" /> : <ScanSearch className="w-4 h-4" />} Carregar post
            </Button>
          </div>

          {loaded && (
            <div className="space-y-3">
              <div className="rounded-lg border border-border p-3 text-xs flex justify-between gap-2"><span><span className="font-medium">{loaded.title}</span><span className="block text-muted-foreground">Post #{loaded.id} · {loaded.status}</span></span><a href={loaded.url} target="_blank" rel="noreferrer" className="text-primary">Abrir</a></div>
              <div><Label className="text-xs">Instrução de reescrita</Label><Textarea rows={3} value={instruction} onChange={(event) => setInstruction(event.target.value)} /></div>
              <Button size="sm" variant="outline" onClick={() => void rewrite()} disabled={editorBusy !== null} className="gap-1.5">
                {editorBusy === "rewrite" ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCcw className="w-4 h-4" />} Reescrever com IA
              </Button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="sm:col-span-2"><Label className="text-xs">Título</Label><Input value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /></div>
                <div><Label className="text-xs">Meta title</Label><Input value={draft.metaTitle || ""} onChange={(event) => setDraft((current) => ({ ...current, metaTitle: event.target.value }))} /></div>
                <div><Label className="text-xs">Palavra-chave</Label><Input value={draft.focusKeyword || ""} onChange={(event) => setDraft((current) => ({ ...current, focusKeyword: event.target.value }))} /></div>
                <div className="sm:col-span-2"><Label className="text-xs">Meta description</Label><Input value={draft.metaDescription || ""} onChange={(event) => setDraft((current) => ({ ...current, metaDescription: event.target.value }))} /></div>
                <div className="sm:col-span-2"><Label className="text-xs">URL canonical</Label><Input value={draft.canonicalUrl || ""} onChange={(event) => setDraft((current) => ({ ...current, canonicalUrl: event.target.value }))} placeholder={loaded.url} /></div>
                <div className="sm:col-span-2"><Label className="text-xs">Resumo</Label><Textarea rows={2} value={draft.excerpt} onChange={(event) => setDraft((current) => ({ ...current, excerpt: event.target.value }))} /></div>
                <div className="sm:col-span-2"><Label className="text-xs">HTML do artigo</Label><Textarea rows={16} value={draft.bodyHtml} onChange={(event) => setDraft((current) => ({ ...current, bodyHtml: event.target.value }))} className="font-mono text-xs" /></div>
              </div>

              <div className={"rounded-lg border p-3 text-xs " + (quality.blockers.length ? "border-destructive/40 bg-destructive/5" : "border-emerald-500/30 bg-emerald-500/5")}>
                <p className="font-medium">Qualidade {quality.score}/100 · {quality.metrics.words} palavras · {quality.blockers.length} bloqueio(s) · {quality.warnings.length} aviso(s)</p>
                {[...quality.blockers, ...quality.warnings].slice(0, 4).map((message) => <p key={message} className="mt-1 text-muted-foreground">• {message}</p>)}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
                <div>
                  <Label className="text-xs">Destino seguro</Label>
                  <Select value={saveMode} onValueChange={(value) => setSaveMode(value as "draft_copy" | "replace")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="draft_copy">Criar cópia em rascunho (staging)</SelectItem><SelectItem value="replace">Substituir post e criar rollback</SelectItem></SelectContent>
                  </Select>
                </div>
                <Button size="sm" onClick={() => void save()} disabled={editorBusy !== null || quality.blockers.length > 0} className="gap-1.5">
                  {editorBusy === "save" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar revisão
                </Button>
              </div>

              {revisions.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium">Pontos de rollback</p>
                  {revisions.map((revision) => (
                    <div key={revision.id} className="rounded-lg border border-border p-2.5 flex items-center justify-between gap-2 text-xs">
                      <span><span className="font-medium">{new Date(revision.createdAt).toLocaleString("pt-BR")}</span><span className="block text-muted-foreground">{revision.reason}</span></span>
                      <Button size="sm" variant="outline" disabled={editorBusy !== null} onClick={() => void rollback(revision)} className="gap-1.5"><RotateCcw className="w-3.5 h-3.5" /> Restaurar</Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
