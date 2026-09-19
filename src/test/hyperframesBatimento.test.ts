import { describe, expect, it } from "vitest";
import { criarBatimento, decorridoLegivel, HEARTBEAT_MS } from "../../workers/hyperframes/container/heartbeat.mjs";

/** Agendador de mentira: o teste dispara o batimento na hora que quiser. */
function relogioControlado() {
  let agora = 0;
  let tarefa: (() => void) | null = null;
  let cancelado = false;
  return {
    opcoes: {
      relogio: () => agora,
      agendar: (fn: () => void) => {
        tarefa = fn;
        return 1 as unknown as ReturnType<typeof setInterval>;
      },
      cancelar: () => {
        cancelado = true;
      },
    },
    avancar(ms: number) {
      agora += ms;
    },
    bater() {
      tarefa?.();
    },
    get cancelado() {
      return cancelado;
    },
  };
}

describe("batimento do render", () => {
  it("avisa sem mandar progresso — a barra não pode dizer que andou", () => {
    // É o ponto central: o endpoint de progresso preserva o percentual quando
    // `progress` não é número. Mandar um número aqui faria o batimento inventar
    // avanço que não houve.
    const avisos: unknown[][] = [];
    const relogio = relogioControlado();
    const batimento = criarBatimento((...args: unknown[]) => avisos.push(args), relogio.opcoes);

    relogio.avancar(15_000);
    relogio.bater();

    expect(avisos).toHaveLength(1);
    expect(avisos[0][2]).toBeUndefined();
    batimento.parar();
  });

  it("repete a última etapa anunciada, com o tempo decorrido", () => {
    const avisos: string[] = [];
    const relogio = relogioControlado();
    const batimento = criarBatimento((texto: string) => avisos.push(texto), relogio.opcoes);

    batimento.avisar("renderizando quadros (66%)", "rendering", 66);
    relogio.avancar(90_000);
    relogio.bater();

    expect(avisos[0]).toBe("renderizando quadros (66%)");
    expect(avisos[1]).toBe("renderizando quadros (66%) · 1min30");
  });

  it("deixa o aviso real passar com o progresso intacto", () => {
    const avisos: unknown[][] = [];
    const batimento = criarBatimento((...args: unknown[]) => avisos.push(args), relogioControlado().opcoes);

    batimento.avisar("finalizando codec", "rendering", 92);

    expect(avisos[0]).toEqual(["finalizando codec", "rendering", 92]);
  });

  it("para de bater quando o render termina", () => {
    const relogio = relogioControlado();
    criarBatimento(() => {}, relogio.opcoes).parar();
    expect(relogio.cancelado).toBe(true);
  });

  it("escreve a duração de um jeito que dá para ver mudando", () => {
    expect(decorridoLegivel(0)).toBe("0s");
    expect(decorridoLegivel(45)).toBe("45s");
    expect(decorridoLegivel(60)).toBe("1min00");
    expect(decorridoLegivel(127)).toBe("2min07");
  });

  it("bate mais rápido do que qualquer prazo consegue expirar", () => {
    // Se o intervalo crescesse até a ordem dos prazos (14 min de captura),
    // o sinal de vida voltaria a ser indistinguível de silêncio.
    expect(HEARTBEAT_MS).toBeLessThanOrEqual(30_000);
  });
});
