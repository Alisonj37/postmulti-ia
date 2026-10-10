import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import MotionAudioControls from "../components/MotionAudioControls";

vi.mock("../contexts/IdiomaContext", () => ({ useIdioma: () => ({ idioma: "pt" }) }));
afterEach(cleanup);
const props = () => ({ text: "Conheça nosso produto", voice: "francisca", url: "", musicUrl: "", seconds: 0, duration: 30, busy: false, disabled: false, onTextChange: vi.fn(), onVoiceChange: vi.fn(), onUrlChange: vi.fn(), onMusicChange: vi.fn(), onGenerate: vi.fn() });

it("permite escolher a voz, gerar e ouvir ou substituir um áudio pronto", () => {
  const p = { ...props(), url: "https://cdn.example.com/voice.mp3" };
  render(<MotionAudioControls {...p} />);
  fireEvent.change(screen.getByLabelText("Voz em português"), { target: { value: "antonio" } });
  expect(p.onVoiceChange).toHaveBeenCalledWith("antonio");
  fireEvent.click(screen.getByText("Gerar voz para o motion"));
  expect(p.onGenerate).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Ouvir narração").getAttribute("src")).toBe(p.url);
  fireEvent.change(screen.getByLabelText("Áudio pronto (URL HTTPS)"), { target: { value: "" } });
  expect(p.onUrlChange).toHaveBeenCalledWith("");
});

it("não gera fala vazia e avisa quando a voz excede a duração", () => {
  render(<MotionAudioControls {...props()} text=" " seconds={45} />);
  expect(screen.getByText("Gerar voz para o motion")).toBeDisabled();
  expect(screen.getByRole("status").textContent).toContain("A voz é maior");
});
