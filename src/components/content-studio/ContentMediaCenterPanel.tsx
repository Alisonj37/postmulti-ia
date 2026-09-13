import { useEffect, useState } from "react";
import { CalendarClock, Copy, FileText, Loader2, Megaphone, Save, Sparkles, Webhook } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/apiClient";
import { generateRaw } from "@/services/aiService";
import type { WordPressSite } from "@/services/wordpressService";
import {
  parseWebStorySlides,
  type WebStorySlide,
} from "../../../cf-shared/webStory";

type StorySource = {
  post: { id: number; title: string; url: string; excerpt: string; bodyHtml: string };
  images: string[];
  fallbackSlides: WebStorySlide[];
};

type CalendarPost = { id: number; title: string; status: string; url: string; date: string };

async function responseJson(response: Response, fallback: string) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || (data.issues || []).join(" ") || fallback);
  return data;
}

export function ContentMediaCenterPanel({ sites, modelId }: { sites: WordPressSite[]; modelId: string }) {
  const [section, setSection] = useState<"story" | "calendar" | "media">("story");
  const [siteId, setSiteId] = useState("");
  const [postId, setPostId] = useState("");
  const [source, setSource] = useState<StorySource | null>(null);
  const [slides, setSlides] = useState<WebStorySlide[]>([]);
  const [storyTitle, setStoryTitle] = useState("");
  const [storyUrl, setStoryUrl] = useState("");
  const [storyBusy, setStoryBusy] = useState<"load" | "plan" | "publish" | null>(null);

  const [future, setFuture] = useState<CalendarPost[]>([]);
  const [drafts, setDrafts] = useState<CalendarPost[]>([]);
  const [schedulePostId, setSchedulePostId] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [calendarBusy, setCalendarBusy] = useState(false);

  const [mediaKit, setMediaKit] = useState("");
  const [mediaBusy, setMediaBusy] = useState<"generate" | "save" | null>(null);

  useEffect(() => {
    if (!siteId && sites[0]?.id) setSiteId(sites[0].id);
  }, [siteId, sites]);

  const loadSource = async () => {
    if (!siteId) return toast.error("Escolha o site.");
    if (!/^\d+$/.test(postId)) return toast.error("Informe o ID numérico do post.");
    setStoryBusy("load");
    try {
      const response = await apiFetch("/api/content-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "story_source", siteId, postId: Number(postId) }),
      });
      const data = await responseJson(response, "Não foi possível carregar o artigo.");
      setSource(data);
      setSlides(data.fallbackSlides || []);
      setStoryTitle(data.post.title);
      setStoryUrl("");
      setMediaKit("");
      toast.success("Artigo carregado com " + data.images.length + " imagem(ns) reutilizável(is).");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao carregar artigo.");
    } finally {
      setStoryBusy(null);
    }
  };

  const planStory = async () => {
    if (!source) return toast.error("Carregue o artigo primeiro.");
    setStoryBusy("plan");
    try {
      const articleText = source.post.bodyHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 10000);
      const prompt = [
        "Transforme o artigo em exatamente 10 slides de Google Web Story.",
        "Cada slide precisa de title (até 55 caracteres) e text (até 180 caracteres).",
        "O primeiro apresenta a promessa. Os seguintes explicam pontos concretos. O último convida a ler o artigo.",
        "Não invente fatos, números ou experiência. Responda somente com array JSON de objetos {title,text}.",
        "TÍTULO: " + source.post.title,
        "ARTIGO: " + articleText,
      ].join("\n");
      const generated = await generateRaw(prompt, modelId, 1800);
      const planned = parseWebStorySlides(generated.content, source.post.title);
      if (planned.length < 8) throw new Error("A IA não devolveu os oito slides mínimos.");
      setSlides(planned);
      toast.success(planned.length + " slides planejados.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao planejar a Web Story.");
    } finally {
      setStoryBusy(null);
    }
  };

  const publishStory = async () => {
    if (!source || slides.length < 8) return toast.error("A Web Story precisa de ao menos oito slides.");
    setStoryBusy("publish");
    try {
      const response = await apiFetch("/api/content-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "publish_story",
          siteId,
          postId: source.post.id,
          title: storyTitle,
          slides,
          posterUrl: source.images[0],
          addBacklink: true,
        }),
      });
      const data = await responseJson(response, "Não foi possível publicar a Web Story.");
      setStoryUrl(data.record.url);
      if (data.warning) toast.warning(data.warning, { duration: 10000 });
      else toast.success("Web Story AMP publicada e vinculada ao artigo.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao publicar Web Story.");
    } finally {
      setStoryBusy(null);
    }
  };

  const loadCalendar = async () => {
    if (!siteId) return toast.error("Escolha o site.");
    setCalendarBusy(true);
    try {
      const response = await apiFetch("/api/content-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "calendar", siteId }),
      });
      const data = await responseJson(response, "Não foi possível carregar o calendário.");
      setFuture(data.future || []);
      setDrafts([...(data.drafts || []), ...(data.pending || [])]);
      toast.success((data.future?.length || 0) + " publicação(ões) agendada(s).");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha no calendário.");
    } finally {
      setCalendarBusy(false);
    }
  };

  const schedule = async () => {
    if (!schedulePostId || !scheduleAt) return toast.error("Escolha o rascunho e a data.");
    setCalendarBusy(true);
    try {
      const response = await apiFetch("/api/content-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "schedule", siteId, postId: Number(schedulePostId), date: new Date(scheduleAt).toISOString() }),
      });
      await responseJson(response, "Não foi possível agendar o post.");
      toast.success("Post agendado no WordPress.");
      setSchedulePostId("");
      await loadCalendar();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao agendar.");
    } finally {
      setCalendarBusy(false);
    }
  };

  const unschedule = async (id: number) => {
    setCalendarBusy(true);
    try {
      const response = await apiFetch("/api/content-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unschedule", siteId, postId: id }),
      });
      await responseJson(response, "Não foi possível voltar o post para rascunho.");
      toast.success("Agendamento removido; o post voltou para rascunho.");
      await loadCalendar();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao remover agendamento.");
    } finally {
      setCalendarBusy(false);
    }
  };

  const generateMediaKit = async () => {
    if (!source) return toast.error("Carregue um artigo na aba Web Stories primeiro.");
    setMediaBusy("generate");
    try {
      const articleText = source.post.bodyHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 12000);
      const prompt = [
        "Crie um Media Center completo em português para divulgar o artigo abaixo.",
        "Entregue em Markdown, com estas seções:",
        "1. Ângulos e oportunidades editoriais (5)",
        "2. Press release conciso com título, subtítulo, lead, corpo e boilerplate",
        "3. Pitch de e-mail para imprensa",
        "4. Posts para LinkedIn, Instagram, Facebook e X",
        "5. Perguntas e respostas para porta-voz",
        "Não invente números, clientes, pesquisas, prêmios ou citações. Use somente os fatos do artigo.",
        "TÍTULO: " + source.post.title,
        "URL: " + source.post.url,
        "ARTIGO: " + articleText,
      ].join("\n");
      const generated = await generateRaw(prompt, modelId, 5000);
      setMediaKit(generated.content.trim());
      toast.success("Kit de mídia gerado para revisão.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao gerar kit de mídia.");
    } finally {
      setMediaBusy(null);
    }
  };

  const saveMediaKit = async () => {
    if (!source || mediaKit.length < 100) return;
    setMediaBusy("save");
    try {
      const response = await apiFetch("/api/content-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_media_kit", siteId, postId: source.post.id, content: mediaKit }),
      });
      await responseJson(response, "Não foi possível salvar o kit.");
      toast.success("Kit de mídia salvo no Content Studio.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao salvar kit.");
    } finally {
      setMediaBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card/40 p-4 space-y-4">
      <div>
        <h3 className="text-sm font-semibold flex items-center gap-2"><Webhook className="w-4 h-4 text-primary" /> Web Stories, calendário e Media Center</h3>
        <p className="text-xs text-muted-foreground mt-1">Reaproveite artigos em histórias AMP, organize rascunhos/agendamentos e produza ativos de imprensa e redes sociais.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={section === "story" ? "default" : "outline"} onClick={() => setSection("story")}><Webhook className="w-3.5 h-3.5 mr-1.5" /> Web Stories</Button>
        <Button size="sm" variant={section === "calendar" ? "default" : "outline"} onClick={() => setSection("calendar")}><CalendarClock className="w-3.5 h-3.5 mr-1.5" /> Calendário</Button>
        <Button size="sm" variant={section === "media" ? "default" : "outline"} onClick={() => setSection("media")}><Megaphone className="w-3.5 h-3.5 mr-1.5" /> Media Center</Button>
      </div>

      <div>
        <Label className="text-xs">Site WordPress</Label>
        <Select value={siteId} onValueChange={(value) => { setSiteId(value); setSource(null); setFuture([]); setDrafts([]); }}>
          <SelectTrigger><SelectValue placeholder="Escolha o site" /></SelectTrigger>
          <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {section === "story" && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
            <div><Label className="text-xs">ID do artigo de origem</Label><Input value={postId} onChange={(event) => { setPostId(event.target.value); setSource(null); }} placeholder="123" inputMode="numeric" /></div>
            <Button size="sm" onClick={() => void loadSource()} disabled={storyBusy !== null || !siteId}>{storyBusy === "load" ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <FileText className="w-4 h-4 mr-1.5" />} Carregar artigo</Button>
          </div>
          {source && (
            <>
              <div><Label className="text-xs">Título da Web Story</Label><Input value={storyTitle} onChange={(event) => setStoryTitle(event.target.value)} /></div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void planStory()} disabled={storyBusy !== null}><Sparkles className="w-4 h-4 mr-1.5" /> Planejar 10 slides com IA</Button>
                <Button size="sm" onClick={() => void publishStory()} disabled={storyBusy !== null || slides.length < 8}>{storyBusy === "publish" ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Webhook className="w-4 h-4 mr-1.5" />} Publicar Web Story AMP</Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {slides.map((slide, index) => (
                  <div key={slide.id} className="rounded-lg border border-border p-3 text-xs">
                    <p className="text-primary">Slide {index + 1}</p>
                    <Input className="mt-2" value={slide.title} onChange={(event) => setSlides((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item))} />
                    <Textarea rows={3} className="mt-2" value={slide.text} onChange={(event) => setSlides((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, text: event.target.value } : item))} />
                  </div>
                ))}
              </div>
              {storyUrl && <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">Publicada: <a href={storyUrl} target="_blank" rel="noreferrer" className="text-primary">{storyUrl}</a></div>}
            </>
          )}
        </div>
      )}

      {section === "calendar" && (
        <div className="space-y-3">
          <Button size="sm" variant="outline" onClick={() => void loadCalendar()} disabled={calendarBusy || !siteId}>{calendarBusy ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <CalendarClock className="w-4 h-4 mr-1.5" />} Atualizar calendário</Button>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_220px_auto] gap-2 items-end">
            <div><Label className="text-xs">Rascunho</Label><Select value={schedulePostId} onValueChange={setSchedulePostId}><SelectTrigger><SelectValue placeholder="Escolha um rascunho" /></SelectTrigger><SelectContent>{drafts.map((post) => <SelectItem key={post.id} value={String(post.id)}>#{post.id} · {post.title}</SelectItem>)}</SelectContent></Select></div>
            <div><Label className="text-xs">Data e hora</Label><Input type="datetime-local" value={scheduleAt} onChange={(event) => setScheduleAt(event.target.value)} /></div>
            <Button size="sm" onClick={() => void schedule()} disabled={calendarBusy || !schedulePostId || !scheduleAt}>Agendar</Button>
          </div>
          {future.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum post agendado carregado.</p> : future.map((post) => (
            <div key={post.id} className="rounded-lg border border-border p-3 flex items-center justify-between gap-2 text-xs">
              <span><span className="font-medium">{post.title}</span><span className="block text-muted-foreground">{new Date(post.date).toLocaleString("pt-BR")}</span></span>
              <Button size="sm" variant="outline" disabled={calendarBusy} onClick={() => void unschedule(post.id)}>Voltar a rascunho</Button>
            </div>
          ))}
        </div>
      )}

      {section === "media" && (
        <div className="space-y-3">
          {!source && <p className="text-xs text-amber-500">Carregue um artigo na aba Web Stories para fundamentar o Media Center.</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void generateMediaKit()} disabled={mediaBusy !== null || !source}>{mediaBusy === "generate" ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Sparkles className="w-4 h-4 mr-1.5" />} Gerar kit completo</Button>
            <Button size="sm" onClick={() => void saveMediaKit()} disabled={mediaBusy !== null || mediaKit.length < 100}><Save className="w-4 h-4 mr-1.5" /> Salvar kit</Button>
            <Button size="sm" variant="outline" disabled={!mediaKit} onClick={() => { void navigator.clipboard.writeText(mediaKit); toast.success("Kit copiado."); }}><Copy className="w-4 h-4 mr-1.5" /> Copiar</Button>
          </div>
          <Textarea rows={18} value={mediaKit} onChange={(event) => setMediaKit(event.target.value)} placeholder="Ângulos editoriais, press release, pitch, posts sociais e Q&A aparecerão aqui." />
        </div>
      )}
    </div>
  );
}
