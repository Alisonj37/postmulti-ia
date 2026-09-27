// Robô de Criativos, pela tela. Rota: /api/criativos
//
//   POST { fotoUrl, detalhe, estilo, formato, quantidade, modeloImagem, instrucao }
//        → olha a foto, escreve os anúncios e CRIA as tarefas no Kie.ai.
//          Volta em segundos com o pedido; as imagens ficam prontas depois.
//
// A consulta e o histórico moram em /api/criativos-status, que não conta no
// limite de IA do plano: acompanhar um pedido não é gerar outro.
//
// Antes a tela fazia tudo no navegador e esperava cada imagem. Fechar a aba
// no meio deixava o Kie.ai cobrando imagens que ninguém via.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { chaveGuardada } from "../../cf-shared/chavesDaConta";
import { analisarProdutoComVisao, fotoAceitavel } from "../../cf-shared/criativos";
import {
  CHAVE_DO_HISTORICO_DE_CRIATIVOS,
  TAMANHO_DO_HISTORICO,
  TTL_DO_JOB,
  chaveDoJobDeCriativos,
} from "../../cf-shared/criativosJob";
import { iniciarJobDeCriativos, resumoDoJob } from "../../cf-shared/criativosServico";
import { createKieImageTask, type KieAspectRatio } from "../../cf-shared/kieai";
import { readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import { resolveServerModel } from "../../cf-shared/aiModels";
import { generateServerText } from "../../cf-shared/serverAi";

type Env = AcessoEnv;

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Um id de modelo plausível, ou "" — o texto vem do navegador. */
export function modeloDeTextoValido(bruto: unknown): string {
  const id = String(bruto ?? "").trim();
  return /^[a-z0-9][a-z0-9._:/-]{1,99}$/i.test(id) ? id : "";
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  const kv = kvDoPedido(env, identidade);
  // Sem KV o pedido não tem onde ser guardado: a pessoa pagaria pela geração e
  // não conseguiria acompanhar. Falhar aqui não custa nada.
  if (!kv) return json({ error: "Armazenamento (KV) não configurado — sem ele não dá para acompanhar a geração." }, 503);

  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const fotoUrl = String(corpo.fotoUrl || "").trim();
  if (!fotoAceitavel(fotoUrl)) {
    return json({ error: "A foto do produto precisa ser um link https:// (envie a foto ou cole um link público)." }, 400);
  }

  // As DUAS chaves são conferidas antes de gastar qualquer coisa. Antes só a
  // da OpenAI era: sem Kie.ai, a pessoa pagava a análise e os textos e só
  // depois descobria que nenhuma imagem sairia.
  const chaveOpenai = (await chaveGuardada(kv, "openai")).trim();
  if (!chaveOpenai) return json({ error: "Cadastre sua chave da OpenAI em Configurações — é ela que olha a foto do produto.", falta: "openai" }, 400);
  const chaveKie = (await chaveGuardada(kv, "kieai")).trim();
  if (!chaveKie) return json({ error: "Cadastre sua chave do Kie.ai em Configurações — é ela que gera as imagens.", falta: "kieai" }, 400);

  const modelo = resolveServerModel(await chaveGuardada(kv, "modelo_servidor"));
  const openrouter = await chaveGuardada(kv, "openrouter");

  // O modelo de TEXTO é escolha de quem paga, como era na tela. Se ele falhar
  // (sem chave, sem crédito, nome velho), cai no modelo barato do servidor em
  // vez de perder a análise que já foi paga.
  const escolhido = modeloDeTextoValido(corpo.modeloTexto);
  const fornecedor = corpo.provedorTexto === "openrouter" ? "openrouter" : "openai";
  const escrever = async (prompt: string): Promise<string> => {
    if (escolhido) {
      try {
        return await generateServerText({ openrouter, openai: chaveOpenai, model: escolhido }, prompt, 2000, "low", fornecedor);
      } catch {
        /* segue para o padrão */
      }
    }
    return generateServerText({ openrouter, openai: chaveOpenai, model: modelo.model }, prompt, 2000);
  };

  try {
    const job = await iniciarJobDeCriativos(
      {
        analisar: (foto, detalhe) => analisarProdutoComVisao({ chaveOpenai, fotoUrl: foto, detalhe }),
        escrever,
        criarTarefa: (p) =>
          createKieImageTask(chaveKie, {
            prompt: p.prompt,
            model: p.model,
            aspectRatio: p.aspectRatio as KieAspectRatio,
            inputImage: p.inputImage,
          }),
        novoId: () => crypto.randomUUID(),
        agora: () => Date.now(),
      },
      {
        fotoUrl,
        detalhe: String(corpo.detalhe || ""),
        estilo: String(corpo.estilo || "auto"),
        formato: String(corpo.formato || "1:1"),
        quantidade: corpo.quantidade,
        modeloImagem: String(corpo.modeloImagem || ""),
        instrucao: String(corpo.instrucao || ""),
      },
    );

    await kv.put(chaveDoJobDeCriativos(job.jobId), JSON.stringify(job), { expirationTtl: TTL_DO_JOB });
    const historico = await readList<string>(kv as KVNamespace, CHAVE_DO_HISTORICO_DE_CRIATIVOS);
    await writeList(kv as KVNamespace, CHAVE_DO_HISTORICO_DE_CRIATIVOS, [job.jobId, ...historico.filter((id) => id !== job.jobId)].slice(0, TAMANHO_DO_HISTORICO));

    return json({ job: resumoDoJob(job) });
  } catch (erro) {
    return json({ error: erro instanceof Error ? erro.message : "Não deu para gerar os criativos." }, 502);
  }
};
