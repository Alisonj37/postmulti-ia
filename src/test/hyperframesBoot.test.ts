import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const fonte = readFileSync("workers/hyperframes/src/RenderJob.ts", "utf-8");

/**
 * Padrões da @cloudflare/containers, lidos da biblioteca instalada:
 * TIMEOUT_TO_GET_CONTAINER_SECONDS = 8 e TIMEOUT_TO_GET_PORTS = 20. São os
 * prazos que valem quando ninguém passa cancellationOptions — e é contra eles
 * que esta imagem, que carrega Chromium e FFmpeg, precisa de folga.
 */
const PADRAO_INSTANCIA_MS = 8_000;
const PADRAO_PORTA_MS = 20_000;

function constante(nome: string): number {
  const achado = fonte.match(new RegExp(`const ${nome} = ([^;]+);`));
  if (!achado) throw new Error(`${nome} não existe mais em RenderJob.ts`);
  // "3 * 60 * 1000" e "60_000" são as duas formas usadas no arquivo.
  return Number(new Function(`return ${achado[1].replace(/_/g, "")}`)());
}

describe("partida do container do render", () => {
  it("sobe o container antes de mandar o trabalho, e não por acidente dentro do POST", () => {
    const boot = fonte.indexOf("startAndWaitForPorts");
    const render = fonte.indexOf('new Request("http://container/render"');
    expect(boot).toBeGreaterThan(-1);
    expect(render).toBeGreaterThan(-1);
    // Subir depois de enviar a composição faria a partida lenta consumir o
    // orçamento do render, que é o que precisava deixar de acontecer.
    expect(boot).toBeLessThan(render);
  });

  it("dá à porta muito mais prazo que o padrão de vinte segundos da biblioteca", () => {
    expect(constante("BOOT_PORT_TIMEOUT_MS")).toBeGreaterThan(PADRAO_PORTA_MS * 3);
  });

  it("dá à instância mais prazo que o padrão de oito segundos", () => {
    expect(constante("BOOT_INSTANCE_TIMEOUT_MS")).toBeGreaterThan(PADRAO_INSTANCIA_MS);
  });

  it("mantém a partida menor que o teto do container, para o prazo de fora continuar valendo", () => {
    const boot = constante("BOOT_INSTANCE_TIMEOUT_MS") + constante("BOOT_PORT_TIMEOUT_MS");
    expect(boot).toBeLessThan(constante("CONTAINER_TIMEOUT_MS"));
  });
});
