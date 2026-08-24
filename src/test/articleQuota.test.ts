import { describe, it, expect } from "vitest";
import {
  DEFAULT_DAILY_ARTICLES,
  OUTLINE_MAX_TOKENS,
  checkDailyQuota,
  maxTokensForWords,
  quotaKeyFor,
  readQuota,
  recordArticle,
  secondsUntilReset,
} from "../../cf-shared/articleQuota";

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => void store.set(k, v),
  };
}

const DIA = new Date("2026-08-24T18:00:00Z");

describe("checkDailyQuota", () => {
  it("libera enquanto está abaixo do teto", () => {
    expect(checkDailyQuota({ articles: 4, tokens: 0 }, 10).allowed).toBe(true);
  });

  it("barra ao atingir o teto, dizendo quanto falta para zerar", () => {
    const r = checkDailyQuota({ articles: 10, tokens: 0 }, 10, DIA);
    expect(r.allowed).toBe(false);
    expect(r.message).toMatch(/Limite diário de 10/);
    expect(r.message).toMatch(/6h/); // 18:00 UTC → 6h para a virada
  });

  it("limite 0 desliga o teto", () => {
    // Quem quer gerar em série precisa poder desligar sem editar código.
    expect(checkDailyQuota({ articles: 999, tokens: 0 }, 0).allowed).toBe(true);
  });

  it("a mensagem aponta a saída mais barata", () => {
    expect(checkDailyQuota({ articles: 10, tokens: 0 }, 10, DIA).message).toMatch(/curto/);
  });
});

describe("readQuota / recordArticle", () => {
  it("conta artigo e tokens do dia", async () => {
    const kv = fakeKv();
    await recordArticle(kv, 1200, DIA);
    await recordArticle(kv, 800, DIA);
    expect(await readQuota(kv, DIA)).toEqual({ articles: 2, tokens: 2000 });
  });

  it("cada dia tem sua própria conta", async () => {
    const kv = fakeKv();
    await recordArticle(kv, 500, DIA);
    const outroDia = new Date("2026-08-25T10:00:00Z");
    expect((await readQuota(kv, outroDia)).articles).toBe(0);
  });

  it("sem KV não trava a geração — falha aberta, como o resto da autenticação", async () => {
    expect(await readQuota(undefined, DIA)).toEqual({ articles: 0, tokens: 0 });
    await expect(recordArticle(undefined, 100, DIA)).resolves.toMatchObject({ articles: 1 });
  });

  it("registro corrompido no KV não derruba a leitura", async () => {
    const kv = fakeKv();
    kv.store.set(quotaKeyFor(DIA), "{lixo");
    expect(await readQuota(kv, DIA)).toEqual({ articles: 0, tokens: 0 });
  });
});

describe("secondsUntilReset", () => {
  it("conta até a meia-noite UTC", () => {
    expect(secondsUntilReset(new Date("2026-08-24T23:00:00Z"))).toBe(3600);
  });

  it("nunca devolve zero — o teto sempre tem uma janela", () => {
    expect(secondsUntilReset(new Date("2026-08-24T23:59:59Z"))).toBeGreaterThan(0);
  });
});

describe("maxTokensForWords", () => {
  it("acompanha o tamanho pedido em vez de um valor fixo", () => {
    // O 4.000 fixo por chamada era o desperdício: a folga vira raciocínio
    // invisível, cobrado como saída.
    expect(maxTokensForWords(375)).toBeLessThan(4000);
    expect(maxTokensForWords(700)).toBeGreaterThan(maxTokensForWords(300));
  });

  it("tem piso, para o modelo de raciocínio não devolver vazio", () => {
    expect(maxTokensForWords(50)).toBeGreaterThanOrEqual(1200);
  });

  it("tem teto, porque nenhuma seção legítima passa disso", () => {
    expect(maxTokensForWords(100000)).toBe(4000);
  });

  it("um artigo completo (9 chamadas) cabe folgado no teto por artigo", () => {
    const porSecao = maxTokensForWords(400);
    expect(OUTLINE_MAX_TOKENS + porSecao * 8).toBeLessThan(24000);
  });
});

describe("DEFAULT_DAILY_ARTICLES", () => {
  it("tem um padrão conservador — o teto só serve se vier ligado", () => {
    expect(DEFAULT_DAILY_ARTICLES).toBeGreaterThan(0);
    expect(DEFAULT_DAILY_ARTICLES).toBeLessThanOrEqual(20);
  });
});
