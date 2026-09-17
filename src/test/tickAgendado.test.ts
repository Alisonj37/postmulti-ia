import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  ROTAS_DO_TICK,
  baterOTick,
  enderecoDoApp,
  horaDeBater,
} from "../../cf-shared/tickAgendado";

// O RELÓGIO SAIU DO GITHUB ACTIONS.
//
// Rodava com `*/5 * * * *` num repositório PRIVADO, onde minuto de Actions é
// cobrado com mínimo de um minuto por execução: 288 execuções por dia, cerca
// de 8.600 minutos por mês contra 2.000 da conta gratuita. Quando a cota
// acabava o GitHub recusava começar o job — falha em dois segundos, sem runner
// e sem passo nenhum — e mandava um e-mail a cada rodada.
//
// Agora pega carona no cron do Worker, que roda de minuto em minuto. O que
// estes testes protegem é o que muda com isso: quem decide a hora, e o que
// acontece quando nada está configurado.

const em = (hora: string) => new Date(`2026-09-17T${hora}:00.000Z`);

describe("quem decide a hora", () => {
  it("bate de cinco em cinco minutos, não a cada minuto", () => {
    // O gatilho do Worker é de minuto em minuto; o filtro é este.
    expect(horaDeBater(em("10:00"))).toBe(true);
    expect(horaDeBater(em("10:05"))).toBe(true);
    expect(horaDeBater(em("10:55"))).toBe(true);
    for (const minuto of ["10:01", "10:02", "10:03", "10:04", "10:59"]) {
      expect(horaDeBater(em(minuto)), `${minuto} não devia bater`).toBe(false);
    }
  });

  it("fora da hora não chama rota nenhuma", async () => {
    const buscar = vi.fn();
    const r = await baterOTick({ CRON_SECRET: "s", APP_URL: "https://app.x" }, em("10:03"), buscar as never);
    expect(r.pulou).toBe("fora-da-hora");
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe("quando não está configurado", () => {
  it("sem segredo sai quieto, sem chamar nada", async () => {
    // Sair quieto é de propósito: era o barulho a cada rodada que treinava
    // quem recebia a ignorar o alerta.
    const buscar = vi.fn();
    const r = await baterOTick({ APP_URL: "https://app.x" }, em("10:00"), buscar as never);
    expect(r.pulou).toBe("sem-segredo");
    expect(buscar).not.toHaveBeenCalled();
  });

  it("sem endereço também sai quieto", async () => {
    const buscar = vi.fn();
    const r = await baterOTick({ CRON_SECRET: "s" }, em("10:00"), buscar as never);
    expect(r.pulou).toBe("sem-endereco");
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe("o endereço do aplicativo", () => {
  it("usa APP_URL quando existe, sem a barra do fim", () => {
    expect(enderecoDoApp({ APP_URL: "https://app.x/" })).toBe("https://app.x");
  });

  it("na falta dela, tira o /mcp-server da MCP_URL", () => {
    // Evita pedir ao dono mais uma variável para dizer o que já está dito.
    expect(enderecoDoApp({ MCP_URL: "https://app.x/mcp-server" })).toBe("https://app.x");
  });

  it("devolve nulo quando não há nenhuma das duas", () => {
    expect(enderecoDoApp({})).toBeNull();
    expect(enderecoDoApp({ MCP_URL: "não é url" })).toBeNull();
  });
});

describe("a batida", () => {
  const ok = () => Promise.resolve(new Response("", { status: 200 }));

  it("chama as duas rotas, com o segredo no cabeçalho", async () => {
    const buscar = vi.fn<typeof fetch>(ok as unknown as typeof fetch);
    await baterOTick({ CRON_SECRET: "segredo", APP_URL: "https://app.x" }, em("10:00"), buscar as never);

    expect(buscar).toHaveBeenCalledTimes(ROTAS_DO_TICK.length);
    for (const rota of ROTAS_DO_TICK) {
      const chamada = buscar.mock.calls.find((c) => String(c[0]).endsWith(rota));
      expect(chamada, `faltou chamar ${rota}`).toBeTruthy();
      const opcoes = chamada![1] as RequestInit;
      expect(opcoes.method).toBe("POST");
      expect((opcoes.headers as Record<string, string>)["X-Cron-Secret"]).toBe("segredo");
    }
  });

  it("a segunda rota é chamada mesmo quando a primeira falha", async () => {
    // Um DM travado não pode impedir que post novo do Instagram seja repostado.
    const buscar = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("rede caiu"))
      .mockImplementation(ok as unknown as typeof fetch);

    const r = await baterOTick({ CRON_SECRET: "s", APP_URL: "https://app.x" }, em("10:00"), buscar as never);

    expect(buscar).toHaveBeenCalledTimes(2);
    expect(r.rotas![0]).toMatchObject({ status: null, erro: "rede caiu" });
    expect(r.rotas![1].status).toBe(200);
  });

  it("não lança nem quando tudo falha — derrubaria as automações dos clientes", async () => {
    const buscar = vi.fn<typeof fetch>().mockRejectedValue(new Error("tudo caiu"));
    await expect(
      baterOTick({ CRON_SECRET: "s", APP_URL: "https://app.x" }, em("10:00"), buscar as never),
    ).resolves.toBeTruthy();
  });
});

describe("o workflow do GitHub não agenda mais nada", () => {
  const yml = readFileSync(".github/workflows/process-comment-queue.yml", "utf-8");

  it("não tem gatilho `schedule`", () => {
    // Em repositório privado cada execução custa um minuto cheio. Um cron de
    // cinco em cinco minutos torrava a cota e virava e-mail de falha.
    expect(yml).not.toMatch(/^\s*schedule:/m);
    expect(yml).not.toMatch(/cron:/);
  });

  it("o disparo manual continua, para testar a configuração", () => {
    expect(yml).toMatch(/workflow_dispatch/);
  });
});

describe("o Worker é quem bate agora", () => {
  const worker = readFileSync("workers/content-automation/src/index.ts", "utf-8");

  it("o `scheduled` do Worker CHAMA o tick", () => {
    // Sem tirar o import, `toContain("baterOTick")` passava com a chamada
    // apagada — a linha do import bastava. O que importa é a chamada.
    const semImports = worker
      .split("\n")
      .filter((linha) => !linha.trimStart().startsWith("import"))
      .join("\n");
    expect(semImports, "o Worker importa o tick mas não o chama").toMatch(/baterOTick\s*\(/);
  });

  it("e o cron do Worker roda com frequência suficiente para o filtro de 5 minutos", () => {
    // O filtro é `minuto % 5`. Se o Worker só disparasse de hora em hora, ele
    // quase nunca casaria — a trava e o gatilho precisam combinar.
    const toml = readFileSync("workers/content-automation/wrangler.toml", "utf-8");
    expect(toml).toMatch(/crons\s*=\s*\[\s*"\*\s+\*\s+\*\s+\*\s+\*"/);
  });
});
