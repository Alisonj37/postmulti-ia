// Cores oficiais de cada rede, num lugar só.
//
// Estão aqui porque aparecem em três componentes diferentes da landing (o
// letreiro, a simulação e o carrossel) e precisam bater entre si — uma cor de
// marca ligeiramente errada é o tipo de detalhe que faz a página parecer
// amadora sem que ninguém saiba dizer por quê.

export interface Brand {
  name: string;
  /** Cor sólida para texto e detalhes. */
  color: string;
  /** Gradiente para as marcas que têm um oficial; senão, a própria cor. */
  gradient: string;
}

export const BRANDS: Brand[] = [
  {
    name: "Instagram",
    color: "#E1306C",
    gradient: "linear-gradient(45deg, #F58529 0%, #DD2A7B 45%, #8134AF 75%, #515BD4 100%)",
  },
  { name: "Facebook", color: "#1877F2", gradient: "linear-gradient(135deg, #1877F2, #0C5FCE)" },
  {
    name: "TikTok",
    color: "#25F4EE",
    gradient: "linear-gradient(135deg, #25F4EE 0%, #FFFFFF 50%, #FE2C55 100%)",
  },
  { name: "YouTube", color: "#FF0000", gradient: "linear-gradient(135deg, #FF0000, #C4302B)" },
  { name: "LinkedIn", color: "#0A66C2", gradient: "linear-gradient(135deg, #0A66C2, #004182)" },
  { name: "Pinterest", color: "#E60023", gradient: "linear-gradient(135deg, #E60023, #AD081B)" },
];

/** Texto pintado com o gradiente da marca. */
export function brandTextStyle(brand: Brand): React.CSSProperties {
  return {
    background: brand.gradient,
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
    backgroundClip: "text",
  };
}
