// O Robô de Criativos, do pedido às peças guardadas — um caminho só.
//
// A tela fazia tudo no navegador: olhava a foto, escrevia os anúncios e
// esperava cada imagem, uma de cada vez. Fechar a aba no meio (ou o celular
// bloquear a tela) deixava o Kie.ai cobrando imagens que ninguém via, e os
// links que chegavam a aparecer expiravam em poucos dias.
//
// Agora a tela e o assistente (MCP) usam as MESMAS duas funções:
//
//   iniciarJobDeCriativos → olha a foto, escreve, CRIA as tarefas e volta
//   atualizarJobDeCriativos → pergunta ao Kie.ai o que ficou pronto e guarda
//
// Rede, chaves e armazenamento chegam de fora (`deps`): assim as regras daqui
// se testam sem Kie.ai de verdade, e os dois chamadores não divergem.

import {
  lerAnaliseDoProduto,
  lerPromptsGerados,
  modeloComReferencia,
  MODELOS_COM_REFERENCIA,
  promptDosCriativos,
  quantidadeValida,
} from "./criativos";
import { estadoDoJob, type JobDeCriativos, type PecaDoCriativo } from "./criativosJob";

export interface PedidoDoRobo {
  fotoUrl: string;
  detalhe?: string;
  estilo?: string;
  formato?: string;
  quantidade?: unknown;
  modeloImagem?: string;
  instrucao?: string;
}

export interface DepsDoInicio {
  analisar(fotoUrl: string, detalhe: string): Promise<string>;
  escrever(prompt: string): Promise<string>;
  criarTarefa(p: { prompt: string; model: string; aspectRatio: string; inputImage: string }): Promise<{ taskId: string }>;
  novoId(): string;
  agora(): number;
}

const FORMATOS_ACEITOS = ["1:1", "4:5", "9:16", "16:9"];

export async function iniciarJobDeCriativos(deps: DepsDoInicio, pedido: PedidoDoRobo): Promise<JobDeCriativos> {
  const fotoUrl = pedido.fotoUrl.trim();
  const detalhe = String(pedido.detalhe || "").trim();
  const estilo = String(pedido.estilo || "auto");
  const formato = FORMATOS_ACEITOS.includes(String(pedido.formato)) ? String(pedido.formato) : "1:1";
  const quantos = quantidadeValida(pedido.quantidade ?? 1);
  const modelo = modeloComReferencia(String(pedido.modeloImagem ?? ""))
    ? String(pedido.modeloImagem)
    : MODELOS_COM_REFERENCIA[0].id;

  // 1. O modelo olha a foto.
  const analise = lerAnaliseDoProduto(await deps.analisar(fotoUrl, detalhe));

  // 2. O modelo escreve os anúncios.
  const bruto = await deps.escrever(
    promptDosCriativos({
      detalheDoProduto: detalhe,
      analise,
      formato,
      quantidade: quantos,
      estilo,
      instrucaoPropria: pedido.instrucao,
    }),
  );
  const prompts = lerPromptsGerados(bruto, quantos);
  if (prompts.length === 0) throw new Error("O modelo não devolveu nenhum prompt de anúncio utilizável.");

  // 3. As tarefas são CRIADAS, não esperadas: o Kie.ai devolve o identificador
  //    na hora, e é a consulta depois que descobre o resultado. A foto vai como
  //    referência em cada uma — é o que faz o anúncio mostrar o produto DA
  //    PESSOA, e não um genérico parecido.
  const pecas: PecaDoCriativo[] = [];
  for (const p of prompts) {
    try {
      const tarefa = await deps.criarTarefa({ prompt: p.prompt, model: modelo, aspectRatio: formato, inputImage: fotoUrl });
      pecas.push({ taskId: tarefa.taskId, prompt: p.prompt, descricao: p.descricao, estado: "gerando" });
    } catch (erro) {
      pecas.push({
        taskId: "",
        prompt: p.prompt,
        descricao: p.descricao,
        estado: "falhou",
        erro: erro instanceof Error ? erro.message : "O Kie.ai recusou a tarefa.",
      });
    }
  }
  if (!pecas.some((peca) => peca.estado === "gerando")) {
    throw new Error(
      `Nenhuma imagem entrou na fila. ${pecas.map((peca) => peca.erro).filter(Boolean).join(" · ") || "Confira a chave do Kie.ai e o saldo da conta."}`,
    );
  }

  const agora = deps.agora();
  return {
    jobId: deps.novoId(),
    criadoEm: agora,
    atualizadoEm: agora,
    fotoUrl,
    estilo,
    formato,
    detalhe: detalhe.slice(0, 200),
    analise: analise as unknown as Record<string, unknown>,
    pecas,
  };
}

/** Depois disso, uma peça ainda "gerando" é dada como perdida. */
export const PRAZO_DA_PECA_MS = 30 * 60_000;

export interface DepsDaConsulta {
  consultar(taskId: string): Promise<{ status: "processing" | "completed" | "failed"; urls: string[]; error?: string }>;
  /**
   * Guarda a imagem pronta no bucket do app e devolve o link permanente.
   * Opcional: sem bucket, a peça fica com o link do Kie.ai, que expira.
   */
  guardar?(url: string): Promise<{ url: string; key: string }>;
  /** Registra a peça pronta na Biblioteca. Opcional. */
  paraBiblioteca?(peca: PecaDoCriativo, job: JobDeCriativos, indice: number): Promise<void>;
  agora(): number;
}

/**
 * Pergunta ao Kie.ai só pelas peças que ainda estão gerando.
 *
 * Peça pronta nunca é perguntada de novo, então consultar dez vezes não custa
 * dez vezes. Devolve `true` quando algo mudou e o job precisa ser regravado.
 */
export async function atualizarJobDeCriativos(job: JobDeCriativos, deps: DepsDaConsulta): Promise<boolean> {
  let mudou = false;
  for (let i = 0; i < job.pecas.length; i++) {
    const peca = job.pecas[i];
    if (peca.estado !== "gerando" || !peca.taskId) continue;
    try {
      const situacao = await deps.consultar(peca.taskId);
      if (situacao.status === "completed" && situacao.urls[0]) {
        peca.url = situacao.urls[0];
        if (deps.guardar) {
          // Cópia é melhoria, não requisito: se falhar, a peça fica com o link
          // do Kie.ai em vez de voltar a "gerando" para sempre.
          try {
            const guardado = await deps.guardar(peca.url);
            peca.url = guardado.url;
            peca.chaveNoBucket = guardado.key;
            peca.guardada = true;
          } catch {
            peca.guardada = false;
          }
        }
        peca.estado = "pronta";
        peca.erro = undefined;
        mudou = true;
        if (deps.paraBiblioteca) await deps.paraBiblioteca(peca, job, i).catch(() => undefined);
      } else if (situacao.status === "failed") {
        peca.estado = "falhou";
        peca.erro = situacao.error || "O Kie.ai não concluiu esta peça.";
        mudou = true;
      }
    } catch (erro) {
      // Falha de REDE não é falha da peça: o Kie.ai continua trabalhando, e
      // marcar "falhou" aqui descartaria uma imagem que talvez já esteja
      // pronta. A peça segue "gerando" e a próxima consulta tenta de novo.
      peca.erro = erro instanceof Error ? erro.message : "Consulta indisponível.";
    }
  }
  // Uma tarefa que o Kie.ai nunca conclui deixaria a tela consultando para
  // sempre. Passado o prazo, a peça vira "falhou" com o motivo dito.
  if (deps.agora() - job.criadoEm > PRAZO_DA_PECA_MS) {
    for (const peca of job.pecas) {
      if (peca.estado !== "gerando") continue;
      peca.estado = "falhou";
      peca.erro = "O Kie.ai não entregou esta imagem em 30 minutos.";
      mudou = true;
    }
  }
  if (mudou) job.atualizadoEm = deps.agora();
  return mudou;
}

/** O que a tela mostra de um job — sem os prompts completos nem a análise crua. */
export function resumoDoJob(job: JobDeCriativos) {
  return {
    jobId: job.jobId,
    criadoEm: job.criadoEm,
    fotoUrl: job.fotoUrl,
    estilo: job.estilo,
    formato: job.formato,
    detalhe: job.detalhe,
    estado: estadoDoJob(job.pecas),
    pecas: job.pecas.map((p) => ({ estado: p.estado, url: p.url, descricao: p.descricao, erro: p.erro })),
  };
}

export type ResumoDoJob = ReturnType<typeof resumoDoJob>;
