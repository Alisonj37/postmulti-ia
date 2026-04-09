import { useState } from "react";
import { Loader2, RefreshCw, ImagePlus, Check, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { invokeEdgeFunction, fetchApiKeysForEdge } from "@/services/edgeFunctionDebug";
import { AI_MODELS } from "@/services/aiService";

interface CarouselSlotsPanelProps {
  content: string;
  modelId: string;
  coverSlide: string | null;
  ctaSlide: string | null;
  userImages: string[];
  onCoverChange: (url: string | null) => void;
  onCtaChange: (url: string | null) => void;
  onUserImagesChange: (imgs: string[]) => void;
}

export default function CarouselSlotsPanel({
  content,
  modelId,
  coverSlide,
  ctaSlide,
  userImages,
  onCoverChange,
  onCtaChange,
  onUserImagesChange,
}: CarouselSlotsPanelProps) {
  const [generatingCover, setGeneratingCover] = useState(false);
  const [generatingCta, setGeneratingCta] = useState(false);

  const allSlides = [
    { label: "CAPA", image: coverSlide, type: "cover" as const },
    ...userImages.map((img, i) => ({ label: `Img ${i + 1}`, image: img, type: "user" as const })),
    { label: "CTA", image: ctaSlide, type: "cta" as const },
  ];

  const totalSlides = allSlides.length;
  const canPublish = !!coverSlide && userImages.length >= 1 && !!ctaSlide;

  const generateSlide = async (type: "cover" | "cta") => {
    if (!content.trim()) {
      toast.error("Escreva o conteúdo do post primeiro");
      return;
    }

    const setter = type === "cover" ? setGeneratingCover : setGeneratingCta;
    setter(true);

    try {
      const currentModel = AI_MODELS.find((m) => m.id === modelId);
      const provider = currentModel?.provider || "gemini";
      const title = content.split("\n")[0]?.slice(0, 80) || "Post";

      let prompt: string;
      if (type === "cover") {
        prompt = `Create a stunning Instagram carousel cover slide image. The title "${title}" should be the visual focus. Use bold typography, modern design, vibrant colors. Professional social media cover style. The text must be clearly readable.`;
      } else {
        const ctaTexts = ["Salva esse post!", "Siga para mais dicas!", "Clique no link da bio!", "Compartilhe com um amigo!"];
        const randomCta = ctaTexts[Math.floor(Math.random() * ctaTexts.length)];
        prompt = `Create a call-to-action Instagram carousel final slide. Display the text "${randomCta}" as the main element. Use engaging design, arrows or icons pointing to action. Bold typography, modern social media style. Match a professional brand identity.`;
      }

      const { data, error } = await invokeEdgeFunction("generate-image", {
          prompt,
          provider,
          modelId,
          quantity: 1,
          aspectRatio: "1:1",
          ...(await fetchApiKeysForEdge()),
      });

      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);

      const url = data?.imageUrl || data?.imageUrls?.[0];
      if (url) {
        if (type === "cover") onCoverChange(url);
        else onCtaChange(url);
        toast.success(type === "cover" ? "Capa gerada! 🎨" : "CTA gerado! 🎯");
      } else {
        toast.error("Falha ao gerar imagem. Tente novamente.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar");
    } finally {
      setter(false);
    }
  };

  const removeUserImage = (idx: number) => {
    const updated = [...userImages];
    updated.splice(idx, 1);
    onUserImagesChange(updated);
  };

  return (
    <div className="space-y-4">
      {/* Slot status summary */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>Total: {totalSlides} slides</span>
        <span>•</span>
        <span className={canPublish ? "text-green-400" : "text-yellow-500"}>
          {canPublish ? "✅ Pronto para publicar" : "⬜ Preencha todos os slots"}
        </span>
      </div>

      {/* Visual slot strip */}
      <div className="flex gap-2 overflow-x-auto pb-2">
        {allSlides.map((slot, i) => (
          <div
            key={`${slot.type}-${i}`}
            className={cn(
              "relative shrink-0 w-20 h-20 rounded-lg border-2 overflow-hidden flex flex-col items-center justify-center gap-1 bg-accent/20",
              slot.image ? "border-green-500/60" : "border-border border-dashed"
            )}
          >
            {slot.image ? (
              <>
                <img src={slot.image} alt={slot.label} className="w-full h-full object-cover" />
                <div className="absolute top-0.5 right-0.5">
                  <Check className="w-3.5 h-3.5 text-green-400 bg-background/80 rounded-full p-0.5" />
                </div>
              </>
            ) : (
              <Square className="w-5 h-5 text-muted-foreground/50" />
            )}
            <span className={cn(
              "absolute bottom-0 left-0 right-0 text-[9px] font-bold text-center py-0.5",
              slot.image ? "bg-background/70 text-foreground" : "text-muted-foreground"
            )}>
              {slot.label}
            </span>
          </div>
        ))}
      </div>

      {/* Generate buttons for cover & CTA */}
      <div className="flex gap-2">
        <Button
          onClick={() => generateSlide("cover")}
          disabled={generatingCover || !content.trim()}
          variant="outline"
          size="sm"
          className="flex-1 border-primary/30 text-primary hover:bg-primary/10"
        >
          {generatingCover ? (
            <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
          ) : coverSlide ? (
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
          ) : (
            <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
          )}
          {coverSlide ? "Regerar Capa" : "Gerar Capa"}
        </Button>

        <Button
          onClick={() => generateSlide("cta")}
          disabled={generatingCta || !content.trim()}
          variant="outline"
          size="sm"
          className="flex-1 border-secondary/30 text-secondary hover:bg-secondary/10"
        >
          {generatingCta ? (
            <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
          ) : ctaSlide ? (
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
          ) : (
            <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
          )}
          {ctaSlide ? "Regerar CTA" : "Gerar CTA"}
        </Button>
      </div>

      {/* User images count info */}
      <p className="text-xs text-muted-foreground">
        🎠 {userImages.length} imagem(ns) do usuário • Mín 1, Máx 8 • Use o painel de mídia acima para adicionar
      </p>
    </div>
  );
}
