import { useMemo, useState } from "react";
import { Headphones, ImagePlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  articleH2Headings,
  articleNarrationChunks,
  bodyImagePrompt,
  injectAudioPlaylist,
  injectBodyImages,
  type BodyImageInsertion,
} from "../../../cf-shared/articleMedia";
import type { GeneratedContent } from "../../../cf-shared/contentStudio";
import { edgeErrorMessage, fetchApiKeysForEdge, invokeEdgeFunction, type GenerateImageResponse } from "@/services/edgeFunctionDebug";
import { generateNarration, VOZES_NARRACAO } from "@/services/hyperframesService";

type Props = {
  content: GeneratedContent | null;
  onBodyHtmlChange: (html: string) => void;
};

export function ContentArticleMediaPanel({ content, onBodyHtmlChange }: Props) {
  const [imageCount, setImageCount] = useState("3");
  const [voice, setVoice] = useState("francisca");
  const [busy, setBusy] = useState<"images" | "audio" | null>(null);
  const headings = useMemo(() => articleH2Headings(content?.bodyHtml || "", Number(imageCount)), [content?.bodyHtml, imageCount]);

  if (!content) return null;

  const generateBodyImages = async () => {
    if (content.bodyHtml.includes("pmia-context-image")) {
      toast.error("Este artigo já contém imagens internas geradas. Remova-as no editor antes de gerar outro conjunto.");
      return;
    }
    if (!headings.length) {
      toast.error("O artigo precisa ter seções H2 para receber imagens contextuais.");
      return;
    }
    setBusy("images");
    try {
      const keys = await fetchApiKeysForEdge();
      const images: BodyImageInsertion[] = [];
      for (const heading of headings) {
        const { data, error } = await invokeEdgeFunction<GenerateImageResponse>("generate-image", {
          prompt: bodyImagePrompt(content.title, heading),
          rawPrompt: true,
          quantity: 1,
          aspectRatio: "16:9",
          engine: "workers-ai",
          ...keys,
        });
        if (error) throw new Error(edgeErrorMessage(error, "Falha ao gerar imagem interna."));
        if (data?.error) throw new Error(data.error);
        const url = data?.imageUrls?.[0] || data?.imageUrl;
        if (!url) throw new Error("O gerador não devolveu a URL da imagem.");
        images.push({ heading, url, alt: heading + " — " + content.title });
      }
      const html = injectBodyImages(content.bodyHtml, images);
      onBodyHtmlChange(html);
      toast.success(images.length + " imagem(ns) contextual(is) inserida(s) após os H2.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao gerar imagens internas.", { duration: 12000 });
    } finally {
      setBusy(null);
    }
  };

  const generateAudio = async () => {
    if (content.bodyHtml.includes("pmia-article-audio")) {
      toast.error("Este artigo já contém a playlist de áudio.");
      return;
    }
    const chunks = articleNarrationChunks(content.title, content.bodyHtml);
    if (!chunks.length) return toast.error("Não há texto suficiente para narrar.");
    setBusy("audio");
    try {
      const urls: string[] = [];
      for (let index = 0; index < chunks.length; index++) {
        toast.info("Gerando áudio " + (index + 1) + " de " + chunks.length + "...");
        const narration = await generateNarration(chunks[index], voice);
        if (!narration.url) throw new Error("A narração não devolveu uma URL.");
        urls.push(narration.url);
      }
      onBodyHtmlChange(injectAudioPlaylist(content.bodyHtml, urls, content.title));
      toast.success("Artigo em áudio inserido em " + urls.length + " parte(s).");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao gerar áudio.", { duration: 12000 });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded-xl border bg-card p-4 space-y-3">
      <div>
        <h2 className="font-semibold">Mídia interna do artigo</h2>
        <p className="text-xs text-muted-foreground">Gere imagens ligadas a cada seção e uma versão narrada antes de publicar.</p>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="rounded-lg border p-3 space-y-3">
          <div className="flex items-center gap-2"><ImagePlus className="w-4 h-4 text-primary" /><strong className="text-sm">Imagens após H2</strong></div>
          <div>
            <Label>Quantidade</Label>
            <Select value={imageCount} onValueChange={setImageCount}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{["2", "3", "4", "5"].map((value) => <SelectItem key={value} value={value}>{value} imagens</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground">{headings.length ? headings.join(" · ") : "Nenhum H2 disponível."}</p>
          <Button onClick={generateBodyImages} disabled={busy !== null} className="gap-2">
            {busy === "images" ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />} Gerar e inserir
          </Button>
        </div>
        <div className="rounded-lg border p-3 space-y-3">
          <div className="flex items-center gap-2"><Headphones className="w-4 h-4 text-primary" /><strong className="text-sm">Artigo em áudio</strong></div>
          <div>
            <Label>Voz pt-BR</Label>
            <Select value={voice} onValueChange={setVoice}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{VOZES_NARRACAO.map((item) => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground">Textos longos viram uma playlist em partes para não cortar a narração.</p>
          <Button onClick={generateAudio} disabled={busy !== null} variant="outline" className="gap-2">
            {busy === "audio" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Headphones className="w-4 h-4" />} Gerar áudio
          </Button>
        </div>
      </div>
    </section>
  );
}
