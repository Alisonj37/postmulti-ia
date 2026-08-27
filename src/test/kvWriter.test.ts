import { describe, it, expect, vi, afterEach } from "vitest";
import { CoalescingKvWriter } from "../../cf-shared/kvWriter";

/** KV de mentira que anota o que recebeu e quando. */
function fakeKv(falharNasPrimeiras = 0) {
  const escritas: { key: string; value: string; at: number }[] = [];
  let falhasRestantes = falharNasPrimeiras;
  return {
    escritas,
    put: vi.fn(async (key: string, value: string) => {
      if (falhasRestantes > 0) {
        falhasRestantes--;
        throw new Error("KV rate limited");
      }
      escritas.push({ key, value, at: Date.now() });
    }),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("CoalescingKvWriter", () => {
  it("a primeira gravação sai na hora — nada a esperar ainda", async () => {
    const kv = fakeKv();
    const w = new CoalescingKvWriter(kv, 1000);
    await w.write("k", "a");
    expect(kv.escritas.map((e) => e.value)).toEqual(["a"]);
  });

  it("grava só o valor MAIS NOVO quando vários chegam juntos", async () => {
    // É o conserto do bug: o laço gravava a conversa depois da mensagem do
    // modelo e de novo depois de cada ferramenta. Como cada gravação manda a
    // conversa INTEIRA, a segunda já contém a primeira — juntar não perde nada
    // e cabe no limite de uma escrita por segundo por chave.
    vi.useFakeTimers();
    const kv = fakeKv();
    const w = new CoalescingKvWriter(kv, 1000);

    void w.write("k", "passo1");
    void w.write("k", "passo2");
    const ultima = w.write("k", "passo3");

    await vi.advanceTimersByTimeAsync(3000);
    await ultima;

    expect(kv.escritas.map((e) => e.value)).toEqual(["passo1", "passo3"]);
  });

  it("respeita o intervalo entre duas gravações na mesma chave", async () => {
    vi.useFakeTimers();
    const kv = fakeKv();
    const w = new CoalescingKvWriter(kv, 1000);

    await w.write("k", "a");
    const segunda = w.write("k", "b");

    // Antes do intervalo, a segunda ainda não pode ter saído.
    await vi.advanceTimersByTimeAsync(500);
    expect(kv.escritas).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(600);
    await segunda;
    expect(kv.escritas.map((e) => e.value)).toEqual(["a", "b"]);
  });

  it("chaves diferentes não esperam uma pela outra", async () => {
    // O limite do KV é POR CHAVE. Fazer a conversa esperar o índice seria
    // inventar uma lentidão que não existe.
    const kv = fakeKv();
    const w = new CoalescingKvWriter(kv, 1000);
    await Promise.all([w.write("a", "1"), w.write("b", "2")]);
    expect(kv.escritas).toHaveLength(2);
  });

  it("tenta de novo quando o KV recusa", async () => {
    vi.useFakeTimers();
    const kv = fakeKv(1);
    const w = new CoalescingKvWriter(kv, 1000);

    const p = w.write("k", "a");
    await vi.advanceTimersByTimeAsync(2000);
    await p;

    expect(kv.escritas.map((e) => e.value)).toEqual(["a"]);
  });

  it("KV fora do ar não derruba a tarefa que está publicando", async () => {
    // Perder o registro é ruim; perder a publicação por causa do registro é
    // pior. Foi assim que uma escrita recusada virou "o Max travou".
    vi.useFakeTimers();
    const kv = fakeKv(99);
    const w = new CoalescingKvWriter(kv, 1000);

    const p = w.write("k", "a");
    await vi.advanceTimersByTimeAsync(5000);
    await expect(p).resolves.toBeUndefined();
  });

  it("flush espera o que ficou na fila — é o que grava o estado final", async () => {
    // Sem isso a tarefa termina com o "acabou" ainda esperando o intervalo, e
    // o worker morre levando junto justamente essa gravação.
    vi.useFakeTimers();
    const kv = fakeKv();
    const w = new CoalescingKvWriter(kv, 1000);

    await w.write("k", "a");
    void w.write("k", "final");

    const f = w.flush();
    await vi.advanceTimersByTimeAsync(2000);
    await f;

    expect(kv.escritas[kv.escritas.length - 1].value).toBe("final");
  });

  it("flush sem nada pendente não trava", async () => {
    const w = new CoalescingKvWriter(fakeKv(), 1000);
    await expect(w.flush()).resolves.toBeUndefined();
  });

  it("uma rajada de dez passos vira poucas escritas, não dez", async () => {
    // O caso real que quebrou: um passo com três ferramentas gerava quatro
    // gravações na mesma chave em poucos segundos, e o KV recusava as últimas.
    vi.useFakeTimers();
    const kv = fakeKv();
    const w = new CoalescingKvWriter(kv, 1000);

    for (let i = 0; i < 10; i++) void w.write("k", `v${i}`);
    const f = w.flush();
    await vi.advanceTimersByTimeAsync(5000);
    await f;

    expect(kv.escritas.length).toBeLessThanOrEqual(3);
    // O que importa é que o ÚLTIMO estado chegou.
    expect(kv.escritas[kv.escritas.length - 1].value).toBe("v9");
  });
});
