import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { isHeavyTool, isWriteTool, handoffFor } from "../../cf-shared/maxTools";
import { recursoDaFerramenta } from "../../cf-shared/recursosDoPlano";

const middleware = readFileSync("functions/_middleware.ts", "utf-8");

describe("cancel_render", () => {
  it("está declarada e ligada ao endpoint de cancelamento", () => {
    expect(middleware).toContain('name: "cancel_render"');
    expect(middleware).toContain('return toolHyperframes(env, origin, `render/${String(args.job_id)}/cancel`, "POST");');
  });

  it("roda no chat do agente, em vez de mandar o usuário para uma tela", () => {
    // É o ponto da ferramenta: quem diagnostica um render morto pelo agente
    // precisa poder PARÁ-LO ali mesmo. Mandar para uma tela devolveria a
    // situação que ela existe para resolver — ver só, sem poder agir.
    expect(isWriteTool("cancel_render")).toBe(false);
    expect(isHeavyTool("cancel_render")).toBe(false);
    expect(handoffFor("cancel_render")).toBeNull();
  });

  it("não é mais trancada no plano do que a ferramenta que inicia o render", () => {
    // Poder começar e não poder parar deixaria o usuário preso numa cascata de
    // retentativas que ele mesmo disparou.
    expect(recursoDaFerramenta("cancel_render")).toBe(recursoDaFerramenta("render_video"));
  });
});
