// O relógio da fila de DMs e do watcher do Instagram.
//
// ─────────────────── POR QUE SAIU DO GITHUB ACTIONS ───────────────────
//
// Estas duas funções moram nas Pages Functions da Cloudflare, que não têm cron
// próprio. O gatilho vinha de um workflow agendado com `*/5 * * * *`, e isso
// tinha dois problemas.
//
// O PRIMEIRO É CONTA. Este repositório é privado, e minuto de GitHub Actions
// em repositório privado é cobrado — com mínimo de UM MINUTO por execução,
// mesmo quando o trabalho leva dois segundos. A cada cinco minutos dá 288
// execuções por dia: cerca de 8.600 minutos por mês, contra os 2.000 da conta
// gratuita. A cota acabava, e aí o GitHub recusava começar o job: falha em
// dois segundos, sem runner, sem passo nenhum — e um e-mail de "All jobs have
// failed" a cada rodada.
//
// O SEGUNDO É QUE NUNCA FUNCIONOU COMO PROMETIDO. Agendamento no GitHub é
// "melhor esforço": as execuções reais saíam com HORAS de intervalo, não com
// cinco minutos. Uma fila de DMs com atraso governada por um relógio que
// atrasa horas não entrega o que diz entregar.
//
// O cron do Worker da Cloudflare não tem nenhum dos dois problemas: está
// incluído, e dispara de verdade. O Worker de automação de conteúdo já roda de
// minuto em minuto — então o tick pega carona nele, como o aviso de vencimento
// já pegava, em vez de ganhar um agendador só dele.

/** As rotas que precisam de relógio. */
export const ROTAS_DO_TICK = ["/api/process-comment-queue", "/api/watch-instagram"] as const;

/** De quantos em quantos minutos. O Worker dispara a cada minuto; isto é o filtro. */
export const INTERVALO_DO_TICK_MIN = 5;

export interface TickEnv {
  CRON_SECRET?: string;
  APP_URL?: string;
  MCP_URL?: string;
}

export interface ResultadoDoTick {
  /** Por que não bateu, quando não bateu. */
  pulou?: "sem-segredo" | "sem-endereco" | "fora-da-hora";
  /** Uma entrada por rota chamada. */
  rotas?: Array<{ rota: string; status: number | null; erro?: string }>;
}

export function horaDeBater(agora: Date, intervaloMin = INTERVALO_DO_TICK_MIN): boolean {
  return agora.getUTCMinutes() % intervaloMin === 0;
}

/**
 * O endereço do aplicativo.
 *
 * `APP_URL` é o campo próprio; `MCP_URL` é a carona, porque o Worker já a tem
 * configurada e ela aponta para o mesmo domínio. Tirar "/mcp-server" dela
 * evita pedir ao dono mais uma variável para dizer o que já está dito.
 */
export function enderecoDoApp(env: TickEnv): string | null {
  const direto = (env.APP_URL || "").trim().replace(/\/+$/, "");
  if (direto) return direto;
  const doMcp = (env.MCP_URL || "").trim();
  if (!doMcp) return null;
  try {
    return new URL(doMcp).origin;
  } catch {
    return null;
  }
}

/**
 * Bate nas duas rotas. NUNCA LANÇA.
 *
 * Mesma regra do aviso de vencimento: isto roda dentro do `scheduled` do
 * Worker, ao lado das automações de conteúdo dos clientes. Uma exceção aqui
 * derrubaria a passada inteira — as automações parariam por causa de um DM.
 *
 * As duas rotas são independentes: a segunda é chamada mesmo se a primeira
 * falhar. Um DM travado não pode impedir que post novo do Instagram seja
 * repostado.
 */
export async function baterOTick(
  env: TickEnv,
  agora = new Date(),
  buscar: typeof fetch = fetch,
): Promise<ResultadoDoTick> {
  if (!horaDeBater(agora)) return { pulou: "fora-da-hora" };
  // Sem segredo a função ainda não foi configurada. Sair quieto é de propósito:
  // era exatamente o barulho a cada rodada que fazia o alerta ser ignorado.
  if (!(env.CRON_SECRET || "").trim()) return { pulou: "sem-segredo" };
  const base = enderecoDoApp(env);
  if (!base) return { pulou: "sem-endereco" };

  const rotas: Array<{ rota: string; status: number | null; erro?: string }> = [];
  for (const rota of ROTAS_DO_TICK) {
    try {
      const resposta = await buscar(`${base}${rota}`, {
        method: "POST",
        headers: { "X-Cron-Secret": env.CRON_SECRET as string },
      });
      rotas.push({ rota, status: resposta.status });
    } catch (e) {
      rotas.push({ rota, status: null, erro: e instanceof Error ? e.message : "erro desconhecido" });
    }
  }
  return { rotas };
}
