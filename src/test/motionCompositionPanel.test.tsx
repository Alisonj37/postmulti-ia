import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MotionCompositionPanel from "../components/MotionCompositionPanel";
import { generateMotionComposition } from "../services/motionDesignService";
import { validateMotionPreview } from "../lib/motionCompositionPreview";

vi.mock("../contexts/IdiomaContext", () => ({ useIdioma: () => ({ idioma: "pt" }) }));
vi.mock("../components/MediaLibraryPicker", () => ({ default: ({ onPick }: { onPick: (url: string, kind: string) => void }) => <button onClick={() => onPick("https://cdn.example.com/ready.mp4", "video")}>Selecionar vídeo pronto</button> }));
vi.mock("../services/motionDesignService", () => ({ generateMotionComposition: vi.fn() }));
vi.mock("../lib/motionCompositionPreview", () => ({ validateMotionPreview: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const composition = { version: 1 as const, name: "Meu app", markup: '<div id="md-title">Meu app</div>', css: "", timeline: [{ method: "to" as const, target: "#md-title", at: 0, duration: 1, ease: "none", to: { x: 10 } }] };
const result = { composition, html: "<html>generated</html>", aspectRatio: "9:16" as const, durationSeconds: 30 };
const props = () => ({
  input: { aspectRatio: "9:16" as const, durationSeconds: 30 }, current: null,
  draft: { prompt: "Crie meu anúncio", provider: "openrouter" as const, model: "", assets: [] },
  onDraftChange: vi.fn(), onApply: vi.fn(), onUndo: vi.fn(), canUndo: false, disabled: false, revision: "project-a",
});
describe("motion completo por prompt", () => {
  it("envia as cores, as cenas e o movimento de texto escolhidos", async () => {
    const p = { ...props(), draft: { ...props().draft, visual: { background: "#ffffff", text: "#111111", primary: "#123456", accent: "#654321", sceneCount: 5, textReveal: "letters" as const, treatment: "realistic" as const } } };
    vi.mocked(generateMotionComposition).mockResolvedValue(result);
    vi.mocked(validateMotionPreview).mockResolvedValue();
    render(<MotionCompositionPanel {...p} audioControls={<div>Voz disponível</div>} />);
    fireEvent.click(screen.getByText("Criar motion completo"));
    await waitFor(() => expect(p.onApply).toHaveBeenCalled());
    expect(vi.mocked(generateMotionComposition).mock.calls.at(-1)?.[0].visual).toEqual(p.draft.visual);
    expect(screen.getByText("Voz disponível")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Quantidade de cenas"), { target: { value: "3" } });
    expect(p.onDraftChange).toHaveBeenCalledWith(expect.objectContaining({ visual: expect.objectContaining({ sceneCount: 3 }) }));
  });
  it("inclui vídeos prontos escolhidos na biblioteca", () => {
    const p = props();
    render(<MotionCompositionPanel {...p} />);
    fireEvent.click(screen.getByText("Selecionar vídeo pronto"));
    expect(p.onDraftChange).toHaveBeenCalledWith(expect.objectContaining({ assets: [{ name: "Referência 1", kind: "video", url: "https://cdn.example.com/ready.mp4" }] }));
  });
  it("aplica somente depois de validar a timeline real na prévia", async () => {
    const p = props();
    vi.mocked(generateMotionComposition).mockResolvedValue(result);
    let finish!: () => void;
    vi.mocked(validateMotionPreview).mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    render(<MotionCompositionPanel {...p} />);
    fireEvent.click(screen.getByText("Criar motion completo"));
    await waitFor(() => expect(validateMotionPreview).toHaveBeenCalledWith(result.html, 30));
    expect(p.onApply).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(p.onApply).toHaveBeenCalledWith(result));
  });
  it("não sobrescreve o projeto se a prévia falhar", async () => {
    const p = props();
    vi.mocked(generateMotionComposition).mockResolvedValue(result);
    vi.mocked(validateMotionPreview).mockRejectedValue(new Error("Timeline inválida"));
    render(<MotionCompositionPanel {...p} />);
    fireEvent.click(screen.getByText("Criar motion completo"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Timeline inválida"));
    expect(p.onApply).not.toHaveBeenCalled();
  });
  it("descarta a resposta quando outro projeto é aberto durante a geração", async () => {
    const p = props();
    let finish!: (value: typeof result) => void;
    vi.mocked(generateMotionComposition).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { rerender } = render(<MotionCompositionPanel {...p} />);
    fireEvent.click(screen.getByText("Criar motion completo"));
    rerender(<MotionCompositionPanel {...p} revision="project-b" />);
    finish(result);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("O projeto mudou"));
    expect(p.onApply).not.toHaveBeenCalled();
    expect(validateMotionPreview).not.toHaveBeenCalled();
  });
  it("envia a composição atual nos ajustes e oferece restauração", async () => {
    const p = { ...props(), current: composition, canUndo: true };
    vi.mocked(generateMotionComposition).mockResolvedValue(result);
    vi.mocked(validateMotionPreview).mockResolvedValue();
    render(<MotionCompositionPanel {...p} />);
    fireEvent.click(screen.getByText("Ajustar motion atual"));
    await waitFor(() => expect(p.onApply).toHaveBeenCalled());
    expect(vi.mocked(generateMotionComposition).mock.calls.at(-1)?.[0].current).toEqual(composition);
    fireEvent.click(screen.getByText("Voltar à composição anterior"));
    expect(p.onUndo).toHaveBeenCalled();
  });

  it("permite arrastar e soltar animações da biblioteca Motion Presets (Fade-in, Slide-up, Scale-bounce) direto nos elementos", () => {
    const p = {
      ...props(),
      current: {
        version: 1 as const,
        name: "Cena Teste",
        markup: '<div id="md-title">Título Principal</div><div id="md-photo">Foto</div>',
        css: "",
        timeline: [{ method: "to" as const, target: "#md-title", at: 0, duration: 1, ease: "none", to: { x: 10 } }],
      },
    };
    render(<MotionCompositionPanel {...p} />);
    expect(screen.getByLabelText("Motion Presets")).toBeTruthy();

    const slideUpPreset = screen.getByTestId("motion-preset-slide-up");
    const scaleBouncePreset = screen.getByTestId("motion-preset-scale-bounce");
    const fadeInPreset = screen.getByTestId("motion-preset-fade-in");
    expect(fadeInPreset).toBeTruthy();
    expect(slideUpPreset).toBeTruthy();
    expect(scaleBouncePreset).toBeTruthy();

    const titleTarget = screen.getByTestId("motion-target-md-title");
    const photoTarget = screen.getByTestId("motion-target-md-photo");

    fireEvent.dragStart(slideUpPreset);
    fireEvent.dragOver(titleTarget);
    fireEvent.drop(titleTarget);

    expect(p.onApply).toHaveBeenCalledTimes(1);
    const firstResult = vi.mocked(p.onApply).mock.calls[0][0];
    expect(firstResult.composition.timeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          method: "fromTo",
          target: "#md-title",
          ease: "power3.out",
          from: { autoAlpha: 0, y: 56 },
          to: { autoAlpha: 1, y: 0 },
        }),
      ]),
    );
    expect(firstResult.html).toContain("#md-title");

    fireEvent.dragStart(scaleBouncePreset);
    fireEvent.dragOver(photoTarget);
    fireEvent.drop(photoTarget);

    expect(p.onApply).toHaveBeenCalledTimes(2);
    const secondResult = vi.mocked(p.onApply).mock.calls[1][0];
    expect(secondResult.composition.timeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          method: "fromTo",
          target: "#md-photo",
          ease: "back.out",
          from: { autoAlpha: 0, scale: 0.65 },
          to: { autoAlpha: 1, scale: 1 },
        }),
      ]),
    );
  });

  it("permite apagar completamente e digitar ou escolher a quantidade de cenas e a duração", () => {
    const p = props();
    render(<MotionCompositionPanel {...p} />);

    const sceneInput = screen.getByLabelText("Quantidade de cenas") as HTMLInputElement;
    const durationInput = screen.getByLabelText("Duração do motion (s)") as HTMLInputElement;

    // Apaga completamente a quantidade de cenas e digita 6
    fireEvent.change(sceneInput, { target: { value: "" } });
    expect(sceneInput.value).toBe("");
    fireEvent.change(sceneInput, { target: { value: "6" } });
    expect(sceneInput.value).toBe("6");
    expect(p.onDraftChange).toHaveBeenCalledWith(
      expect.objectContaining({ visual: expect.objectContaining({ sceneCount: 6 }) }),
    );

    // Apaga completamente a duração, digita "1" (intermediário) e depois "15"
    fireEvent.change(durationInput, { target: { value: "" } });
    expect(durationInput.value).toBe("");
    fireEvent.change(durationInput, { target: { value: "1" } });
    expect(durationInput.value).toBe("1");
    fireEvent.change(durationInput, { target: { value: "15" } });
    expect(durationInput.value).toBe("15");
    expect(p.onDraftChange).toHaveBeenCalledWith(
      expect.objectContaining({ durationSeconds: 15 }),
    );
  });
});


