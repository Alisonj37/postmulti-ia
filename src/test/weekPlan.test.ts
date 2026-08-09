import { describe, it, expect } from "vitest";
import {
  DEFAULT_SCHEDULE,
  daysLeftInWeek,
  groupByDay,
  planWeek,
  startOfWeek,
  weekDays,
  type PlanItem,
} from "../../cf-shared/weekPlan";

/** Segunda-feira, 10 de agosto de 2026, 09:00 no relógio local. */
const SEGUNDA = new Date(2026, 7, 10, 9, 0, 0);

function item(id: string, channel: PlanItem["channel"]): PlanItem {
  return { id, channel, text: `Texto ${id}` };
}

describe("startOfWeek", () => {
  it("volta para a segunda-feira", () => {
    const q = new Date(2026, 7, 12, 23, 30); // quarta
    const s = startOfWeek(q);
    expect(s.getDay()).toBe(1);
    expect(s.getDate()).toBe(10);
    expect(s.getHours()).toBe(0);
  });

  it("domingo pertence à semana que já começou, não à de amanhã", () => {
    // O erro clássico do getDay(): domingo é 0 e "voltar 0 dias" jogaria a
    // semana toda para a frente.
    const domingo = new Date(2026, 7, 16);
    expect(startOfWeek(domingo).getDate()).toBe(10);
  });

  it("segunda-feira é o próprio dia", () => {
    expect(startOfWeek(new Date(2026, 7, 10, 18)).getDate()).toBe(10);
  });

  it("atravessa a virada de mês", () => {
    const s = startOfWeek(new Date(2026, 8, 2)); // quarta, 2 de setembro
    expect(s.getMonth()).toBe(7);
    expect(s.getDate()).toBe(31);
  });
});

describe("daysLeftInWeek", () => {
  it("conta o próprio dia", () => {
    expect(daysLeftInWeek(new Date(2026, 7, 10))).toBe(7); // segunda
    expect(daysLeftInWeek(new Date(2026, 7, 14))).toBe(3); // sexta
  });

  it("domingo é o último dia da semana, não o primeiro", () => {
    // Se domingo devolvesse 7, a agenda abriria numa semana que acabou hoje.
    expect(daysLeftInWeek(new Date(2026, 7, 16))).toBe(1);
  });
});

describe("weekDays", () => {
  it("sete dias seguidos a partir do início", () => {
    const dias = weekDays(startOfWeek(SEGUNDA));
    expect(dias).toHaveLength(7);
    expect(dias.map((d) => d.getDay())).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });
});

describe("planWeek", () => {
  const weekStart = startOfWeek(SEGUNDA);

  it("distribui em horários diferentes em vez de empilhar tudo junto", () => {
    const r = planWeek([item("a", "instagram"), item("b", "instagram"), item("c", "instagram")], {
      weekStart,
      now: SEGUNDA,
    });
    expect(r.planned).toHaveLength(3);
    expect(r.unplaced).toEqual([]);
    expect(new Set(r.planned.map((p) => p.at)).size).toBe(3);
  });

  it("nunca agenda para trás — planejar a semana na quarta não marca a segunda", () => {
    const quarta = new Date(2026, 7, 12, 15, 0);
    const r = planWeek([item("a", "instagram")], { weekStart, now: quarta });
    expect(new Date(r.planned[0].at).getTime()).toBeGreaterThan(quarta.getTime());
  });

  it("respeita o intervalo mínimo do canal", () => {
    const r = planWeek([item("a", "instagram"), item("b", "instagram")], { weekStart, now: SEGUNDA });
    const [p1, p2] = r.planned.map((p) => new Date(p.at).getTime());
    const gap = DEFAULT_SCHEDULE.instagram.minGapHours * 60 * 60 * 1000;
    expect(Math.abs(p2 - p1)).toBeGreaterThanOrEqual(gap);
  });

  it("desvia do que já está agendado naquele canal", () => {
    const ocupado = new Date(2026, 7, 10, 11, 0).toISOString(); // o slot das 11h
    const r = planWeek([item("a", "instagram")], {
      weekStart,
      now: SEGUNDA,
      taken: [{ channel: "instagram", at: ocupado }],
    });
    expect(r.planned[0].at).not.toBe(ocupado);
  });

  it("post de outra rede na mesma hora não atrapalha", () => {
    // Publicar no Instagram e no LinkedIn às 11h é normal; o intervalo é por
    // canal, não global.
    const r = planWeek([item("a", "instagram")], {
      weekStart,
      now: SEGUNDA,
      taken: [{ channel: "linkedin", at: new Date(2026, 7, 10, 11, 0).toISOString() }],
    });
    expect(new Date(r.planned[0].at).getHours()).toBe(11);
  });

  it("LinkedIn não cai em fim de semana", () => {
    const muitos = Array.from({ length: 12 }, (_, i) => item(`li${i}`, "linkedin"));
    const r = planWeek(muitos, { weekStart, now: SEGUNDA });
    for (const p of r.planned) {
      expect([0, 6]).not.toContain(new Date(p.at).getDay());
    }
  });

  it("o que não cabe volta na mão em vez de sumir", () => {
    // O YouTube tem um horário por dia: 20 posts numa semana não cabem.
    const muitos = Array.from({ length: 20 }, (_, i) => item(`yt${i}`, "youtube"));
    const r = planWeek(muitos, { weekStart, now: SEGUNDA });
    expect(r.planned.length + r.unplaced.length).toBe(20);
    expect(r.unplaced.length).toBeGreaterThan(0);
  });

  it("semana inteira já passada: nada é agendado, tudo volta", () => {
    const semanaQueVem = new Date(2026, 7, 20);
    const r = planWeek([item("a", "instagram")], { weekStart, now: semanaQueVem });
    expect(r.planned).toEqual([]);
    expect(r.unplaced).toHaveLength(1);
  });

  it("redes diferentes são planejadas em paralelo, cada uma no ritmo dela", () => {
    const r = planWeek([item("a", "instagram"), item("b", "linkedin"), item("c", "x")], {
      weekStart,
      now: SEGUNDA,
    });
    expect(r.planned).toHaveLength(3);
    expect(new Set(r.planned.map((p) => p.channel)).size).toBe(3);
  });

  it("o resultado sai em ordem cronológica", () => {
    const r = planWeek(
      [item("a", "youtube"), item("b", "x"), item("c", "instagram"), item("d", "x")],
      { weekStart, now: SEGUNDA },
    );
    const tempos = r.planned.map((p) => p.at);
    expect([...tempos].sort()).toEqual(tempos);
  });

  it("horário personalizado substitui o padrão", () => {
    const r = planWeek([item("a", "instagram")], {
      weekStart,
      now: SEGUNDA,
      schedule: { instagram: { times: ["21:45"], weekdays: [1], minGapHours: 1 } },
    });
    const d = new Date(r.planned[0].at);
    expect([d.getHours(), d.getMinutes()]).toEqual([21, 45]);
  });

  it("horário mal escrito é ignorado em vez de virar data inválida", () => {
    const r = planWeek([item("a", "instagram")], {
      weekStart,
      now: SEGUNDA,
      schedule: { instagram: { times: ["25:00", "abc", "22:00"], weekdays: [1], minGapHours: 1 } },
    });
    expect(r.planned).toHaveLength(1);
    expect(new Date(r.planned[0].at).getHours()).toBe(22);
  });

  it("lista vazia não estoura", () => {
    expect(planWeek([], { weekStart, now: SEGUNDA })).toEqual({ planned: [], unplaced: [] });
  });

  it("ignora horário ocupado com data inválida em vez de descartar o slot", () => {
    const r = planWeek([item("a", "instagram")], {
      weekStart,
      now: SEGUNDA,
      taken: [{ channel: "instagram", at: "não é data" }],
    });
    expect(r.planned).toHaveLength(1);
  });
});

describe("groupByDay", () => {
  it("põe cada post na coluna do dia dele", () => {
    const weekStart = startOfWeek(SEGUNDA);
    const r = planWeek(
      Array.from({ length: 5 }, (_, i) => item(`ig${i}`, "instagram")),
      { weekStart, now: SEGUNDA },
    );
    const colunas = groupByDay(r.planned, weekStart);
    expect(colunas).toHaveLength(7);
    expect(colunas.flat()).toHaveLength(r.planned.length);
    // Segunda começa às 9h: só o slot das 11h e o das 18h sobram nela.
    expect(colunas[0].length).toBe(2);
  });
});
