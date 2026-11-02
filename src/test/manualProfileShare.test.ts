import { describe, it, expect, vi, afterEach } from "vitest";
import {
  FACEBOOK_URL,
  copyManualShareText,
  downloadManualShareMedia,
  manualShareHasContent,
  mediaFileName,
  openFacebook,
  shareManualShareMedia,
} from "../services/manualProfileShare";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("manualShareHasContent", () => {
  it("vazio não tem o que compartilhar", () => {
    expect(manualShareHasContent("", [])).toBe(false);
    expect(manualShareHasContent("   ", [])).toBe(false);
  });

  it("só texto já basta", () => {
    expect(manualShareHasContent("Lançamos o fone novo.", [])).toBe(true);
  });

  it("só mídia já basta", () => {
    expect(manualShareHasContent("", [{ url: "https://exemplo.com/foto.jpg", type: "image" }])).toBe(true);
  });
});

describe("openFacebook", () => {
  it("abre o Facebook, sem pré-preencher nada", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    // window.open é chamado pelo serviço através do global window.
    openFacebook();
    expect(open).toHaveBeenCalledWith(FACEBOOK_URL, "_blank", "noopener,noreferrer");
    vi.unstubAllGlobals();
  });
});

describe("mediaFileName", () => {
  it("usa o nome da URL quando ela tem extensão", () => {
    expect(mediaFileName("https://exemplo.com/video.mp4?x=1", "video", 0)).toBe("video.mp4");
  });

  it("usa nome genérico para blob URL", () => {
    expect(mediaFileName("blob:https://exemplo.com/abc", "video", 1)).toBe("video-2.mp4");
    expect(mediaFileName("blob:https://exemplo.com/abc", "image", 0)).toBe("midia-1.jpg");
  });
});

describe("downloadManualShareMedia", () => {
  it("sem blob, abre o link e devolve false", async () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("CORS")));
    await expect(
      downloadManualShareMedia({ url: "https://exemplo.com/video.mp4", type: "video" }, 0),
    ).resolves.toBe(false);
    expect(open).toHaveBeenCalledWith("https://exemplo.com/video.mp4", "_blank", "noopener,noreferrer");
    vi.unstubAllGlobals();
  });
});

describe("shareManualShareMedia", () => {
  it("sem navigator.share, é não suportado", async () => {
    const nav = navigator as Navigator & { share?: unknown };
    const original = nav.share;
    // @ts-expect-error removendo share para o teste
    delete nav.share;
    await expect(shareManualShareMedia("oi", [])).resolves.toBe("unsupported");
    if (original) nav.share = original as Navigator["share"];
  });
});

describe("copyManualShareText", () => {
  it("texto vazio não copia", async () => {
    await expect(copyManualShareText("   ")).resolves.toBe(false);
  });

  it("usa a Clipboard API quando disponível", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await expect(copyManualShareText("Lançamos o fone novo.")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("Lançamos o fone novo.");
  });
});
