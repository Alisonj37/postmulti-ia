import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Eye,
  HelpCircle,
  BookOpen,
  Zap,
  ArrowRightLeft,
  List,
  Flame,
  MessageCircle,
  LayoutTemplate,
} from "lucide-react";

export interface ViralTemplate {
  id: string;
  name: string;
  icon: React.ReactNode;
  emoji: string;
  description: string;
  script: string;
}

const TEMPLATES: ViralTemplate[] = [
  {
    id: "pov",
    name: "POV",
    emoji: "👁️",
    icon: <Eye className="w-5 h-5" />,
    description: "Vídeo em primeira pessoa simulando uma situação. Muito viral no TikTok.",
    script: `POV: [Descreva a situação aqui]

Cena 1: [O que a câmera mostra primeiro]
Cena 2: [A reação ou desenvolvimento]
Cena 3: [O plot twist ou conclusão]

Texto na tela: "[Frase de impacto]"`,
  },
  {
    id: "did-you-know",
    name: "Did You Know",
    emoji: "🤔",
    icon: <HelpCircle className="w-5 h-5" />,
    description: "Fatos curiosos que prendem a atenção. Ótimo para engajamento.",
    script: `Você sabia que [fato surpreendente]?

Narração:
"A maioria das pessoas não sabe disso, mas..."
"[Explique o fato com detalhes interessantes]"
"E tem mais: [adicione um segundo fato relacionado]"
"Comenta aqui se você já sabia!"`,
  },
  {
    id: "story-time",
    name: "Story Time",
    emoji: "📖",
    icon: <BookOpen className="w-5 h-5" />,
    description: "Conte uma história envolvente com começo, meio e fim.",
    script: `Story Time: [Título da história]

Introdução: "Gente, vocês não vão acreditar no que aconteceu..."
Desenvolvimento: "[Conte os detalhes da história]"
Clímax: "[O momento mais tenso ou surpreendente]"
Conclusão: "[Como tudo terminou]"
CTA: "Já passou por algo parecido? Conta nos comentários!"`,
  },
  {
    id: "tutorial-rapido",
    name: "Tutorial Rápido",
    emoji: "⚡",
    icon: <Zap className="w-5 h-5" />,
    description: "Ensine algo em poucos segundos. Alto valor e compartilhamento.",
    script: `Como [resultado desejado] em [tempo]:

Passo 1: [Primeira ação simples]
Passo 2: [Segunda ação]
Passo 3: [Terceira ação]
Resultado: [Mostre o resultado final]

"Salva esse vídeo pra não esquecer!"`,
  },
  {
    id: "antes-depois",
    name: "Antes e Depois",
    emoji: "🔄",
    icon: <ArrowRightLeft className="w-5 h-5" />,
    description: "Mostre uma transformação impactante. Muito visual e compartilhável.",
    script: `Antes e Depois: [O que foi transformado]

ANTES:
"[Descreva a situação inicial — o problema ou estado original]"

O PROCESSO:
"[Mostre brevemente o que foi feito]"

DEPOIS:
"[Revele o resultado final com impacto]"

"Quer ver mais transformações? Segue o perfil!"`,
  },
  {
    id: "top-5",
    name: "Top 5",
    emoji: "🏆",
    icon: <List className="w-5 h-5" />,
    description: "Listas ranqueadas que geram debate nos comentários.",
    script: `Top 5 [tema do ranking]:

5º lugar: [Item] — "[Por que está na lista]"
4º lugar: [Item] — "[Por que está na lista]"
3º lugar: [Item] — "[Por que está na lista]"
2º lugar: [Item] — "[Por que está na lista]"
1º lugar: [Item] — "[Por que é o número 1]"

"Concorda com o ranking? Comenta o seu!"`,
  },
  {
    id: "hot-take",
    name: "Hot Take",
    emoji: "🔥",
    icon: <Flame className="w-5 h-5" />,
    description: "Opinião polêmica que gera discussão e engajamento massivo.",
    script: `Hot Take: [Sua opinião polêmica]

"Eu sei que muita gente vai discordar, mas..."
"[Apresente seu argumento principal]"
"[Dê um exemplo ou prova]"
"[Reforce sua posição]"

"Concorda ou discorda? Comenta aí! 👇"`,
  },
  {
    id: "talking-object",
    name: "Talking Object",
    emoji: "🗣️",
    icon: <MessageCircle className="w-5 h-5" />,
    description: "Objeto animado falando com lip sync. Divertido e único.",
    script: `Objeto: [Descreva o objeto, ex: banana sorridente]
Estilo: [Cartoon 2D / 3D / Anime]

Fala do objeto:
"[O que o objeto vai dizer — pode ser engraçado, informativo ou promocional]"

Emoção: [Feliz / Animado / Engraçado]
Duração: [15s / 30s / 60s]`,
  },
];

interface Props {
  onSelect: (template: ViralTemplate) => void;
  children: React.ReactNode;
}

export default function ViralTemplatesDialog({ onSelect, children }: Props) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const handleConfirm = () => {
    const tpl = TEMPLATES.find((t) => t.id === selected);
    if (tpl) {
      onSelect(tpl);
      setOpen(false);
      setSelected(null);
    }
  };

  const current = TEMPLATES.find((t) => t.id === selected);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[85vh] p-0 gap-0">
        <DialogHeader className="p-5 pb-3 border-b border-border">
          <DialogTitle className="flex items-center gap-2 text-foreground">
            <LayoutTemplate className="w-5 h-5 text-primary" />
            Templates Virais
          </DialogTitle>
          <p className="text-sm text-muted-foreground">
            Escolha um formato viral e personalize o conteúdo
          </p>
        </DialogHeader>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-0 h-[60vh]">
          {/* Left: template list */}
          <ScrollArea className="border-r border-border">
            <div className="p-3 space-y-2">
              {TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setSelected(t.id)}
                  className={`w-full flex items-start gap-3 p-3 rounded-lg border transition-all text-left ${
                    selected === t.id
                      ? "border-primary bg-primary/10"
                      : "border-border bg-accent/20 hover:border-primary/50"
                  }`}
                >
                  <span className="text-2xl mt-0.5">{t.emoji}</span>
                  <div className="min-w-0">
                    <p className={`text-sm font-semibold ${selected === t.id ? "text-primary" : "text-foreground"}`}>
                      {t.name}
                    </p>
                    <p className="text-xs text-muted-foreground line-clamp-2">{t.description}</p>
                  </div>
                </button>
              ))}
            </div>
          </ScrollArea>

          {/* Right: preview */}
          <div className="flex flex-col">
            {current ? (
              <div className="flex-1 flex flex-col p-4">
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-3xl">{current.emoji}</span>
                  <div>
                    <h3 className="font-bold text-foreground">{current.name}</h3>
                    <p className="text-xs text-muted-foreground">{current.description}</p>
                  </div>
                </div>
                <p className="text-xs font-medium text-muted-foreground mb-2">Exemplo de roteiro:</p>
                <ScrollArea className="flex-1 rounded-lg bg-accent/20 border border-border p-3">
                  <pre className="text-xs text-foreground/80 whitespace-pre-wrap font-mono leading-relaxed">
                    {current.script}
                  </pre>
                </ScrollArea>
                <Button
                  onClick={handleConfirm}
                  className="mt-3 w-full bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  Usar este template
                </Button>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm p-4">
                <p>Selecione um template para ver o exemplo</p>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
