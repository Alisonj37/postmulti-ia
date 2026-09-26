import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// PERFIL VAZIO NÃO É CONTA APAGADA.
//
// Com "Sites do WordPress" selecionado, o Painel dizia "Nenhuma conta
// conectada" e Contas oferecia "Conectar primeira rede" — parecia que as
// dezenove redes tinham sumido. Elas só estavam em outros perfis.

const estado = {
  kvConfigured: true,
  profiles: [
    { id: "p-sites", name: "Sites do WordPress", color: "#21759b", createdAt: "2026-01-01" },
    { id: "p-tec", name: "Digital Tec", color: "#00c8ff", createdAt: "2026-01-02" },
  ],
  activeProfileId: "p-sites",
  assignments: {
    "zernio:a1": "p-tec",
    "meta:m1": "p-tec",
    "youtube:y1": "p-tec",
    "wordpress:s1": "p-sites",
    "wordpress:s2": "p-sites",
  } as Record<string, string>,
};

const setActiveProfile = vi.fn(async (id: string) => id);

vi.mock("@/services/profilesService", () => ({
  ALL_PROFILES: "all",
  fetchProfiles: vi.fn(async () => estado),
  setActiveProfile: (id: string) => setActiveProfile(id),
}));
vi.mock("@/services/lateService", () => ({ fetchAccounts: vi.fn(async () => []) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import Accounts from "@/pages/Accounts";

function abrir() {
  return render(
    <MemoryRouter>
      <Accounts />
    </MemoryRouter>,
  );
}

describe("aviso de perfil sem redes sociais", () => {
  beforeEach(() => {
    estado.activeProfileId = "p-sites";
    setActiveProfile.mockClear();
  });

  it("diz o nome do perfil e quantas contas estão nos outros, sem contar sites", async () => {
    abrir();
    expect(await screen.findByText("O perfil “Sites do WordPress” não tem redes sociais")).toBeTruthy();
    expect(screen.getByText(/suas 3 contas estão em outros perfis/)).toBeTruthy();
    expect(screen.queryByText("Conectar primeira rede")).toBeNull();
  });

  it("“Ver todos os perfis” troca para todos e recarrega", async () => {
    const recarregar = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, reload: recarregar } });
    try {
      abrir();
      fireEvent.click(await screen.findByText("Ver todos os perfis"));
      await waitFor(() => expect(recarregar).toHaveBeenCalled());
      expect(setActiveProfile).toHaveBeenCalledWith("all");
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: original });
    }
  });

  it("com “Todos os perfis” ativo, o vazio é de verdade e volta o convite para conectar", async () => {
    estado.activeProfileId = "all";
    abrir();
    expect(await screen.findByText("Conectar primeira rede")).toBeTruthy();
    expect(screen.queryByText("Ver todos os perfis")).toBeNull();
  });
});
