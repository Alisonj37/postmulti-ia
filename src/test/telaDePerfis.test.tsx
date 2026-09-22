import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

// CADA PERFIL ABRE SEPARADO.
//
// O cartão do perfil listava TODAS as contas da instalação, com as do perfil
// marcadas e o resto apagado — um editor de atribuição disfarçado de perfil.
// Abrir "Digital Tec" com quatro contas mostrava as trinta, e o perfil
// deixava de parecer um espaço separado.
//
// Atribuir continua possível, mas por uma porta própria.

const PERFIL_A = { id: "p-a", name: "Digital Tec", color: "#00c8ff", createdAt: "2026-01-01" };
const PERFIL_B = { id: "p-b", name: "Vida de Luxo", color: "#E1306C", createdAt: "2026-01-02" };

const META = [
  { id: "m1", label: "NoticiaDigitalTec", igUserId: "" },
  { id: "m2", label: "VidaDeLuxo301", igUserId: "ig2" },
  { id: "m3", label: "SemDono", igUserId: "" },
];

const atribuicoes: Record<string, string> = {
  "meta:m1": PERFIL_A.id,
  "meta:m2": PERFIL_B.id,
};

vi.mock("@/services/profilesService", async () => {
  const real = await vi.importActual<typeof import("../../cf-shared/profiles")>("../../cf-shared/profiles");
  return {
    ALL_PROFILES: "all",
    accountRef: real.accountRef,
    fetchProfiles: vi.fn(async () => ({
      kvConfigured: true,
      profiles: [PERFIL_A, PERFIL_B],
      activeProfileId: "all",
      assignments: { ...atribuicoes },
    })),
    createProfile: vi.fn(),
    renameProfile: vi.fn(),
    deleteProfile: vi.fn(),
    assignAccounts: vi.fn(async () => ({})),
  };
});

vi.mock("@/services/lateService", () => ({ fetchAccounts: vi.fn(async () => []) }));
vi.mock("@/services/metaService", () => ({ fetchMetaAccounts: vi.fn(async () => ({ accounts: META })) }));
vi.mock("@/services/youtubeService", () => ({ fetchYouTubeAccounts: vi.fn(async () => ({ accounts: [] })) }));
vi.mock("@/services/linkedinService", () => ({ fetchLinkedInAccounts: vi.fn(async () => ({ accounts: [] })) }));
vi.mock("@/services/tiktokService", () => ({ fetchTikTokAccounts: vi.fn(async () => ({ accounts: [] })) }));
vi.mock("@/services/wordpressService", () => ({ fetchSites: vi.fn(async () => ({ sites: [] })) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import Profiles from "@/pages/Profiles";

/** O cartão de um perfil, achado pelo título dele. */
async function cartao(nome: string): Promise<HTMLElement> {
  const titulo = await screen.findByRole("heading", { name: nome });
  return titulo.closest("div.glass") as HTMLElement;
}

describe("o cartão mostra só as contas do próprio perfil", () => {
  beforeEach(() => vi.clearAllMocks());

  it("não mostra a conta que pertence a outro perfil", async () => {
    render(<Profiles />);
    const a = await cartao("Digital Tec");

    expect(within(a).getByText("NoticiaDigitalTec")).toBeTruthy();
    expect(within(a).queryByText("VidaDeLuxo301"), "conta do outro perfil vazou").toBeNull();
  });

  it("nem a conta sem perfil nenhum", async () => {
    render(<Profiles />);
    const a = await cartao("Digital Tec");
    expect(within(a).queryByText("SemDono")).toBeNull();
  });

  it("cada perfil mostra a sua, e só a sua", async () => {
    render(<Profiles />);
    const b = await cartao("Vida de Luxo");

    expect(within(b).getByText("VidaDeLuxo301")).toBeTruthy();
    expect(within(b).queryByText("NoticiaDigitalTec")).toBeNull();
  });

  it("a contagem do cabeçalho bate com o que está à vista", async () => {
    render(<Profiles />);
    const a = await cartao("Digital Tec");
    expect(within(a).getByText(/^1 conta$/)).toBeTruthy();
  });
});

describe("a porta de atribuir", () => {
  beforeEach(() => vi.clearAllMocks());

  it("o diálogo mostra a lista completa — é onde ela faz sentido", async () => {
    render(<Profiles />);
    const a = await cartao("Digital Tec");
    fireEvent.click(within(a).getByTitle("Escolher contas para este perfil"));

    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("SemDono")).toBeTruthy();
    expect(within(dialogo).getByText("VidaDeLuxo301")).toBeTruthy();
  });

  it("a conta de outro perfil aparece, mas não deixa clicar", async () => {
    render(<Profiles />);
    const a = await cartao("Digital Tec");
    fireEvent.click(within(a).getByTitle("Escolher contas para este perfil"));

    const dialogo = await screen.findByRole("dialog");
    const chip = within(dialogo).getByText("VidaDeLuxo301").closest("button")!;
    expect(chip.hasAttribute("disabled")).toBe(true);
    expect(chip.getAttribute("title")).toContain("Vida de Luxo");
  });

  it("escolher a conta solta a manda para o perfil", async () => {
    const { assignAccounts } = await import("@/services/profilesService");
    render(<Profiles />);
    const a = await cartao("Digital Tec");
    fireEvent.click(within(a).getByTitle("Escolher contas para este perfil"));

    const dialogo = await screen.findByRole("dialog");
    fireEvent.click(within(dialogo).getByText("SemDono").closest("button")!);

    await waitFor(() => expect(assignAccounts).toHaveBeenCalledWith(["meta:m3"], PERFIL_A.id));
  });
});

describe("tirar do perfil", () => {
  beforeEach(() => vi.clearAllMocks());

  it("o × do chip tira a conta, sem precisar abrir o diálogo", async () => {
    const { assignAccounts } = await import("@/services/profilesService");
    render(<Profiles />);
    const a = await cartao("Digital Tec");

    fireEvent.click(within(a).getByLabelText("Tirar NoticiaDigitalTec de Digital Tec"));

    await waitFor(() => expect(assignAccounts).toHaveBeenCalledWith(["meta:m1"], null));
  });
});
