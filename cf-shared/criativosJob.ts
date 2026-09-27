// O Robô de Criativos em segundo plano.
//
// ── POR QUE ISTO EXISTE
//
// A ferramenta MCP gerava tudo numa chamada só, e isso não cabe no protocolo.
// A conta: a IA olha a foto (~10s), escreve os anúncios (~10s) e então gera as
// imagens EM SEQUÊNCIA, cada uma esperando até 120s pelo Kie.ai. Com seis
// imagens o pior caso passa de doze minutos, contra um cliente MCP que desiste
// em sessenta segundos.
//
// O resultado era a pior combinação possível: o cliente reportava erro, o
// servidor terminava o trabalho assim mesmo, e o cliente pagava por imagens
// que nunca via.
//
// ── POR QUE NÃO PRECISOU DE FILA NOVA
//
// O Kie.ai JÁ é um sistema de tarefas: `createKieImageTask` devolve um taskId
// na hora e `getKieTaskStatus` consulta depois. A espera era escolha nossa,
// não exigência dele. Guardando os taskIds em vez de esperar por eles, a
// ferramenta responde em segundos e a consulta vira leitura barata.
//
// O que sobra de demorado na criação é a visão e a escrita — juntas, bem
// dentro do orçamento de um cliente MCP.

/** Uma peça pedida: a tarefa no Kie.ai e o que já se sabe dela. */
export interface PecaDoCriativo {
  /** Identificador da tarefa no Kie.ai. */
  taskId: string;
  /** O prompt que gerou esta peça — útil para a pessoa entender o resultado. */
  prompt: string;
  /** O que a peça mostra, escrito pela IA junto do prompt. */
  descricao?: string;
  estado: "gerando" | "pronta" | "falhou";
  url?: string;
  /** A imagem foi copiada para o bucket do app (o link não expira). */
  guardada?: boolean;
  /** A chave do objeto no bucket, quando guardada. */
  chaveNoBucket?: string;
  erro?: string;
}

export interface JobDeCriativos {
  jobId: string;
  criadoEm: number;
  atualizadoEm: number;
  /** A foto do produto, guardada para a resposta final fazer sentido sozinha. */
  fotoUrl: string;
  estilo: string;
  formato?: string;
  /** O detalhe que a pessoa escreveu, curto — vira o título no histórico. */
  detalhe?: string;
  /** A análise da foto, já interpretada. */
  analise: Record<string, unknown>;
  pecas: PecaDoCriativo[];
}

/** Quanto tempo o registro do job sobrevive no KV: uma semana. */
export const TTL_DO_JOB = 60 * 60 * 24 * 7;

export const chaveDoJobDeCriativos = (jobId: string) => `criativos_job:${jobId}`;

/** Os últimos pedidos da tela, mais novo primeiro — é o histórico. */
export const CHAVE_DO_HISTORICO_DE_CRIATIVOS = "criativos_historico";
export const TAMANHO_DO_HISTORICO = 30;

export type EstadoDoJob = "gerando" | "pronto" | "parcial" | "falhou";

/**
 * O estado do job inteiro, derivado das peças.
 *
 * É DERIVADO de propósito, nunca guardado: um campo `status` gravado ao lado
 * das peças é uma segunda verdade sobre a mesma coisa, e as duas saem de
 * sincronia na primeira atualização que esquecer de mexer nas duas.
 *
 * "parcial" existe porque uma peça que falha não derruba as outras. Dizer
 * "falhou" quando quatro de seis saíram esconderia quatro imagens pagas.
 */
export function estadoDoJob(pecas: PecaDoCriativo[]): EstadoDoJob {
  if (pecas.length === 0) return "falhou";
  if (pecas.some((p) => p.estado === "gerando")) return "gerando";
  const prontas = pecas.filter((p) => p.estado === "pronta").length;
  if (prontas === 0) return "falhou";
  return prontas === pecas.length ? "pronto" : "parcial";
}

/** As URLs que já existem, na ordem em que foram pedidas. */
export function urlsProntas(pecas: PecaDoCriativo[]): string[] {
  return pecas.filter((p) => p.estado === "pronta" && p.url).map((p) => p.url!);
}

/**
 * O recado que acompanha cada consulta.
 *
 * Um assistente que recebe só `{estado: "gerando"}` tende a perguntar de novo
 * imediatamente, em laço. Dizer o intervalo e o que ainda falta é o que faz
 * ele esperar.
 */
export function recadoDoJob(pecas: PecaDoCriativo[]): string {
  const estado = estadoDoJob(pecas);
  const prontas = pecas.filter((p) => p.estado === "pronta").length;
  const falhas = pecas.filter((p) => p.estado === "falhou").length;

  if (estado === "gerando") {
    const faltam = pecas.filter((p) => p.estado === "gerando").length;
    return `Ainda gerando ${faltam} de ${pecas.length}. Consulte de novo em ~20 segundos — cada imagem leva de meio minuto a dois minutos.`;
  }
  if (estado === "falhou") {
    return "Nenhuma peça ficou pronta. Confira a chave do Kie.ai em Configurações e o saldo da conta.";
  }
  if (estado === "parcial") {
    return `${prontas} de ${pecas.length} ficaram prontas e ${falhas} falharam. As prontas podem ser publicadas com create_post usando media_urls.`;
  }
  return "Todas as peças estão prontas. Publique com create_post usando media_urls — os links do gerador expiram, então guarde no acervo se for reusar.";
}
