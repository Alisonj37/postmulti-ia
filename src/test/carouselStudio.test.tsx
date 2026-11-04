import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import CarouselTemplateGallery from "@/components/CarouselTemplateGallery";
import { DESIGN_THEMES } from "../../cf-shared/carouselDesign";

const mocks = vi.hoisted(() => ({ publish: vi.fn(), createPost: vi.fn(), accounts: [] as { _id: string; platform: string }[] }));
vi.mock("@/components/ManualProfileShare", () => ({ default: ({ media }: { media: { url: string }[] }) => <output data-testid="manual-media">{media.map((m) => m.url).join(",")}</output> }));
vi.mock("@/components/ModelSelector", () => ({ default: () => null, getStoredModel: () => "test" }));
vi.mock("@/components/AccountSelector", () => ({ default: ({ onChange }: { onChange: (ids: string[]) => void }) => <button onClick={() => onChange(["ig1"])}>Conta Zernio</button> }));
vi.mock("@/components/DirectAccountSelector", () => ({ default: ({ onSelectedChange }: { onSelectedChange: (ids: string[]) => void }) => <button onClick={() => onSelectedChange(["meta:1"])}>Conta direta</button> }));
vi.mock("@/components/ImageGeneratorPanel", () => ({ default: () => null }));
vi.mock("@/components/KieAiComposeSection", () => ({ default: () => null }));
vi.mock("@/components/AiHistoryPanel", () => ({ default: () => null }));
vi.mock("@/hooks/useAiHistory", () => ({ useAiHistory: () => ({ history: [], addEntry: vi.fn(), removeEntry: vi.fn(), clearHistory: vi.fn() }) }));
vi.mock("@/services/apiKeyService", () => ({ getApiKey: () => "" }));
vi.mock("@/services/aiService", async (importOriginal) => ({ ...await importOriginal<typeof import("@/services/aiService")>(), AI_MODELS: [{ id: "test", label: "Test" }], generateContent: vi.fn(), generateArticlePost: vi.fn(), generateRaw: vi.fn() }));
vi.mock("@/services/lateService", () => ({
  isLateConfigured: () => true, fetchAccounts: async () => mocks.accounts,
  isCarouselPost: (types: Record<string, string>) => Object.values(types).some((v) => v.endsWith("-carousel")),
  createPost: (...args: unknown[]) => mocks.createPost(...args), uploadMedia: vi.fn(),
  cleanExternalMediaUrl: (url: string) => url, getPreUploadedMediaUrl: () => undefined,
}));
vi.mock("@/services/directPublish", () => ({
  fetchDirectAccounts: async () => ({ meta: [{ id: "1", label: "Minha conta" }], youtube: [], linkedin: [] }),
  publishToDirectTargets: (...args: unknown[]) => mocks.publish(...args),
}));
vi.mock("@/components/CarouselBuilder", () => ({ default: function MockCarouselBuilder({ onSlidesReady, onImageUrlsChange }: { onSlidesReady: (slides: unknown[]) => void; onImageUrlsChange: (urls: string[]) => void }) {
  const [draft, setDraft] = useState("");
  return <div><input aria-label="Tema do carrossel" value={draft} onChange={(e) => setDraft(e.target.value)} /><button onClick={() => {
    onSlidesReady([{ type: "cover", title: "Capa" }, { type: "cta", title: "Fim" }]);
    onImageUrlsChange(["https://cdn.test/cover.png", "https://cdn.test/cta.png"]);
  }}>Simular slides prontos</button></div>;
} }));
import Compose from "@/pages/Compose";

beforeEach(() => {
  localStorage.setItem("pmia_auto_hashtags", "false");
  mocks.accounts = [];
  mocks.publish.mockReset().mockResolvedValue([{ ok: true, label: "Conta", detail: "OK" }]);
  mocks.createPost.mockReset().mockResolvedValue({});
  Element.prototype.scrollIntoView = vi.fn();
});

function openCompose() { return render(<MemoryRouter><Compose /></MemoryRouter>); }
function openStudio() { fireEvent.click(screen.getByRole("button", { name: /Carrossel profissional/ })); }

describe("carrossel no Criar Post", { timeout: 30000 }, () => {
  it("abre sem perfil ou formato escolhido e preserva o rascunho ao alternar", async () => {
    openCompose();
    openStudio();
    fireEvent.change(screen.getByLabelText("Tema do carrossel"), { target: { value: "Meu projeto" } });
    fireEvent.click(screen.getByText("Simular slides prontos"));
    expect(screen.getByTestId("manual-media")).toHaveTextContent("https://cdn.test/cover.png,https://cdn.test/cta.png");
    fireEvent.click(screen.getByRole("button", { name: /Post ou vídeo/ }));
    expect(screen.getByTestId("manual-media")).toBeEmptyDOMElement();
    expect(screen.getByLabelText("Tema do carrossel")).not.toBeVisible();
    openStudio();
    expect(screen.getByLabelText("Tema do carrossel")).toHaveValue("Meu projeto");
    expect(screen.getByRole("button", { name: "Publicar Agora" })).toBeDisabled();
    await screen.findByText("Conta direta");
  });
  it("envia os slides prontos, na ordem, para contas diretas sem anexos adicionais", async () => {
    openCompose();
    fireEvent.click(await screen.findByText("Conta direta"));
    openStudio();
    fireEvent.change(screen.getByPlaceholderText(/Escreva seu post/), { target: { value: "Um post de exemplo" } });
    expect(screen.getByRole("button", { name: "Publicar Agora" })).toBeDisabled();
    fireEvent.click(screen.getByText("Simular slides prontos"));
    fireEvent.click(screen.getByRole("button", { name: "Publicar Agora" }));
    await waitFor(() => expect(mocks.publish).toHaveBeenCalledWith(expect.objectContaining({ media: [
      { url: "https://cdn.test/cover.png", type: "image" }, { url: "https://cdn.test/cta.png", type: "image" },
    ] })));
  });
  it("publica pelo Zernio com os slides como mídia mesmo sem imagem avulsa", async () => {
    mocks.accounts = [{ _id: "ig1", platform: "instagram" }];
    openCompose();
    await screen.findByText("Conta direta");
    fireEvent.click(screen.getByText("Conta Zernio"));
    openStudio();
    fireEvent.change(screen.getByPlaceholderText(/Escreva seu post/), { target: { value: "Um post de exemplo" } });
    fireEvent.click(screen.getByText("Simular slides prontos"));
    expect(screen.getByRole("button", { name: "Publicar Agora" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Publicar Agora" }));
    await waitFor(() => expect(mocks.createPost).toHaveBeenCalledWith(expect.objectContaining({ postType: "carousel", carouselImageUrls: ["https://cdn.test/cover.png", "https://cdn.test/cta.png"] })));
  });
});

describe("galeria de modelos", { timeout: 30000 }, () => {
  function Gallery() {
    const [value, setValue] = useState("design:noir");
    return <CarouselTemplateGallery value={value} onChange={setValue} themes={DESIGN_THEMES} accentColor="#00c8ff" />;
  }
  it("mostra todas as famílias, filtra sem acentos e seleciona uma prévia real", () => {
    render(<Gallery />);
    expect(screen.getByRole("button", { name: /Moderno Fundo/ })).toBeVisible();
    fireEvent.change(screen.getByLabelText("Buscar modelo ou estilo"), { target: { value: "ambar" } });
    fireEvent.click(screen.getByRole("button", { name: /Âmbar Didático/ }));
    expect(screen.getByRole("status")).toHaveTextContent("Âmbar Didático");
    expect(screen.getByTitle("Capa")).toHaveAttribute("sandbox", "");
    expect(screen.getByTitle("Capa").getAttribute("srcdoc")).toContain("Ideias");
    expect(screen.getByTitle("Capa")).toHaveAttribute("height", "270");
    fireEvent.change(screen.getByLabelText("Buscar modelo ou estilo"), { target: { value: "zzzzzz" } });
    fireEvent.click(screen.getByText("Limpar filtros"));
    fireEvent.click(within(screen.getByLabelText("Categorias de modelos")).getByText("Meus templates"));
    fireEvent.click(screen.getByRole("button", { name: /Meus templates \(MarkupGo\)/ }));
    expect(screen.queryByTitle("Capa")).not.toBeInTheDocument();
    expect(screen.getByText(/A prévia dos seus templates/)).toBeVisible();
  });
});
