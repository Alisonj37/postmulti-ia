import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  CAMINHO_DO_ESTUDIO_DE_VIDEO,
  MODO_COM_IA,
  PARAMETRO_DA_IMAGEM,
  caminhoParaAnimar,
  imagemAceitavel,
} from "@/lib/estudioDeVideo";

// ============================================================================
// A PONTE ENTRE O CRIATIVO E O ESTÚDIO DE VÍDEO.
//
// São dois arquivos que precisam concordar sobre um nome: um escreve a imagem
// na URL, o outro a lê. Concordância entre arquivos é justamente o que
// ninguém percebe quebrando — foi "/plans" escrito de um lado e "/planos"
// declarado do outro que mandou um cliente pagante para uma página de erro.
//
// Aqui a falha seria mais silenciosa ainda: o botão levaria ao Estúdio, a
// tela abriria normalmente, e o campo de foto estaria vazio. Nada de errado
// à vista — só o recurso não funcionando.
// ============================================================================

const app = readFileSync("src/App.tsx", "utf-8");
const criativos = readFileSync("src/pages/Criativos.tsx", "utf-8");
const estudio = readFileSync("src/components/KieAiVideoSection.tsx", "utf-8");

describe("o caminho existe de verdade", () => {
  it("o destino é uma rota declarada em App.tsx", () => {
    const rotas = new Set([...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]));
    expect(
      rotas.has(CAMINHO_DO_ESTUDIO_DE_VIDEO),
      `${CAMINHO_DO_ESTUDIO_DE_VIDEO} não é rota — o botão cairia no NotFound`,
    ).toBe(true);
  });

  it("o modo é um dos que o Estúdio de Vídeo reconhece", () => {
    const estudioDeVideo = readFileSync("src/pages/VideoStudio.tsx", "utf-8");
    expect(estudioDeVideo).toContain(`"${MODO_COM_IA}"`);
  });

  it("o Estúdio realmente lê o parâmetro que o Criativos escreve", () => {
    // As duas pontas pela CONSTANTE, nunca pelo texto: é o texto repetido à
    // mão nos dois lados que sai de sincronia.
    expect(criativos).toContain("caminhoParaAnimar");
    expect(estudio).toContain("PARAMETRO_DA_IMAGEM");
    expect(estudio).not.toContain(`get("${PARAMETRO_DA_IMAGEM}")`);
  });

  it("a imagem chega dentro do endereço montado", () => {
    const url = "https://exemplo.test/criativo.png";
    const caminho = caminhoParaAnimar(url);
    const [rota, busca] = caminho.split("?");
    const params = new URLSearchParams(busca);

    expect(rota).toBe(CAMINHO_DO_ESTUDIO_DE_VIDEO);
    expect(params.get("mode")).toBe(MODO_COM_IA);
    expect(params.get(PARAMETRO_DA_IMAGEM)).toBe(url);
  });

  it("URL com caracteres especiais sobrevive à viagem", () => {
    // Nome de arquivo com acento e espaço é comum; se a codificação falhar, a
    // imagem chega cortada e o Estúdio abre com um link quebrado.
    const url = "https://exemplo.test/pasta com espaço/açaí&pro=1.png";
    const params = new URLSearchParams(caminhoParaAnimar(url).split("?")[1]);
    expect(params.get(PARAMETRO_DA_IMAGEM)).toBe(url);
  });
});

describe("o Estúdio não aceita qualquer coisa vinda da URL", () => {
  // O endereço é editável por qualquer um, e a imagem vai parar num <img> e
  // numa chamada PAGA à API de vídeo. É o mesmo cuidado do logo do kit de
  // marca: esquema conhecido, ou não entra.
  it("aceita http e https", () => {
    expect(imagemAceitavel("https://exemplo.test/a.png")).toBe(true);
    expect(imagemAceitavel("http://exemplo.test/a.png")).toBe(true);
    expect(imagemAceitavel("HTTPS://EXEMPLO.TEST/a.png")).toBe(true);
  });

  it("recusa esquema que não seja http(s), vazio e ausente", () => {
    for (const ruim of [
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "file:///etc/passwd",
      "//exemplo.test/a.png",
      "exemplo.test/a.png",
      "",
      "   ",
      null,
    ]) {
      expect(imagemAceitavel(ruim), `deveria recusar: ${JSON.stringify(ruim)}`).toBe(false);
    }
  });
});

// ============================================================================
// O teste acima confere que os dois arquivos falam da mesma constante. Isso
// pega a discordância de nome, mas não prova que a imagem APARECE.
//
// Este monta o Estúdio de Vídeo de verdade, no endereço que o botão gera, e
// procura a foto no campo de referência. É o que o cliente vê.
// ============================================================================

import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { IdiomaProvider } from "@/contexts/IdiomaContext";
import KieAiVideoSection from "@/components/KieAiVideoSection";

const abrirEm = (endereco: string) =>
  render(
    <MemoryRouter initialEntries={[endereco]}>
      <IdiomaProvider>
        <KieAiVideoSection />
      </IdiomaProvider>
    </MemoryRouter>,
  );

describe("a imagem chega mesmo ao campo de referência", () => {
  it("o endereço que o botão Animar gera carrega a foto", async () => {
    const url = "https://exemplo.test/criativo.png";
    abrirEm(caminhoParaAnimar(url));

    const foto = await screen.findByAltText(/refer/i);
    expect(foto.getAttribute("src")).toBe(url);
  });

  it("sem o parâmetro, o campo continua vazio", () => {
    abrirEm(`${CAMINHO_DO_ESTUDIO_DE_VIDEO}?mode=${MODO_COM_IA}`);
    expect(screen.queryByAltText(/refer/i)).toBeNull();
  });

  it("endereço forjado com javascript: não vira imagem na tela", () => {
    abrirEm(
      `${CAMINHO_DO_ESTUDIO_DE_VIDEO}?mode=${MODO_COM_IA}&${PARAMETRO_DA_IMAGEM}=${encodeURIComponent(
        "javascript:alert(1)",
      )}`,
    );
    expect(screen.queryByAltText(/refer/i)).toBeNull();
  });
});
