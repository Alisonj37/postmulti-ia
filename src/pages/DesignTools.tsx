import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

const TOOLS = [
  {
    name: "Penpot",
    icon: "https://cdn.simpleicons.org/penpot",
    badge: "100% Grátis · Open Source",
    description: "Crie wireframes e protótipos das telas da PostMulti IA. Alternativa gratuita ao Figma sem limite de arquivos.",
    url: "https://penpot.app",
    tag: "Design de UI",
  },
  {
    name: "Framer",
    icon: "https://cdn.simpleicons.org/framer",
    badge: "Plano Grátis Disponível",
    description: "Crie a landing page da PostMulti IA com animações profissionais. Publica o site direto, sem código.",
    url: "https://framer.com",
    tag: "Landing Page",
  },
  {
    name: "Canva",
    icon: "https://cdn.simpleicons.org/canva",
    badge: "100% Grátis",
    description: "Crie posts, banners e thumbnails para divulgar a PostMulti IA nas redes sociais.",
    url: "https://canva.com",
    tag: "Marketing Visual",
  },
];

export default function DesignTools() {
  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          🎨 Ferramentas de Design
        </h1>
        <p className="text-muted-foreground text-sm">
          Ferramentas externas para criar designs profissionais
        </p>
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground bg-accent/30 border border-border rounded-lg px-4 py-3">
        <span>ℹ️</span>
        <span>Estas ferramentas são externas e independentes da plataforma. Clique para abrir em uma nova aba.</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {TOOLS.map((tool) => (
          <div
            key={tool.name}
            className="glass rounded-xl p-5 flex flex-col gap-4 border border-border hover:border-primary/30 transition-colors"
          >
            <div className="flex items-center gap-3">
              <img
                src={tool.icon}
                alt={`${tool.name} logo`}
                className="w-10 h-10"
                loading="lazy"
              />
              <div>
                <h3 className="font-semibold text-foreground">{tool.name}</h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-medium">
                  {tool.badge}
                </span>
              </div>
            </div>

            <p className="text-sm text-muted-foreground flex-1">{tool.description}</p>

            <div className="flex items-center justify-between">
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-accent text-muted-foreground font-medium">
                {tool.tag}
              </span>
              <a href={tool.url} target="_blank" rel="noopener noreferrer">
                <Button size="sm" variant="outline" className="gap-1.5 text-xs">
                  Abrir {tool.name}
                  <ExternalLink className="w-3 h-3" />
                </Button>
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
