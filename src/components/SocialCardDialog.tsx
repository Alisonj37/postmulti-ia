import { useState } from "react";
import { Download, Layers, Loader2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { isMarkupGoConfigured, renderHtmlToImageUrl } from "@/services/markupgoService";
import {
  CARD_FORMATS,
  CARD_THEMES,
  DEFAULT_CARD_FORMAT_IDS,
  buildSocialCard,
  type CardFormat,
} from "../../cf-shared/socialCard";

/**
 * Gera o cartão "Sinal" nos formatos de cada rede a partir do mesmo conteúdo.
 *
 * A peça é vetorial — tipografia, onda e assinatura, sem foto — então sai
 * nítida em qualquer proporção e não depende de uma imagem que combine com o
 * assunto. Por isso vale gerar os quatro formatos de uma vez: é o mesmo texto
 * distribuído de três maneiras diferentes, não a mesma arte esticada.
 */

interface Props {
  /** Primeira linha do post, usada como manchete inicial. */
  postTitle?: string;
  /** Recebe as URLs geradas, na ordem dos formatos escolhidos. */
  onCardsGenerated?: (urls: string[]) => void;
  /**
   * Restringe os formatos oferecidos. Sem isso, aparecem todos e vêm marcados
   * os de rede social — a tela do YouTube passa só `["youtube"]`, porque ali
   * o único formato que serve é a capa 16:9 do vídeo.
   */
  onlyFormatIds?: string[];
  /** Rótulo do botão que abre o diálogo. */
  triggerLabel?: string;
}

interface GeneratedCard {
  format: CardFormat;
  url: string;
}

export default function SocialCardDialog({
  postTitle = "",
  onCardsGenerated,
  onlyFormatIds,
  triggerLabel = "Cartão multi-formato",
}: Props) {
  const availableFormats = onlyFormatIds
    ? CARD_FORMATS.filter((f) => onlyFormatIds.includes(f.id))
    : CARD_FORMATS;
  const initialFormatIds = onlyFormatIds ?? DEFAULT_CARD_FORMAT_IDS;

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [kicker, setKicker] = useState("");
  const [body, setBody] = useState("");
  const [brand, setBrand] = useState("");
  const [tagline, setTagline] = useState("");
  const [themeId, setThemeId] = useState(CARD_THEMES[0].id);
  const [formatIds, setFormatIds] = useState<string[]>(initialFormatIds);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState("");
  const [results, setResults] = useState<GeneratedCard[]>([]);

  const handleOpen = (isOpen: boolean) => {
    setOpen(isOpen);
    if (isOpen) {
      setTitle(postTitle.slice(0, 90));
      setResults([]);
    }
  };

  const toggleFormat = (id: string) => {
    setFormatIds((prev) => (prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]));
  };

  const handleGenerate = async () => {
    if (!title.trim()) {
      toast.error("Escreva a manchete do cartão");
      return;
    }
    if (formatIds.length === 0) {
      toast.error("Escolha pelo menos um formato");
      return;
    }
    if (!(await isMarkupGoConfigured())) {
      toast.error("Configure sua MarkupGo API key em Configurações para hospedar as imagens");
      return;
    }

    setGenerating(true);
    setResults([]);
    const done: GeneratedCard[] = [];
    try {
      // Um formato por vez, guardando o que já saiu: se o terceiro falhar, os
      // dois primeiros continuam valendo em vez de a tela voltar vazia.
      const chosen = availableFormats.filter((f) => formatIds.includes(f.id));
      for (const f of chosen) {
        setProgress(`Gerando ${f.name} (${f.width}×${f.height})...`);
        const html = buildSocialCard({
          kicker: kicker.trim() || undefined,
          title: title.trim(),
          body: body.trim() || undefined,
          brand: brand.trim() || undefined,
          tagline: tagline.trim() || undefined,
          formatId: f.id,
          themeId,
        });
        const url = await renderHtmlToImageUrl(html, f.width, f.height);
        done.push({ format: f, url });
        setResults([...done]);
      }
      onCardsGenerated?.(done.map((d) => d.url));
      toast.success(`${done.length} cartão(ões) gerado(s)!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao gerar o cartão";
      toast.error(done.length > 0 ? `${msg} — ${done.length} formato(s) já prontos` : msg);
    } finally {
      setGenerating(false);
      setProgress("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="text-xs">
          <Layers className="w-3.5 h-3.5 mr-1.5" />
          {triggerLabel}
        </Button>
      </DialogTrigger>

      <DialogContent className="max-w-2xl max-h-[88vh] p-0">
        <DialogHeader className="px-6 pt-6">
          <DialogTitle>{onlyFormatIds ? triggerLabel : "Cartão para todas as redes"}</DialogTitle>
        </DialogHeader>

        <ScrollArea className="max-h-[72vh] px-6 pb-6">
          <p className="text-xs text-muted-foreground mb-4">
            {onlyFormatIds
              ? "A peça é vetorial — tipografia e gráfico, sem foto —, então o texto sai nítido e legível mesmo na miniatura pequena da grade do YouTube."
              : "O mesmo conteúdo em cada proporção — não é a arte esticada: o deitado do LinkedIn vira duas colunas e o de stories ganha altura própria. A peça é vetorial, sem foto, então fica nítida em qualquer tamanho."}
          </p>

          <div className="space-y-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">
                Manchete — envolva um trecho em *asteriscos* para colorir
              </label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Tecnologia. Sem ruído. Só o *sinal.*"
                className="bg-accent/30 border-border"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Etiqueta do topo</label>
                <Input
                  value={kicker}
                  onChange={(e) => setKicker(e.target.value)}
                  placeholder="Tecnologia · Digital"
                  className="bg-accent/30 border-border"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Nome da marca</label>
                <Input
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="Notícia Digital Tec"
                  className="bg-accent/30 border-border"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Linha de apoio</label>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Siga @suamarca para notícias e análises todos os dias."
                className="bg-accent/30 border-border min-h-[70px]"
              />
            </div>

            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Descritivo sob a marca</label>
              <Input
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="Notícias de tecnologia, todos os dias"
                className="bg-accent/30 border-border"
              />
            </div>

            <div>
              <label className="text-xs text-muted-foreground mb-2 block">Paleta</label>
              <div className="grid grid-cols-3 gap-2">
                {CARD_THEMES.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setThemeId(t.id)}
                    className={cn(
                      "rounded-lg p-2.5 border-2 text-left transition-all",
                      themeId === t.id ? "border-primary" : "border-border hover:border-primary/40"
                    )}
                  >
                    <div
                      className="w-full h-9 rounded mb-2 flex items-center gap-1.5 px-2"
                      style={{ background: t.bg }}
                    >
                      <span className="w-2 h-2 rounded-full" style={{ background: t.kicker }} />
                      <span className="flex-1 h-1 rounded" style={{ background: t.accent }} />
                    </div>
                    <p className="text-[11px] font-semibold text-foreground">{t.name}</p>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs text-muted-foreground mb-2 block">Formatos</label>
              <div className="grid grid-cols-2 gap-2">
                {availableFormats.map((f) => {
                  const active = formatIds.includes(f.id);
                  return (
                    <button
                      key={f.id}
                      onClick={() => toggleFormat(f.id)}
                      className={cn(
                        "rounded-lg p-3 border-2 text-left transition-all flex items-center gap-2.5",
                        active ? "border-primary bg-primary/10" : "border-border hover:border-primary/40"
                      )}
                    >
                      <span
                        className={cn(
                          "w-4 h-4 rounded flex items-center justify-center shrink-0",
                          active ? "bg-primary" : "border border-border"
                        )}
                      >
                        {active && <Check className="w-3 h-3 text-primary-foreground" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-foreground">{f.name}</span>
                        <span className="block text-[10px] text-muted-foreground truncate">{f.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <Button
              onClick={handleGenerate}
              disabled={generating || !title.trim() || formatIds.length === 0}
              className="w-full bg-gradient-to-r from-primary to-secondary text-primary-foreground font-semibold"
            >
              {generating ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {progress || "Gerando..."}</>
              ) : (
                <><Layers className="w-4 h-4 mr-2" /> Gerar {formatIds.length} formato(s)</>
              )}
            </Button>

            {results.length > 0 && (
              <div className="space-y-3 pt-2">
                {results.map((r) => (
                  <div key={r.format.id} className="rounded-lg border border-border overflow-hidden">
                    <div className="flex items-center justify-between px-3 py-2 bg-accent/20">
                      <span className="text-xs font-semibold text-foreground">
                        {r.format.name} · {r.format.width}×{r.format.height}
                      </span>
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-primary flex items-center gap-1 hover:underline"
                      >
                        <Download className="w-3 h-3" /> Abrir
                      </a>
                    </div>
                    {/* Teto de altura: em 9:16 a prévia sozinha passaria de
                        1000px e empurraria os outros formatos para fora da tela. */}
                    <div className="flex justify-center bg-black/40 p-2">
                      <img
                        src={r.url}
                        alt={r.format.name}
                        className="max-h-[360px] w-auto max-w-full object-contain"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
