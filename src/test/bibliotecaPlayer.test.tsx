import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// ASSISTIR SEM BAIXAR.
//
// A biblioteca mostrava o primeiro quadro do vídeo e mais nada: o <video> do
// grid não tinha `controls`. Para ver o que o aplicativo tinha gerado, a única
// saída era baixar o arquivo para a galeria do aparelho.
//
// Estes testes são sobre a peça que faltava — um player dentro da tela — e
// sobre as duas coisas que a fazem funcionar num celular: `controls` de
// verdade e `playsInline`, sem o qual o Safari do iPhone toma a tela inteira e
// sai do aplicativo.

const VIDEO = {
  id: "v1",
  url: "https://origem.exemplo/filme.mp4",
  storedUrl: "https://app.exemplo/copia/filme.mp4",
  kind: "video" as const,
  title: "Vídeo do lançamento",
  createdAt: new Date().toISOString(),
};

const IMAGEM = {
  id: "i1",
  url: "https://origem.exemplo/foto.png",
  kind: "image" as const,
  title: "Foto do produto",
  createdAt: new Date().toISOString(),
};

vi.mock("@/services/mediaLibraryService", async () => {
  const real = await vi.importActual<typeof import("../../cf-shared/mediaLibrary")>(
    "../../cf-shared/mediaLibrary",
  );
  return {
    bestUrl: real.bestUrl,
    withoutCopy: real.withoutCopy,
    listMedia: vi.fn(async () => ({ items: [VIDEO, IMAGEM], storageReady: true })),
    deleteMedia: vi.fn(),
    copyToStorage: vi.fn(),
    saveMedia: vi.fn(),
    renameMedia: vi.fn(),
    moveMedia: vi.fn(),
  };
});

vi.mock("@/services/cloudinaryService", () => ({ uploadMedia: vi.fn() }));
vi.mock("@/services/smartCropService", () => ({ reformatImage: vi.fn(), SMART_CROP_FORMATS: {} }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));

import MediaLibrary from "@/pages/MediaLibrary";

/** O <video> do player — o que tem `controls`, e não a miniatura do grid. */
function playerDeVideo(): HTMLVideoElement | null {
  return document.querySelector("video[controls]");
}

async function abrirPrimeiro(nome: RegExp) {
  render(<MediaLibrary />);
  const cartao = await screen.findByRole("button", { name: nome });
  fireEvent.click(cartao);
  return cartao;
}

describe("assistir dentro da biblioteca", () => {
  beforeEach(() => vi.clearAllMocks());

  it("clicar na miniatura de um vídeo abre um player com controles", async () => {
    expect(playerDeVideo()).toBeNull();
    await abrirPrimeiro(/assistir/i);
    await waitFor(() => expect(playerDeVideo()).not.toBeNull());
  });

  it("o player toca embutido — sem isso o iPhone sai do aplicativo", async () => {
    await abrirPrimeiro(/assistir/i);
    await waitFor(() => expect(playerDeVideo()).not.toBeNull());
    // `playsInline` chega ao DOM como atributo; a propriedade do elemento é a
    // leitura que vale, porque é ela que o Safari consulta.
    expect(playerDeVideo()!.hasAttribute("playsinline")).toBe(true);
  });

  it("o player usa a cópia guardada, não o link da origem", async () => {
    // A origem expira o link e barra quem não é o site dela. A cópia no
    // domínio do próprio aplicativo é a que toca.
    await abrirPrimeiro(/assistir/i);
    await waitFor(() => expect(playerDeVideo()).not.toBeNull());
    expect(playerDeVideo()!.getAttribute("src")).toBe(VIDEO.storedUrl);
  });

  it("a miniatura do grid continua sem controles — o play é do player", async () => {
    render(<MediaLibrary />);
    await screen.findByRole("button", { name: /assistir/i });
    const miniaturas = [...document.querySelectorAll("video")].filter((v) => !v.hasAttribute("controls"));
    expect(miniaturas.length).toBe(1);
  });

  it("imagem abre em tamanho grande, e não como vídeo", async () => {
    await abrirPrimeiro(/tamanho grande|view large/i);
    await waitFor(() => {
      const grandes = [...document.querySelectorAll("img")].filter(
        (i) => i.getAttribute("src") === IMAGEM.url && i.className.includes("max-h-"),
      );
      expect(grandes.length).toBe(1);
    });
    expect(playerDeVideo()).toBeNull();
  });

  it("quando o arquivo não toca, oferece abrir numa aba em vez de tela vazia", async () => {
    await abrirPrimeiro(/assistir/i);
    await waitFor(() => expect(playerDeVideo()).not.toBeNull());

    fireEvent.error(playerDeVideo()!);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /aba nova|new tab/i })).toBeTruthy();
    });
    expect(playerDeVideo()).toBeNull();
  });
});
