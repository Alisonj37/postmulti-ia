import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import AvisoServidorDeRender from "@/components/AvisoServidorDeRender";
import { VERSAO_DO_SERVIDOR_DE_RENDER, servidorDeRenderDesatualizado } from "../../cf-shared/hyperframes";

// SERVIDOR DE RENDER ATRASADO NÃO PODE SER SILENCIOSO.
//
// Em 2026-09 a tela foi ao ar e o servidor de render ficou duas semanas sem
// publicar: os vídeos em qualidade alta morriam em 92% e ninguém sabia por
// quê. Agora o servidor grava a própria versão em cada render e a tela avisa.

describe("versão do servidor de render", () => {
  it("a tela e o servidor esperam a MESMA versão", () => {
    const tipos = readFileSync("workers/hyperframes/src/types.ts", "utf-8");
    const doServidor = /VERSAO_DO_SERVIDOR_DE_RENDER = "([^"]+)"/.exec(tipos)?.[1];
    expect(doServidor).toBe(VERSAO_DO_SERVIDOR_DE_RENDER);
  });

  it("o servidor grava a versão em todo registro de render", () => {
    const job = readFileSync("workers/hyperframes/src/RenderJob.ts", "utf-8");
    expect(job).toContain("workerVersion: VERSAO_DO_SERVIDOR_DE_RENDER");
  });

  it("render sem versão (servidor antigo) ou com outra versão é desatualizado", () => {
    expect(servidorDeRenderDesatualizado({})).toBe(true);
    expect(servidorDeRenderDesatualizado({ workerVersion: "2026-01-01" })).toBe(true);
    expect(servidorDeRenderDesatualizado({ workerVersion: VERSAO_DO_SERVIDOR_DE_RENDER })).toBe(false);
    expect(servidorDeRenderDesatualizado(null)).toBe(false);
  });

  it("o aviso aparece só quando o servidor está atrasado", () => {
    const { rerender } = render(<AvisoServidorDeRender job={{}} />);
    expect(screen.getByRole("alert").textContent).toContain("92%");
    rerender(<AvisoServidorDeRender job={{ workerVersion: VERSAO_DO_SERVIDOR_DE_RENDER }} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
