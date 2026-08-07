// Painel "Criar com IA" da tela YouTube Direto.
//
// Duas coisas que antes exigiam sair da página: escrever os metadados do vídeo
// (título, descrição e tags — três campos que ninguém quer preencher na mão a
// cada publicação) e gerar o próprio vídeo. As duas usam exatamente os mesmos
// motores das outras telas: aiService para texto e generateAIVideo (Kie.ai)
// para vídeo. Nada de caminho paralelo.
//
// A diferença de custo entre as duas está dita na tela, não escondida: o texto
// sai de graça pelo roteador do OpenRouter, o vídeo é cobrado por geração.

import { useState } from "react";
import { Sparkles, Clapperboard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { generateContent, AI_MODELS } from "@/services/aiService";
import { generateAIVideo, isKieConfigured, VIDEO_MODELS, DEFAULT_VIDEO_MODEL } from "@/services/kieai";
import { rememberMedia } from "@/services/mediaLibraryService";
import { buildMetadataPrompt, parseYouTubeMetadata, type YouTubeMetadata } from "./youtubeMetadata";

interface Props {
  /** Preenchido com o título atual, para o tema não começar vazio. */
  seed?: string;
  onMetadata: (meta: YouTubeMetadata) => void;
  onVideo: (url: string) => void;
}

export default function YouTubeAiPanel({ seed = "", onMetadata, onVideo }: Props) {
  const [topic, setTopic] = useState("");
  const [writing, setWriting] = useState(false);

  const [videoPrompt, setVideoPrompt] = useState("");
  const [videoModel, setVideoModel] = useState(DEFAULT_VIDEO_MODEL);
  const [rendering, setRendering] = useState(false);

  const handleMetadata = async () => {
    const base = topic.trim() || seed.trim();
    if (!base) {
      toast.error("Escreva o tema do vídeo primeiro");
      return;
    }
    setWriting(true);
    try {
      const { content } = await generateContent(buildMetadataPrompt(base), "YouTube", AI_MODELS[0].id);
      onMetadata(parseYouTubeMetadata(content));
      toast.success("Título, descrição e tags preenchidos! Revise antes de publicar.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar os metadados", { duration: 9000 });
    } finally {
      setWriting(false);
    }
  };

  const handleVideo = async () => {
    const prompt = videoPrompt.trim() || topic.trim();
    if (!prompt) {
      toast.error("Descreva o vídeo que você quer gerar");
      return;
    }
    if (!(await isKieConfigured())) {
      toast.error("Configure a chave da Kie.ai em Configurações para gerar vídeo com IA.");
      return;
    }
    setRendering(true);
    try {
      // 16:9 é a proporção do YouTube — o vertical é assunto de Shorts, que
      // não é o que esta tela publica.
      const url = await generateAIVideo({ prompt, model: videoModel, aspectRatio: "16:9" });
      onVideo(url);
      rememberMedia([{ url, kind: "video", title: prompt.slice(0, 80), source: videoModel }]);
      toast.success("Vídeo gerado! 🎬");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar o vídeo", { duration: 9000 });
    } finally {
      setRendering(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-accent/10 p-3 space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
        <Sparkles className="w-3.5 h-3.5 text-primary" />
        Criar com IA
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <Input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Tema do vídeo (ex: como trocar a bateria do iPhone)"
          className="bg-background/40 border-border text-sm"
        />
        <Button onClick={handleMetadata} disabled={writing} variant="outline" size="sm" className="shrink-0">
          {writing ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Sparkles className="w-4 h-4 mr-1.5" />}
          Gerar título, descrição e tags
        </Button>
      </div>

      <div className="rounded-lg border border-border/60 p-2.5 space-y-2">
        <Label className="text-[11px] text-muted-foreground">
          Gerar o vídeo com IA — cobrado por geração pela Kie.ai, pode levar de 1 a 3 minutos
        </Label>
        <div className="flex flex-col sm:flex-row gap-2">
          <Input
            value={videoPrompt}
            onChange={(e) => setVideoPrompt(e.target.value)}
            placeholder="Descreva a cena (vazio usa o tema acima)"
            className="bg-background/40 border-border text-sm"
          />
          <select
            value={videoModel}
            onChange={(e) => setVideoModel(e.target.value)}
            className="text-xs rounded-md px-2 py-1.5 bg-background/40 border border-border text-foreground shrink-0"
          >
            {VIDEO_MODELS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <Button onClick={handleVideo} disabled={rendering} variant="outline" size="sm" className="shrink-0">
            {rendering ? (
              <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
            ) : (
              <Clapperboard className="w-4 h-4 mr-1.5" />
            )}
            {rendering ? "Gerando..." : "Gerar vídeo"}
          </Button>
        </div>
      </div>
    </div>
  );
}
