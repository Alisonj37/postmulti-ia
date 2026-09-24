import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { LEGAL } from "@/config/legal";
import { useTituloDaPagina } from "@/hooks/useTituloDaPagina";

// O sitemap é arquivo estático; o que o protege de ficar velho é isto aqui.

const sitemap = readFileSync("public/sitemap.xml", "utf-8");
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const PUBLICAS = ["/", "/sobre", "/faq", "/contato", "/privacidade", "/termos", "/cookies", "/exclusao-de-dados"];

describe("sitemap", () => {
  it("lista exatamente as páginas públicas, no domínio do LEGAL.siteUrl", () => {
    const base = LEGAL.siteUrl.replace(/\/+$/, "");
    expect(locs).toEqual(PUBLICAS.map((p) => `${base}${p}`));
  });

  it("toda página do sitemap existe como rota pública no App", () => {
    const app = readFileSync("src/App.tsx", "utf-8");
    const antesDoLogin = app.slice(0, app.indexOf("<ProtectedRoute"));
    for (const p of PUBLICAS) expect(antesDoLogin).toContain(`path="${p}"`);
  });

  it("o robots.txt aponta para o sitemap", () => {
    const robots = readFileSync("public/robots.txt", "utf-8");
    expect(robots).toContain(`Sitemap: ${LEGAL.siteUrl.replace(/\/+$/, "")}/sitemap.xml`);
  });
});

function Pagina({ titulo, descricao }: { titulo: string; descricao?: string }) {
  useTituloDaPagina(titulo, descricao);
  return null;
}

describe("título por página", () => {
  it("escreve título, descrição e canônico, e desfaz ao sair", () => {
    document.title = "PostMulti IA";
    const { unmount } = render(<Pagina titulo="Perguntas frequentes" descricao="As dúvidas mais comuns" />);
    expect(document.title).toBe("Perguntas frequentes · PostMulti IA");
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute("content")).toBe("As dúvidas mais comuns");
    expect(document.head.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe("Perguntas frequentes · PostMulti IA");
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toContain(LEGAL.siteUrl);
    unmount();
    expect(document.title).toBe("PostMulti IA");
  });
});
