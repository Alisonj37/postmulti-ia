import { describe, it, expect, vi, afterEach } from "vitest";
import {
  FACEBOOK_URL,
  copyManualShareText,
  manualShareHasContent,
  openFacebook,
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
