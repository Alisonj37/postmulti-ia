import { useState } from "react";
import { Sparkles, Image, Send, Clock, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const platforms = [
  { name: "Instagram", icon: "📸", color: "bg-pink-500/10 border-pink-500/30 text-pink-400" },
  { name: "Facebook", icon: "📘", color: "bg-blue-600/10 border-blue-600/30 text-blue-400" },
  { name: "TikTok", icon: "🎵", color: "bg-foreground/10 border-foreground/30 text-foreground" },
  { name: "LinkedIn", icon: "💼", color: "bg-blue-500/10 border-blue-500/30 text-blue-300" },
  { name: "YouTube", icon: "🎬", color: "bg-red-500/10 border-red-500/30 text-red-400" },
  { name: "X", icon: "✖", color: "bg-foreground/10 border-foreground/30 text-foreground" },
  { name: "Pinterest", icon: "📌", color: "bg-red-600/10 border-red-600/30 text-red-400" },
  { name: "Reddit", icon: "🤖", color: "bg-orange-500/10 border-orange-500/30 text-orange-400" },
  { name: "Discord", icon: "💬", color: "bg-indigo-500/10 border-indigo-500/30 text-indigo-400" },
  { name: "Threads", icon: "🧵", color: "bg-foreground/10 border-foreground/30 text-foreground" },
];

const aiSuggestions = [
  "🔥 5 dicas para aumentar engajamento no Instagram em 2025",
  "💡 Como usar IA para criar conteúdo viral no TikTok",
  "📈 Estratégias de crescimento orgânico que funcionam",
];

export default function Compose() {
  const [content, setContent] = useState("");
  const [selected, setSelected] = useState<string[]>(["Instagram", "LinkedIn"]);
  const [generating, setGenerating] = useState(false);

  const togglePlatform = (name: string) => {
    setSelected((prev) =>
      prev.includes(name) ? prev.filter((p) => p !== name) : [...prev, name]
    );
  };

  const handleAiGenerate = () => {
    setGenerating(true);
    setTimeout(() => {
      setContent(
        "🚀 Descubra como a inteligência artificial está revolucionando o gerenciamento de redes sociais!\n\n✅ Agendamento inteligente\n✅ Geração de conteúdo com IA\n✅ Análise de métricas em tempo real\n\nO futuro do marketing digital é agora. #Multipost #IA #SocialMedia"
      );
      setGenerating(false);
    }, 1500);
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Criar Post</h1>
        <p className="text-muted-foreground text-sm">Componha e agende para múltiplas plataformas</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Editor */}
        <div className="lg:col-span-2 space-y-4">
          <div className="glass rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-foreground">Conteúdo</h2>
              <Button
                size="sm"
                onClick={handleAiGenerate}
                disabled={generating}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                <Sparkles className="w-4 h-4 mr-1" />
                {generating ? "Gerando..." : "Gerar com IA"}
              </Button>
            </div>
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Escreva seu post ou use a IA para gerar..."
              className="min-h-[200px] bg-accent/30 border-border resize-none"
            />
            <div className="flex items-center justify-between mt-3">
              <div className="flex gap-2">
                <Button variant="outline" size="sm"><Image className="w-4 h-4 mr-1" /> Mídia</Button>
              </div>
              <span className="text-xs text-muted-foreground">{content.length} caracteres</span>
            </div>
          </div>

          {/* Platform selection */}
          <div className="glass rounded-xl p-5">
            <h2 className="font-semibold text-foreground mb-3">Plataformas</h2>
            <div className="flex flex-wrap gap-2">
              {platforms.map((p) => (
                <button
                  key={p.name}
                  onClick={() => togglePlatform(p.name)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium transition-all ${
                    selected.includes(p.name)
                      ? `${p.color} border-current`
                      : "bg-accent/30 border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>{p.icon}</span>
                  <span>{p.name}</span>
                  {selected.includes(p.name) && <Check className="w-3 h-3" />}
                </button>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-3">
            <Button className="bg-primary text-primary-foreground hover:bg-primary/90 flex-1">
              <Send className="w-4 h-4 mr-2" /> Publicar Agora
            </Button>
            <Button variant="outline" className="flex-1">
              <Clock className="w-4 h-4 mr-2" /> Agendar
            </Button>
          </div>
        </div>

        {/* AI Suggestions */}
        <div className="glass rounded-xl p-5 h-fit">
          <div className="flex items-center gap-2 mb-4">
            <Sparkles className="w-5 h-5 text-secondary" />
            <h2 className="font-semibold text-foreground">Sugestões IA</h2>
          </div>
          <div className="space-y-2">
            {aiSuggestions.map((s, i) => (
              <button
                key={i}
                onClick={() => setContent(s)}
                className="w-full text-left p-3 rounded-lg bg-accent/30 hover:bg-accent/50 text-sm text-foreground transition-colors border border-transparent hover:border-primary/20"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
