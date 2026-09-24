import { useEffect } from "react";
import { LEGAL } from "@/config/legal";

// Título e descrição por página.
//
// Antes, TODA página aparecia no Google e na aba do navegador como
// "PostMulti IA", com a mesma descrição. O Google executa o JavaScript e lê o
// que for escrito aqui; quem não executa (a prévia de link do Facebook e do
// WhatsApp, por exemplo) continua vendo o que está no index.html.
//
// Ao sair da página, volta ao padrão: sem isso, a tela seguinte herdaria o
// título da anterior.

const TITULO_PADRAO = LEGAL.appName;

function meta(seletor: string, atributo: "name" | "property", nome: string, valor: string) {
  let tag = document.head.querySelector<HTMLMetaElement>(seletor);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(atributo, nome);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", valor);
}

function canonico(caminho: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.appendChild(link);
  }
  link.href = `${LEGAL.siteUrl.replace(/\/+$/, "")}${caminho}`;
}

export function useTituloDaPagina(titulo: string | undefined, descricao?: string) {
  useEffect(() => {
    const anterior = {
      titulo: document.title,
      descricao: document.head.querySelector('meta[name="description"]')?.getAttribute("content") ?? "",
    };
    const completo = titulo && titulo !== TITULO_PADRAO ? `${titulo} · ${TITULO_PADRAO}` : TITULO_PADRAO;
    document.title = completo;
    meta('meta[property="og:title"]', "property", "og:title", completo);
    if (descricao) {
      meta('meta[name="description"]', "name", "description", descricao);
      meta('meta[property="og:description"]', "property", "og:description", descricao);
    }
    canonico(window.location.pathname);
    return () => {
      document.title = anterior.titulo;
      meta('meta[property="og:title"]', "property", "og:title", anterior.titulo);
      if (descricao && anterior.descricao) {
        meta('meta[name="description"]', "name", "description", anterior.descricao);
        meta('meta[property="og:description"]', "property", "og:description", anterior.descricao);
      }
    };
  }, [titulo, descricao]);
}
