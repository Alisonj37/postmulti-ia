import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";
import { looksLikeVideoUrl } from "../../cf-shared/postTypeInference";

// A PRÉVIA DO CRIAR POST FICAVA PRETA.
//
// O vídeo escolhido no aparelho era lido inteiro como base64 e guardado como
// `data:video/mp4;base64,...`. Quem decide "é vídeo?" olhava a EXTENSÃO da URL
// — e uma URL `data:` não tem extensão. O vídeo ia parar dentro de um <img>,
// que não sabe tocar vídeo: caixa preta.

vi.mock("@/services/lateService", () => ({ uploadMedia: vi.fn(async () => "https://app.x/media/foto.png") }));
vi.mock("@/services/mediaLibraryService", () => ({ rememberMedia: vi.fn() }));
vi.mock("@/components/CoverGeneratorDialog", () => ({ default: () => null }));
vi.mock("@/components/SocialCardDialog", () => ({ default: () => null }));
vi.mock("@/components/MediaLibraryPicker", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import ImageGeneratorPanel from "@/components/ImageGeneratorPanel";

let contador = 0;
beforeEach(() => {
  contador = 0;
  URL.createObjectURL = vi.fn(() => `blob:https://app.x/video-${++contador}`);
  URL.revokeObjectURL = vi.fn();
});

/** O painel com estado de verdade, como o Criar Post o usa. */
function Painel() {
  const [images, setImages] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  return (
    <ImageGeneratorPanel
      content="post"
      modelId=""
      postTypes={{ instagram: "ig-reel" }}
      activePlatformKeys={["instagram"]}
      images={images}
      onImagesChange={setImages}
      imageFile={file}
      onImageFileChange={setFile}
    />
  );
}

const enviar = (container: HTMLElement, arquivos: File[]) => {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: arquivos } });
};

const video = () => new File([new Uint8Array(16)], "filme.mp4", { type: "video/mp4" });
const foto = () => new File([new Uint8Array(16)], "foto.png", { type: "image/png" });

describe("prévia do vídeo enviado do aparelho", () => {
  it("é desenhada num <video>, e não num <img>", async () => {
    const { container } = render(<Painel />);
    enviar(container, [video()]);

    await waitFor(() => expect(container.querySelector("video[controls]")).not.toBeNull());
    expect(container.querySelector('img[alt^="Preview"]')).toBeNull();
  });

  it("aponta para o arquivo com blob:, sem copiar o vídeo inteiro em base64", async () => {
    // Ler 50 MB de vídeo como texto é o que fazia o celular desistir de desenhar.
    const lerComoTexto = vi.spyOn(FileReader.prototype, "readAsDataURL");
    const { container } = render(<Painel />);
    enviar(container, [video()]);

    await waitFor(() => expect(container.querySelector("video[controls]")).not.toBeNull());
    expect(container.querySelector("video[controls]")!.getAttribute("src")).toMatch(/^blob:/);
    expect(lerComoTexto).not.toHaveBeenCalled();
  });

  it("toca embutido no iPhone", async () => {
    const { container } = render(<Painel />);
    enviar(container, [video()]);
    await waitFor(() => expect(container.querySelector("video[controls]")).not.toBeNull());
    expect(container.querySelector("video[controls]")!.hasAttribute("playsinline")).toBe(true);
  });

  it("quando não carrega, avisa em vez de deixar a caixa preta", async () => {
    const { container, findByText } = render(<Painel />);
    enviar(container, [video()]);
    await waitFor(() => expect(container.querySelector("video[controls]")).not.toBeNull());

    fireEvent.error(container.querySelector("video[controls]")!);

    expect(await findByText(/não conseguiu mostrar esta prévia/)).toBeTruthy();
  });

  it("trocar o vídeo libera o endereço do anterior", async () => {
    const { container } = render(<Painel />);
    enviar(container, [video()]);
    await waitFor(() => expect(container.querySelector("video[controls]")).not.toBeNull());
    enviar(container, [video()]);

    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:https://app.x/video-1"));
  });

  it("imagens adicionadas depois tiram o vídeo local da lista a publicar", async () => {
    // O blob: só existe neste navegador. Se ficasse na lista, iria para a rede
    // social como se fosse endereço público.
    const { container } = render(<Painel />);
    enviar(container, [video()]);
    await waitFor(() => expect(container.querySelector("video[controls]")).not.toBeNull());

    enviar(container, [foto()]);

    await waitFor(() => expect(container.querySelector('img[alt^="Preview"]')).not.toBeNull());
    expect(container.innerHTML).not.toContain("blob:https://app.x/video-1");
  });
});

describe("prévia da imagem", () => {
  it("é desenhada inteira, com a altura mandando — sem fatiar o 9:16", async () => {
    const { container } = render(<Painel />);
    enviar(container, [foto()]);

    const img = await waitFor(() => {
      const el = container.querySelector('img[alt^="Preview"]');
      expect(el).not.toBeNull();
      return el as HTMLImageElement;
    });
    expect(img.className).toContain("max-h-");
    expect(img.className).toContain("w-auto");
    expect(img.className).not.toMatch(/aspect-/);
  });
});

describe("looksLikeVideoUrl", () => {
  it("reconhece data:video, que não tem extensão", () => {
    expect(looksLikeVideoUrl("data:video/mp4;base64,AAAA")).toBe(true);
    expect(looksLikeVideoUrl("data:image/png;base64,AAAA")).toBe(false);
  });
});
