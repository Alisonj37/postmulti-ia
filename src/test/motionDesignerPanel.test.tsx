import { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";
import MotionDesignerPanel from "../components/MotionDesignerPanel";
import { DEFAULT_MOTION_DESIGN, type MotionDesign } from "../../cf-shared/motionDesign";
import { listMotionProfiles, saveMotionProfile } from "../services/motionDesignService";
vi.mock("../services/motionDesignService", () => ({ listMotionProfiles: vi.fn(), saveMotionProfile: vi.fn(), deleteMotionProfile: vi.fn(), generateMotionDesign: vi.fn() }));
afterEach(cleanup);
function Harness() {
  const [design, setDesign] = useState<MotionDesign | null>(null);
  return <><MotionDesignerPanel value={design} onChange={setDesign} /><output data-testid="design">{JSON.stringify(design)}</output></>;
}
describe("painel Motion Designer", () => {
  it("permite personalizar a marca, digitar um nome com espaços e voltar ao padrão", () => {
    render(<Harness />);
    fireEvent.click(screen.getByLabelText("Usar estilo personalizado"));
    fireEvent.change(screen.getByLabelText("Nome do estilo"), { target: { value: "Minha " } });
    expect((screen.getByLabelText("Nome do estilo") as HTMLInputElement).value).toBe("Minha ");
    fireEvent.change(screen.getByLabelText("Cor principal"), { target: { value: "#ff0000" } });
    expect(screen.getByTestId("design").textContent).toContain('"primary":"#ff0000"');
    fireEvent.click(screen.getByLabelText("Usar estilo personalizado"));
    expect(screen.getByTestId("design").textContent).toBe("null");
  });
  it("salva e reaplica um perfil carregado da conta", async () => {
    const profile = { id: "brand-1", design: { ...DEFAULT_MOTION_DESIGN, name: "Minha marca", primary: "#00ff00" }, updatedAt: "2026-09-30T00:00:00Z" };
    vi.mocked(listMotionProfiles).mockResolvedValue({ profiles: [profile] });
    vi.mocked(saveMotionProfile).mockResolvedValue({ profile });
    render(<Harness />);
    fireEvent.click(screen.getByText("Carregar meus estilos"));
    await waitFor(() => expect(screen.getByLabelText("Meus estilos")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Meus estilos"), { target: { value: "brand-1" } });
    expect(screen.getByTestId("design").textContent).toContain('"primary":"#00ff00"');
    fireEvent.click(screen.getByText("Salvar novo estilo"));
    await waitFor(() => expect(saveMotionProfile).toHaveBeenCalledWith(profile.design));
    await waitFor(() => expect(screen.getByText("Novo estilo salvo na sua conta.")).toBeTruthy());
  });
});
