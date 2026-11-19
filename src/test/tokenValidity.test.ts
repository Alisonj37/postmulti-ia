import { describe, it, expect } from "vitest";
import {
  DEFAULT_LINKEDIN_TOKEN_DAYS,
  DEFAULT_META_TOKEN_DAYS,
  evaluateTokenValidity,
  summarizeAccountTokens,
} from "../../cf-shared/tokenValidity";

const DAY_MS = 86_400_000;
const BASE_NOW = new Date("2026-11-18T12:00:00.000Z").getTime();

describe("evaluateTokenValidity", () => {
  it("marca token permanente (Usuário do Sistema Meta) como healthy sem necessidade de renovação", () => {
    const res = evaluateTokenValidity({
      platform: "meta",
      neverExpires: true,
      nowMs: BASE_NOW,
    });
    expect(res.status).toBe("permanent");
    expect(res.neverExpires).toBe(true);
    expect(res.needsRenewal).toBe(false);
    expect(res.daysRemaining).toBeNull();
  });

  it("calcula janela padrão de 60 dias a partir de obtainedAt quando expiresAt está ausente", () => {
    const obtainedAt = new Date(BASE_NOW - 10 * DAY_MS).toISOString();
    const meta = evaluateTokenValidity({ platform: "meta", obtainedAt, nowMs: BASE_NOW });
    expect(meta.totalDays).toBe(DEFAULT_META_TOKEN_DAYS);
    expect(meta.status).toBe("healthy");
    expect(meta.daysElapsed).toBe(10);
    expect(meta.daysRemaining).toBe(50);
    expect(meta.needsRenewal).toBe(false);

    const linkedin = evaluateTokenValidity({ platform: "linkedin", obtainedAt, nowMs: BASE_NOW });
    expect(linkedin.totalDays).toBe(DEFAULT_LINKEDIN_TOKEN_DAYS);
    expect(linkedin.status).toBe("healthy");
    expect(linkedin.daysRemaining).toBe(50);
  });

  it("sinaliza expiring quando faltam 10 dias ou menos para expirar", () => {
    const expiresAt = new Date(BASE_NOW + 5 * DAY_MS).toISOString();
    const res = evaluateTokenValidity({
      platform: "linkedin",
      expiresAt,
      nowMs: BASE_NOW,
    });
    expect(res.status).toBe("expiring");
    expect(res.daysRemaining).toBe(5);
    expect(res.needsRenewal).toBe(true);
  });

  it("sinaliza expired quando a data de vencimento já passou", () => {
    const expiresAt = new Date(BASE_NOW - 2 * DAY_MS).toISOString();
    const res = evaluateTokenValidity({
      platform: "meta",
      expiresAt,
      nowMs: BASE_NOW,
    });
    expect(res.status).toBe("expired");
    expect(res.daysRemaining).toBe(0);
    expect(res.needsRenewal).toBe(true);
  });

  it("aceita timestamp Unix em segundos vindo de APIs da Meta", () => {
    const unixSec = Math.floor((BASE_NOW + 25 * DAY_MS) / 1000);
    const res = evaluateTokenValidity({
      platform: "meta",
      expiresAt: String(unixSec),
      nowMs: BASE_NOW,
    });
    expect(res.status).toBe("healthy");
    expect(res.daysRemaining).toBe(25);
  });

  it("retorna unknown sem alarme falso quando não há datas nem flag permanente", () => {
    const res = evaluateTokenValidity({ platform: "meta", nowMs: BASE_NOW });
    expect(res.status).toBe("unknown");
    expect(res.needsRenewal).toBe(false);
  });
});

describe("summarizeAccountTokens", () => {
  it("consolida contas Meta e LinkedIn por categoria", () => {
    const meta = [
      { id: "m1", label: "Página Permanente", neverExpires: true },
      { id: "m2", label: "Página Expirando", expiresAt: new Date(BASE_NOW + 3 * DAY_MS).toISOString() },
      { id: "m3", label: "Página Sem Data" },
    ];
    const linkedin = [
      { id: "l1", label: "LinkedIn Expirado", expiresAt: new Date(BASE_NOW - 1 * DAY_MS).toISOString() },
      { id: "l2", label: "LinkedIn Saudável", obtainedAt: new Date(BASE_NOW - 5 * DAY_MS).toISOString() },
    ];

    const summary = summarizeAccountTokens(meta, linkedin, BASE_NOW);
    expect(summary.total).toBe(5);
    expect(summary.healthy).toBe(2); // m1 + l2
    expect(summary.expiring).toBe(1); // m2
    expect(summary.expired).toBe(1); // l1
    expect(summary.unknown).toBe(1); // m3
  });
});
