import { describe, it, expect, vi, afterEach } from "vitest";
import { TimeoutError, fetchWithTimeout, withTimeout } from "../../cf-shared/timeout";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("withTimeout", () => {
  it("deixa passar o trabalho que termina a tempo", async () => {
    await expect(withTimeout(Promise.resolve("pronto"), 1000, "A tarefa")).resolves.toBe("pronto");
  });

  it("desiste do trabalho que não volta — era isto que faltava", async () => {
    // Uma chamada pendurada travava a tarefa inteira para sempre: "sem
    // resposta" não é erro, é espera, e espera não dispara catch nenhum.
    vi.useFakeTimers();
    const nuncaVolta = new Promise(() => {});
    const p = withTimeout(nuncaVolta, 1000, 'A ferramenta "publish_to_meta"');

    const esperado = expect(p).rejects.toThrow(TimeoutError);
    await vi.advanceTimersByTimeAsync(1500);
    await esperado;
  });

  it("o erro diz QUAL trabalho e por quanto tempo esperou", async () => {
    // Sem isso a mensagem vira "abortado", que não ajuda ninguém a entender o
    // que travou.
    vi.useFakeTimers();
    const p = withTimeout(new Promise(() => {}), 5000, 'A ferramenta "publish_to_youtube"');
    const esperado = expect(p).rejects.toThrow(/publish_to_youtube.*5s/);
    await vi.advanceTimersByTimeAsync(6000);
    await esperado;
  });

  it("erro do próprio trabalho passa como está, sem virar timeout", async () => {
    await expect(withTimeout(Promise.reject(new Error("token expirado")), 1000, "x")).rejects.toThrow(
      "token expirado",
    );
  });
});

describe("fetchWithTimeout", () => {
  it("devolve a resposta quando o servidor responde", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok")));
    const r = await fetchWithTimeout("https://exemplo.com");
    expect(await r.text()).toBe("ok");
  });

  it("cancela a conexão quando o prazo acaba", async () => {
    // Cancelar de verdade, e não só parar de esperar: requisição abandonada
    // mas aberta continua consumindo o worker.
    vi.useFakeTimers();
    let sinalRecebido: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_, falhar) => {
            sinalRecebido = init.signal as AbortSignal;
            sinalRecebido.addEventListener("abort", () => falhar(new Error("The operation was aborted")));
          }),
      ),
    );

    const p = fetchWithTimeout("https://graph.facebook.com/v21.0/x", {}, 1000);
    const esperado = expect(p).rejects.toThrow(TimeoutError);
    await vi.advanceTimersByTimeAsync(1200);

    await esperado;
    expect(sinalRecebido?.aborted).toBe(true);
  });

  it("a mensagem nomeia o servidor que não respondeu", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_u: string, init: RequestInit) =>
          new Promise((_, falhar) => {
            (init.signal as AbortSignal).addEventListener("abort", () => falhar(new Error("aborted")));
          }),
      ),
    );
    const p = fetchWithTimeout("https://graph.facebook.com/v21.0/x", {}, 1000);
    const esperado = expect(p).rejects.toThrow(/graph\.facebook\.com/);
    await vi.advanceTimersByTimeAsync(1200);
    await esperado;
  });

  it("erro de rede continua sendo erro de rede, não timeout", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("DNS não resolveu"); }));
    await expect(fetchWithTimeout("https://exemplo.com")).rejects.toThrow("DNS não resolveu");
  });
});

describe("withTimeout e o trabalho abandonado", () => {
  it("trabalho que falha DEPOIS do prazo não derruba a execução", async () => {
    // No Cloudflare uma rejeição sem dono mata a execução inteira. Sem este
    // cuidado, o conserto da tarefa travada viraria outra forma de matá-la:
    // a ferramenta abandonada falha sozinha segundos depois e leva tudo junto.
    vi.useFakeTimers();
    let derrubar: (e: Error) => void = () => {};
    const trabalho = new Promise<never>((_, falhar) => {
      derrubar = falhar;
    });

    const p = withTimeout(trabalho, 1000, "A ferramenta");
    const esperado = expect(p).rejects.toThrow(TimeoutError);
    await vi.advanceTimersByTimeAsync(1200);
    await esperado;

    // O trabalho abandonado falha agora, com ninguém esperando por ele.
    derrubar(new Error("a Meta respondeu tarde e mal"));
    await vi.advanceTimersByTimeAsync(100);
  });
});
