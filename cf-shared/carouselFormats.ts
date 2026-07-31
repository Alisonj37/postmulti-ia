// Formatos de exportação do carrossel — Feed, Story, LinkedIn, Pinterest.
//
// Os temas do carrossel ("design" e "highlight") são desenhados com posições
// e tamanhos de fonte fixos em pixel, pensados para um canvas quadrado
// (1080×1080) ou 4:5 (1080×1350). Só trocar a altura na hora de renderizar
// deixaria o conteúdo empilhado no topo de um Story 9:16, por exemplo — os
// blocos são posicionados por `top` absoluto, não centralizados no eixo.
//
// Em vez de reescrever a matemática de cada layout para cada proporção, a
// arte já pronta (testada, no seu tamanho nativo) é centralizada sobre um
// fundo sólido da paleta do próprio tema — a mesma técnica que qualquer
// ferramenta de design usa para levar um post quadrado ao Story, sem esticar
// a tipografia. A largura nunca muda (1080 em todos os formatos), só a
// altura — por isso nunca há corte nem distorção horizontal.

import { esc } from "./carouselDesign";

export interface SlideFormat {
  id: string;
  label: string;
  width: number;
  height: number;
  hint: string;
}

export const SLIDE_FORMATS: SlideFormat[] = [
  { id: "feed", label: "Feed", width: 1080, height: 1080, hint: "1:1 — Instagram, Facebook" },
  { id: "linkedin", label: "LinkedIn", width: 1080, height: 1080, hint: "1:1 — documento/carrossel do LinkedIn" },
  { id: "story", label: "Story", width: 1080, height: 1920, hint: "9:16 — Stories, Reels" },
  { id: "pinterest", label: "Pinterest", width: 1080, height: 1620, hint: "2:3 — Pin" },
];

export function getSlideFormat(id?: string): SlideFormat {
  return SLIDE_FORMATS.find((f) => f.id === id) || SLIDE_FORMATS[0];
}

/**
 * Centraliza uma arte já renderizada (no tamanho nativo do tema) dentro de um
 * formato maior ou menor, sobre um fundo sólido — nunca esticando a arte.
 *
 * `bg` é a cor de fundo do próprio tema escolhido, para o enquadramento
 * combinar com a peça em vez de aparecer como uma barra genérica.
 */
export function buildFormatWrapper(
  artworkUrl: string,
  nativeWidth: number,
  nativeHeight: number,
  bg: string,
): string {
  return `<div style="width:100%;height:100%;background:${bg};display:flex;align-items:center;justify-content:center;">
  <div style="width:${nativeWidth}px;height:${nativeHeight}px;background-image:url('${esc(artworkUrl)}');background-size:cover;background-position:center;"></div>
</div>`;
}
