// Prazo para trabalho que depende de terceiros.
//
// POR QUE ISTO PRECISOU EXISTIR:
//
// Não havia UM timeout no servidor inteiro — nenhum AbortController, nenhum
// AbortSignal.timeout. Cada fetch para a Meta, o YouTube, o WordPress ou a
// OpenAI podia ficar pendurado sem fim, porque "sem resposta" não é erro: é
// espera. E espera não dispara catch nenhum.
//
// Num endpoint comum isso passa despercebido — o navegador desiste e a pessoa
// recarrega. No agente é fatal: o laço fica parado num await que nunca volta,
// a tarefa nunca escreve o estado final, e a conversa fica "trabalhando" para
// sempre. Foi assim que uma publicação no Instagram virou dez minutos de
// bolinha girando sem nada acontecendo e sem nenhum erro para mostrar.
//
// A regra que este arquivo impõe: toda espera por gente de fora tem hora para
// acabar. Falhar com uma mensagem clara é sempre melhor do que não voltar.

export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimeoutError";
  }
}

/** Prazo padrão de uma chamada de rede. Generoso para API lenta, curto para não prender o laço. */
export const DEFAULT_FETCH_TIMEOUT_MS = 30_000;

/**
 * Prazo de transferência de arquivo.
 *
 * Baixar e enviar vídeo é lento por natureza. Aplicar aqui o prazo de uma
 * chamada comum quebraria upload que hoje funciona — o remédio seria pior que
 * a doença.
 */
export const MEDIA_TIMEOUT_MS = 120_000;

/**
 * fetch que desiste no prazo.
 *
 * Usa AbortSignal para CANCELAR de verdade a conexão, e não só parar de
 * esperar: uma requisição abandonada mas ainda aberta continua consumindo o
 * worker, e o Cloudflare cobra por isso.
 */
export async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controle = new AbortController();
  const alarme = setTimeout(() => controle.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controle.signal });
  } catch (e) {
    // O abort chega como erro genérico; sem esta tradução o usuário lê
    // "The operation was aborted" e não sabe que foi o tempo que acabou.
    if (controle.signal.aborted) {
      throw new TimeoutError(`Sem resposta em ${Math.round(timeoutMs / 1000)}s: ${hostOf(input)}`);
    }
    throw e;
  } finally {
    clearTimeout(alarme);
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "servidor externo";
  }
}

/**
 * Corre um trabalho contra o relógio.
 *
 * ATENÇÃO ao que isto NÃO faz: o trabalho continua rodando lá atrás — só
 * paramos de esperar por ele. Para uma publicação isso importa muito, porque o
 * post pode sair depois de já termos desistido. Por isso a mensagem de erro
 * precisa dizer "pode ter acontecido", nunca "não aconteceu".
 */
export async function withTimeout<T>(trabalho: Promise<T>, timeoutMs: number, oQueEra: string): Promise<T> {
  // Quando o relógio ganha, ninguém mais está esperando o trabalho — e se ele
  // falhar depois, a falha vira "unhandled rejection", que no Cloudflare
  // derruba a execução inteira. Ou seja: o remédio para a tarefa travada
  // mataria a tarefa de outro jeito. Este catch vazio existe só para dizer
  // "já sei, pode falhar em paz".
  trabalho.catch(() => {});

  let alarme: ReturnType<typeof setTimeout> | undefined;
  const relogio = new Promise<never>((_, falhar) => {
    alarme = setTimeout(
      () => falhar(new TimeoutError(`${oQueEra} passou de ${Math.round(timeoutMs / 1000)}s e foi abandonada.`)),
      timeoutMs,
    );
  });

  try {
    return await Promise.race([trabalho, relogio]);
  } finally {
    clearTimeout(alarme);
  }
}
