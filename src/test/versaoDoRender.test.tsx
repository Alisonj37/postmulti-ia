import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, waitFor } from "@testing-library/react";
import AvisoServidorDeRender from "@/components/AvisoServidorDeRender";
import { getRenderServerHealth } from "@/services/hyperframesService";
import {
  VERSAO_DO_SERVIDOR_DE_RENDER,
  servidorAtualDeRenderPrecisaAtencao,
  servidorDeRenderDesatualizado,
} from "../../cf-shared/hyperframes";

vi.mock("@/services/hyperframesService", () => ({ getRenderServerHealth: vi.fn() }));
const getHealth = vi.mocked(getRenderServerHealth);

describe("versão do servidor de render", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a tela e o servidor esperam a mesma versão", () => {
    const tipos = readFileSync("workers/hyperframes/src/types.ts", "utf-8");
    const doServidor = /VERSAO_DO_SERVIDOR_DE_RENDER = "([^"]+)"/.exec(tipos)?.[1];
    expect(doServidor).toBe(VERSAO_DO_SERVIDOR_DE_RENDER);
  });

  it("o servidor grava a versão em todo registro de render", () => {
    const job = readFileSync("workers/hyperframes/src/RenderJob.ts", "utf-8");
    expect(job).toContain("workerVersion: VERSAO_DO_SERVIDOR_DE_RENDER");
  });

  it("reconhece job histórico sem inferir a versão atual do worker", () => {
    expect(servidorDeRenderDesatualizado({})).toBe(true);
    expect(servidorDeRenderDesatualizado({ workerVersion: "2026-01-01" })).toBe(true);
    expect(servidorDeRenderDesatualizado({ workerVersion: VERSAO_DO_SERVIDOR_DE_RENDER })).toBe(false);
    expect(servidorDeRenderDesatualizado(null)).toBe(false);
  });

  it("avisa quando a instância ativa está atrasada ou indisponível", () => {
    expect(servidorAtualDeRenderPrecisaAtencao({ configured: true, available: true, version: "2026-01-01" })).toBe(true);
    expect(servidorAtualDeRenderPrecisaAtencao({ configured: true, available: false, version: null })).toBe(true);
    expect(servidorAtualDeRenderPrecisaAtencao({ configured: false, available: false, version: null })).toBe(false);
    expect(servidorAtualDeRenderPrecisaAtencao({
      configured: true,
      available: true,
      version: VERSAO_DO_SERVIDOR_DE_RENDER,
    })).toBe(false);
  });

  it("não dá falso positivo por causa de um render antigo quando o worker atual está atualizado", async () => {
    getHealth.mockResolvedValue({
      configured: true,
      available: true,
      version: VERSAO_DO_SERVIDOR_DE_RENDER,
    });
    render(<AvisoServidorDeRender />);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("mostra a falha real quando o endpoint configurado do worker não responde", async () => {
    getHealth.mockResolvedValue({ configured: true, available: false, version: null });
    render(<AvisoServidorDeRender />);
    expect(await screen.findByRole("alert")).not.toBeNull();
  });
});
