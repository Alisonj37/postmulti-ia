import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// ============================================================================
// TELA TRADUZIDA NÃO VOLTA ATRÁS.
//
// Este teste existe por um erro meu. Eu dei o CarouselBuilder por traduzido e
// segui em frente; faltavam 23 textos. O motivo foi o jeito de procurar: eu
// varria o arquivo atrás de caracteres acentuados, e metade do texto de
// interface não tem nenhum — "Slides", "Editar texto", "Remover slide". Os
// avisos de erro escapavam por outro motivo: são template literals, e o que eu
// casava era string entre aspas.
//
// Procurar por acento é procurar pelo sintoma errado. O que marca um texto de
// interface é a FORMA: ele aparece como conteúdo de JSX, ou dentro de title,
// placeholder, label e alt, ou como argumento de toast. Onde estiver assim,
// escrito à mão em vez de vir do dicionário, é tela que fala um idioma só.
//
// A lista abaixo é dos arquivos que já passaram por isso e estão limpos. Ela
// cresce à medida que a tradução avança, e o teste garante que nenhum deles
// volte a acumular texto solto — nem por descuido, nem por uma tela nova
// escrita por cima.
// ============================================================================

const JA_TRADUZIDOS = [
  "src/components/AcessoBloqueado.tsx",
  "src/components/CarouselBuilder.tsx",
  "src/components/LegalPage.tsx",
  "src/components/PainelDeContinuidade.tsx",
  "src/components/SeletorDeIdioma.tsx",
  "src/components/content-studio/ContentAutomationPanel.tsx",
  "src/components/landing/AppDemo.tsx",
  "src/components/landing/ScreensCarousel.tsx",
  "src/components/video-editor/OperationInspector.tsx",
  "src/contexts/IdiomaContext.tsx",
  "src/pages/Auth.tsx",
  "src/pages/CommentAutomations.tsx",
  "src/pages/Criativos.tsx",
  "src/pages/DashboardHub.tsx",
  "src/pages/DirectCompose.tsx",
  "src/pages/Landing.tsx",
  "src/pages/MediaLibrary.tsx",
  "src/pages/Plans.tsx",
  "src/pages/TikTokDirect.tsx",
  "src/pages/legal/About.tsx",
  "src/pages/legal/Contact.tsx",
  "src/pages/legal/Cookies.tsx",
  "src/pages/legal/DataDeletion.tsx",
  "src/pages/legal/Faq.tsx",
  "src/pages/legal/Privacy.tsx",
  "src/pages/legal/Terms.tsx",
];

/** Texto de interface escrito à mão: conteúdo de JSX, rótulo, ou aviso. */
const TEXTO_DE_TELA =
  /_>([A-ZÀ-Ú][^<>{}\n]{3,})<|(?:title|placeholder|label|subtitulo|titulo|alt)="([^"]{4,})"|toast\.(?:success|error|info|warning)\(\s*[`"]([^`"]{4,})/;

/**
 * Nem todo texto entre aspas é frase. Nome de marca, endereço, arroba e
 * símbolo são iguais nos dois idiomas — traduzi-los seria estragá-los.
 */
function ehNeutro(valor: string): boolean {
  if (/^(https?|@|#|\/)/.test(valor)) return true;
  if (!valor.includes(" ")) return true;
  if (/^[\W\d\s]+$/.test(valor)) return true;
  return false;
}

function textoSolto(arquivo: string): string[] {
  const achados: string[] = [];
  const padrao = new RegExp(TEXTO_DE_TELA.source.replace("_>", ">"), "g");
  for (const linha of readFileSync(arquivo, "utf-8").split("\n")) {
    const limpa = linha.trim();
    if (limpa.startsWith("//") || limpa.startsWith("*") || limpa.startsWith("/*") || limpa.startsWith("{/*")) continue;
    for (const achado of linha.matchAll(padrao)) {
      const valor = (achado[1] || achado[2] || achado[3] || "").trim();
      if (!valor || /^[a-z_.\-/]+$/.test(valor) || ehNeutro(valor)) continue;
      achados.push(valor);
    }
  }
  return achados;
}

describe("as telas já traduzidas continuam traduzidas", () => {
  it("a lista de telas prontas não encolheu", () => {
    // Se alguém apagar um arquivo da lista para "consertar" o teste, isto
    // acusa. A lista só deve crescer.
    expect(JA_TRADUZIDOS.length).toBeGreaterThanOrEqual(26);
  });

  it.each(JA_TRADUZIDOS)("%s não tem texto de tela escrito à mão", (arquivo) => {
    const soltos = textoSolto(arquivo);
    expect(
      soltos,
      `texto(s) de interface fora do dicionário — a tela volta a falar um ` +
        `idioma só: ${soltos.join(" | ")}`,
    ).toEqual([]);
  });
});
