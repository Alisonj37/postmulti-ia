// O aviso de que o plano está para vencer.
//
// ───────────────────────── POR QUE ISTO EXISTE ─────────────────────────
//
// O acesso aqui vence sozinho: o Mercado Pago cobra uma vez, não renova. Sem
// aviso, o cliente descobre o vencimento ao tentar usar — e nesse momento ele
// já parou de contar com o produto, o que é bem pior para a renovação do que
// ser lembrado três dias antes.
//
// ─────────────────── POR QUE UMA VEZ POR CICLO, E NÃO POR DIA ───────────────────
//
// O gatilho roda de hora em hora. Sem trava, o cliente receberia o mesmo aviso
// a cada passada até renovar — o caminho mais curto para ser marcado como spam,
// e aí nem o recibo de compra chega mais.
//
// A trava é a própria data de vencimento na chave: `aviso:<conta>:<expiraEm>`.
// Quando o cliente renova, `expiraEm` muda, a chave muda, e o próximo ciclo
// pode avisar de novo — sem nenhuma rotina de limpeza, e sem o risco de uma
// marca velha calar o aviso do ciclo seguinte.

import { type KVNamespace } from "./kvStore";

/** Quantos dias antes avisar. */
export const DIAS_DE_ANTECEDENCIA = 3;

const DIA_S = 24 * 60 * 60;

/**
 * A marca dura 45 dias: mais que o ciclo mensal, para o aviso não repetir
 * dentro do mesmo período, e não tanto que sobre lixo de anos atrás.
 */
export const TTL_DA_MARCA = 45 * DIA_S;

export const chaveDoAviso = (contaId: string, expiraEm: number) => `aviso_venc:${contaId}:${expiraEm}`;

export interface ContaParaAvisar {
  id: string;
  nome: string;
  email: string;
  estado: string;
  expiraEm?: number;
}

export type MotivoDeNaoAvisar =
  | "sem-vencimento"
  | "nao-ativa"
  | "ja-venceu"
  | "ainda-cedo";

export type VeredictoDoAviso =
  | { avisar: true; diasRestantes: number }
  | { avisar: false; motivo: MotivoDeNaoAvisar };

/**
 * Esta conta merece o aviso agora?
 *
 * "Já venceu" NÃO avisa: o aviso fala em "renove antes de perder o acesso", e
 * mandá-lo para quem já perdeu é errado de uma forma que o cliente percebe. A
 * recuperação de quem já venceu é outra conversa, com outro texto.
 */
export function avaliarAviso(conta: ContaParaAvisar, agoraS = Math.floor(Date.now() / 1000)): VeredictoDoAviso {
  if (conta.estado !== "ativa") return { avisar: false, motivo: "nao-ativa" };
  if (!conta.expiraEm || conta.expiraEm <= 0) return { avisar: false, motivo: "sem-vencimento" };
  if (conta.expiraEm <= agoraS) return { avisar: false, motivo: "ja-venceu" };

  const faltam = conta.expiraEm - agoraS;
  if (faltam > DIAS_DE_ANTECEDENCIA * DIA_S) return { avisar: false, motivo: "ainda-cedo" };

  // Arredonda para CIMA: faltando 1,2 dias o cliente lê "2 dias", que é
  // verdade; para baixo diria "1 dia" de um prazo que ainda tem mais que isso.
  return { avisar: true, diasRestantes: Math.max(1, Math.ceil(faltam / DIA_S)) };
}

/** Já avisamos esta conta neste ciclo? */
export async function jaAvisado(
  kv: KVNamespace | undefined,
  contaId: string,
  expiraEm: number,
): Promise<boolean> {
  if (!kv) return false;
  return Boolean(await kv.get(chaveDoAviso(contaId, expiraEm)));
}

export async function marcarAvisado(
  kv: KVNamespace | undefined,
  contaId: string,
  expiraEm: number,
): Promise<void> {
  if (!kv) return;
  await kv.put(chaveDoAviso(contaId, expiraEm), String(Math.floor(Date.now() / 1000)), {
    expirationTtl: TTL_DA_MARCA,
  });
}

// ───────────────────────────── A passada ─────────────────────────────

import { listarContas } from "./contas";
import { enviarEmail, type EmailEnv } from "./email";
import { emailDeVencimentoProximo } from "./emailsDoCliente";
import { CAMINHO_DOS_PLANOS } from "./pagamento";

/** O KV como esta passada precisa dele: ler, escrever e LISTAR as contas. */
export interface KVDaVarredura extends KVNamespace {
  list?(options: { prefix: string }): Promise<{ keys: { name: string }[] }>;
}

/**
 * O gatilho bate de minuto em minuto, mas listar todas as contas com essa
 * frequência é desperdício puro — um vencimento não muda dentro de uma hora.
 */
export const INTERVALO_DA_PASSADA_S = 60 * 60;

export const CHAVE_DA_ULTIMA_PASSADA = "aviso_venc:ultima_passada";

export interface ResumoDaPassada {
  rodou: boolean;
  avaliadas: number;
  avisadas: number;
  falhas: number;
}

/**
 * Percorre as contas e manda o aviso a quem está para vencer.
 *
 * Nunca lança: isto roda dentro de um gatilho agendado, junto com outras
 * tarefas. Uma exceção aqui derrubaria a passada inteira do worker — e as
 * automações de conteúdo dos clientes parariam por causa de um e-mail.
 */
export async function varrerEAvisar(
  kv: KVDaVarredura | undefined,
  env: EmailEnv,
  agoraS = Math.floor(Date.now() / 1000),
): Promise<ResumoDaPassada> {
  const vazio: ResumoDaPassada = { rodou: false, avaliadas: 0, avisadas: 0, falhas: 0 };
  if (!kv) return vazio;

  try {
    const ultima = Number(await kv.get(CHAVE_DA_ULTIMA_PASSADA)) || 0;
    if (agoraS - ultima < INTERVALO_DA_PASSADA_S) return vazio;
    // A marca é gravada ANTES de trabalhar: duas passadas simultâneas do
    // gatilho não podem mandar o mesmo aviso duas vezes. Se o trabalho falhar
    // depois disso, a próxima hora tenta de novo — e a trava por ciclo garante
    // que ninguém receba repetido nesse meio-tempo.
    await kv.put(CHAVE_DA_ULTIMA_PASSADA, String(agoraS), { expirationTtl: TTL_DA_MARCA });

    const appUrl = (env.APP_URL || "").trim();
    const contas = await listarContas(kv);
    const resumo: ResumoDaPassada = { rodou: true, avaliadas: contas.length, avisadas: 0, falhas: 0 };

    for (const conta of contas) {
      const veredicto = avaliarAviso(conta as ContaParaAvisar, agoraS);
      if (!veredicto.avisar) continue;
      const expiraEm = conta.expiraEm ?? 0;
      if (await jaAvisado(kv, conta.id, expiraEm)) continue;

      const mensagem = emailDeVencimentoProximo({
        nome: conta.nome,
        diasRestantes: veredicto.diasRestantes,
        expiraEm,
        appUrl,
        urlDosPlanos: `${appUrl}${CAMINHO_DOS_PLANOS}`,
      });
      const envio = await enviarEmail(env, { ...mensagem, para: conta.email });
      // A marca só é gravada quando o e-mail SAIU. Marcar mesmo na falha faria
      // uma indisponibilidade momentânea do Resend calar o aviso do ciclo
      // inteiro — e o cliente venceria sem nunca ter sido avisado.
      if (envio.enviado) {
        await marcarAvisado(kv, conta.id, expiraEm);
        resumo.avisadas++;
      } else {
        resumo.falhas++;
      }
    }
    return resumo;
  } catch {
    return vazio;
  }
}
