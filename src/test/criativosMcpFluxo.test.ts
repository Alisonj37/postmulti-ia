import { describe, it, expect, vi, afterEach } from "vitest";
import { callTool } from "../../functions/_middleware";
import { MAXIMO_DE_IMAGENS } from "../../cf-shared/criativos";

// ============================================================================
// O CAMINHO INTEIRO DO ROBÔ DE CRIATIVOS PELO MCP, EXERCITADO DE VERDADE.
//
// Os outros testes conferem a DECLARAÇÃO — que os estilos batem, que só entram
// modelos com foto de referência. Este roda o código: `callTool`, o mesmo que
// o servidor MCP chama quando o assistente pede, com a rede simulada.
//
// O que ele prova é a coisa que ninguém vê quebrando: que a foto do cliente
// chega até a geração da imagem. Se `inputImage` se perder no meio, tudo
// continua "funcionando" — vêm imagens bonitas de um produto parecido, e o
// recurso inteiro perde o sentido sem nenhum erro na tela.
// ============================================================================

const FOTO = "https://exemplo.test/meu-produto.png";

interface Chamada {
  url: string;
  corpo: Record<string, unknown>;
}

/**
 * Registra cada chamada e responde como OpenAI, roteador de texto e Kie.ai.
 *
 * O Kie.ai é assíncrono de verdade: cria a tarefa e depois é consultado em
 * laço, de 3 em 3 segundos. A simulação segue esse protocolo em vez de
 * devolver a imagem na primeira resposta — um simulador mais simples que o
 * serviço real testaria um caminho que não existe.
 */
function redeSimulada(
  opcoes: {
    promptsGerados?: number;
    kieFalhaNa?: number;
    /** A tarefa fica em "processando" para sempre — o estado dos primeiros segundos. */
    kieNuncaTermina?: boolean;
    /** A CONSULTA cai, mas a tarefa segue viva do lado do Kie.ai. */
    kieConsultaCai?: boolean;
  } = {},
) {
  let consultaCaindo = opcoes.kieConsultaCai === true;
  const chamadas: Chamada[] = [];
  const tarefas = new Map<string, number>();
  let imagensPedidas = 0;

  // A espera do laço vira instantânea: são 3 segundos por imagem, e o que
  // este teste verifica não é o relógio.
  vi.stubGlobal("setTimeout", ((fn: () => void) => {
    fn();
    return 0 as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof setTimeout);

  const quantos = opcoes.promptsGerados ?? 3;
  const prompts = Array.from({ length: quantos }, (_, i) => ({
    prompt: `ad concept ${i + 1}`,
    legenda: `legenda ${i + 1}`,
  }));

  const envelope = (data: unknown) =>
    new Response(JSON.stringify({ code: 200, data }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const endereco = String(url);
    const corpo = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    chamadas.push({ url: endereco, corpo });

    // 1. A visão: a OpenAI olhando a foto.
    if (endereco.includes("openai.com") && JSON.stringify(corpo).includes("image_url")) {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  persona: "praticante de corrida amador",
                  beneficio_visual: "frasco compacto que cabe na mão",
                  cenario_ideal: "parque ao amanhecer",
                  estilo_recomendado: "ugc",
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    // 2. O texto: o modelo escrevendo os anúncios.
    if (endereco.includes("openai.com") || endereco.includes("openrouter.ai")) {
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(prompts) } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }

    // 3a. Kie.ai: criar a tarefa.
    if (endereco.includes("/jobs/createTask")) {
      imagensPedidas++;
      const taskId = `tarefa-${imagensPedidas}`;
      tarefas.set(taskId, imagensPedidas);
      return envelope({ taskId });
    }

    // 3b. Kie.ai: consultar a tarefa.
    if (consultaCaindo) throw new TypeError("fetch failed");
    const achado = /taskId=([^&]+)/.exec(endereco);
    const indice = achado ? tarefas.get(decodeURIComponent(achado[1])) ?? 0 : 0;
    if (opcoes.kieFalhaNa === indice) {
      return envelope({ state: "fail", failMsg: "modelo ocupado" });
    }
    if (opcoes.kieNuncaTermina) return envelope({ state: "processing" });
    return envelope({
      state: "success",
      resultJson: JSON.stringify({ resultUrls: [`https://cdn.test/peca-${indice}.png`] }),
    });
  });

  return {
    chamadas,
    imagensPedidas: () => imagensPedidas,
    /** Devolve a rede ao normal, para provar que a peça não foi perdida. */
    consertarRede: () => {
      consultaCaindo = false;
    },
  };
}

function ambiente(chaves: Record<string, string> = { openai: "sk-do-cliente", kieai: "kie-do-cliente" }) {
  const dados = new Map<string, string>([["api_keys", JSON.stringify(chaves)]]);
  return {
    PMIA_KV: {
      get: async (k: string) => dados.get(k) ?? null,
      put: async (k: string, v: string) => void dados.set(k, v),
      delete: async (k: string) => void dados.delete(k),
      list: async () => ({ keys: [] }),
    },
  } as unknown as Parameters<typeof callTool>[0];
}

/** Pede os criativos. Agora devolve um job_id na hora, não as imagens. */
const pedir = (args: Record<string, unknown>, env = ambiente()) =>
  callTool(env, "generate_criativos", args, "https://app.test") as Promise<{
    job_id: string;
    status: string;
    pedidas: number;
    analise: Record<string, unknown>;
    note: string;
  }>;

/** Consulta o andamento, como o assistente faria. */
const consultar = (jobId: string, env: Parameters<typeof callTool>[0]) =>
  callTool(env, "get_criativos_job", { job_id: jobId }, "https://app.test") as Promise<{
    status: string;
    imageUrls: string[];
    pecas: { estado: string; url?: string; erro?: string }[];
    note: string;
  }>;

/** O caminho inteiro: pedir e depois buscar o resultado. */
async function pedirEBuscar(args: Record<string, unknown>, env = ambiente()) {
  const pedido = await pedir(args, env);
  return { pedido, resultado: await consultar(pedido.job_id, env) };
}

afterEach(() => vi.unstubAllGlobals());

describe("o assistente pede e o robô entrega", () => {
  it("gera as peças e devolve as URLs", async () => {
    redeSimulada();
    const { pedido, resultado } = await pedirEBuscar({ photo_url: FOTO, product_detail: "suplemento para corredores", count: 3 });
    // A criação responde na hora, com o identificador — não com as imagens.
    expect(pedido.job_id, "o pedido tem que devolver um identificador").toBeTruthy();
    expect(pedido.pedidas).toBe(3);
    // As imagens chegam na consulta.
    expect(resultado.imageUrls).toHaveLength(3);
    expect(resultado.imageUrls[0]).toMatch(/^https:\/\/cdn\.test\/peca-/);
    expect(resultado.status).toBe("pronto");
  });

  it("A FOTO DO CLIENTE CHEGA À GERAÇÃO — é a linha que dá sentido ao recurso", async () => {
    const rede = redeSimulada({ promptsGerados: 2 });
    await pedir({ photo_url: FOTO, count: 2 });

    const pedidosDeImagem = rede.chamadas.filter((c) => c.url.includes("/jobs/createTask"));
    expect(pedidosDeImagem).toHaveLength(2);
    for (const pedido of pedidosDeImagem) {
      // Sem isto o anúncio mostraria um produto PARECIDO, e nada acusaria.
      expect(JSON.stringify(pedido.corpo)).toContain(FOTO);
    }
  });

  it("o modelo que chega ao Kie.ai é a variante de EDIÇÃO do GPT Image", async () => {
    // O padrão é `gpt-image-2-text-to-image`, mas com foto de referência o
    // cliente do Kie.ai troca sozinho para `gpt-image-2-image-to-image`. Se
    // essa troca não acontecesse, o anúncio sairia de um produto inventado —
    // e a resposta pareceria perfeita.
    const rede = redeSimulada({ promptsGerados: 1 });
    await pedir({ photo_url: FOTO, count: 1 });
    const criacao = rede.chamadas.find((c) => c.url.includes("/jobs/createTask"));
    expect(criacao!.corpo.model).toBe("gpt-image-2-image-to-image");
  });

  it("quem pedir Nano Banana recebe a variante de edição DELE", async () => {
    const rede = redeSimulada({ promptsGerados: 1 });
    await pedir({ photo_url: FOTO, count: 1, model: "google/nano-banana" });
    const criacao = rede.chamadas.find((c) => c.url.includes("/jobs/createTask"));
    expect(criacao!.corpo.model).toBe("google/nano-banana-edit");
  });

  it("a foto também é o que a OpenAI olha", async () => {
    const rede = redeSimulada({ promptsGerados: 1 });
    await pedir({ photo_url: FOTO, count: 1 });
    const visao = rede.chamadas.find((c) => JSON.stringify(c.corpo).includes("image_url"));
    expect(visao, "nenhuma chamada de visão foi feita").toBeTruthy();
    expect(JSON.stringify(visao!.corpo)).toContain(FOTO);
    expect(JSON.stringify(visao!.corpo)).toContain("gpt-4o");
  });

  it("a análise da foto entra no pedido dos anúncios", async () => {
    const rede = redeSimulada({ promptsGerados: 1 });
    await pedir({ photo_url: FOTO, count: 1 });
    const escrita = rede.chamadas.find(
      (c) => JSON.stringify(c.corpo).includes("praticante de corrida"),
    );
    // Sem a análise no prompt, sai um anúncio genérico de "um produto".
    expect(escrita, "a análise não foi repassada ao modelo que escreve").toBeTruthy();
  });

  it("o detalhe do produto vira contexto da análise", async () => {
    const rede = redeSimulada({ promptsGerados: 1 });
    await pedir({ photo_url: FOTO, product_detail: "público fitness", count: 1 });
    const visao = rede.chamadas.find((c) => JSON.stringify(c.corpo).includes("image_url"));
    expect(JSON.stringify(visao!.corpo)).toContain("público fitness");
  });
});

describe("o dinheiro do cliente, no caminho real", () => {
  it("pedido acima do teto gera no máximo o teto", async () => {
    const rede = redeSimulada({ promptsGerados: 50 });
    const r = await pedir({ photo_url: FOTO, count: 99 });
    expect(rede.imagensPedidas()).toBeLessThanOrEqual(MAXIMO_DE_IMAGENS);
    expect(r.pedidas).toBeLessThanOrEqual(MAXIMO_DE_IMAGENS);
  });

  it("pedido estragado gera UMA imagem, não seis", async () => {
    const rede = redeSimulada({ promptsGerados: 6 });
    await pedir({ photo_url: FOTO, count: "muitas" as unknown as number });
    expect(rede.imagensPedidas()).toBe(1);
  });

  it("o modelo devolvendo prompts demais não vira gasto a mais", async () => {
    // O corte é na LEITURA: pedir 2 e receber 6 prompts não pode virar 6 cobranças.
    const rede = redeSimulada({ promptsGerados: 6 });
    await pedir({ photo_url: FOTO, count: 2 });
    expect(rede.imagensPedidas()).toBe(2);
  });

  it("sem chave da OpenAI nem chega a chamar a rede", async () => {
    const rede = redeSimulada();
    await expect(pedir({ photo_url: FOTO }, ambiente({ kieai: "kie" }))).rejects.toThrow(/OpenAI/i);
    expect(rede.chamadas).toHaveLength(0);
  });

  it("sem chave do Kie.ai falha ANTES de gastar a análise", async () => {
    const rede = redeSimulada();
    await expect(pedir({ photo_url: FOTO }, ambiente({ openai: "sk" }))).rejects.toThrow(/Kie\.ai/i);
    // Analisar a foto já custa: descobrir a falta depois seria cobrar por um
    // trabalho que não termina.
    expect(rede.chamadas).toHaveLength(0);
  });

  it("foto fora de http(s) é recusada sem gastar nada", async () => {
    const rede = redeSimulada();
    await expect(pedir({ photo_url: "javascript:alert(1)" })).rejects.toThrow(/http/i);
    expect(rede.chamadas).toHaveLength(0);
  });
});

describe("uma imagem que falha não derruba as outras", () => {
  it("devolve as que saíram e relata a que falhou", async () => {
    redeSimulada({ promptsGerados: 3, kieFalhaNa: 2 });
    const { resultado } = await pedirEBuscar({ photo_url: FOTO, count: 3 });
    expect(resultado.imageUrls).toHaveLength(2);
    expect(resultado.status, "duas de três é parcial, não falha").toBe("parcial");
    expect(resultado.pecas.filter((p) => p.estado === "falhou")).toHaveLength(1);
    // O recado diz quantas saíram, para o assistente não descartar as boas.
    expect(resultado.note).toContain("2 de 3");
  });
});

// ============================================================================
// O QUE O SEGUNDO PLANO PRECISA GARANTIR.
//
// A ferramenta deixou de esperar pelas imagens porque a espera não cabia no
// protocolo: até 120s por imagem, em sequência, contra um cliente MCP que
// desiste em 60s. O resultado era o pior possível — o cliente via erro, o
// servidor terminava e cobrava, e ninguém recebia as peças.
//
// Trocar espera por consulta resolve isso e cria riscos novos, que são o que
// estes testes cobrem.
// ============================================================================

describe("o pedido responde rápido e o resultado vem depois", () => {
  it("a CRIAÇÃO não consulta o andamento — era ela que estourava o tempo", async () => {
    const rede = redeSimulada({ promptsGerados: 3 });
    await pedir({ photo_url: FOTO, count: 3 });
    // Criar as tarefas é um POST por imagem. Nenhuma consulta de status.
    const consultas = rede.chamadas.filter((c) => c.url.includes("recordInfo"));
    expect(consultas, "a criação voltou a esperar pelas imagens").toHaveLength(0);
  });

  it("enquanto gera, o status é 'gerando' e o recado manda esperar", async () => {
    // A rede responde "ainda processando": é o estado real nos primeiros
    // segundos de qualquer pedido.
    const env = ambiente();
    redeSimulada({ promptsGerados: 2, kieNuncaTermina: true });
    const pedido = await pedir({ photo_url: FOTO, count: 2 }, env);
    const andamento = await consultar(pedido.job_id, env);

    expect(andamento.status).toBe("gerando");
    expect(andamento.imageUrls).toHaveLength(0);
    // Sem o intervalo no recado, o assistente pergunta em laço sem acelerar.
    expect(andamento.note).toMatch(/segundos/i);
  });

  it("peça JÁ PRONTA não é perguntada de novo — consultar dez vezes não custa dez", async () => {
    const env = ambiente();
    const rede = redeSimulada({ promptsGerados: 2 });
    const pedido = await pedir({ photo_url: FOTO, count: 2 }, env);

    await consultar(pedido.job_id, env);
    const depoisDaPrimeira = rede.chamadas.filter((c) => c.url.includes("recordInfo")).length;
    await consultar(pedido.job_id, env);
    await consultar(pedido.job_id, env);
    const depoisDeTres = rede.chamadas.filter((c) => c.url.includes("recordInfo")).length;

    expect(depoisDeTres, "o resultado guardado evita reconsultar o Kie.ai").toBe(depoisDaPrimeira);
  });

  it("o resultado sobrevive entre consultas — quem guarda é o KV, não a memória", async () => {
    const env = ambiente();
    redeSimulada({ promptsGerados: 2 });
    const pedido = await pedir({ photo_url: FOTO, count: 2 }, env);
    await consultar(pedido.job_id, env);

    // A segunda consulta não fala com o Kie.ai e ainda assim devolve tudo.
    const segunda = await consultar(pedido.job_id, env);
    expect(segunda.imageUrls).toHaveLength(2);
    expect(segunda.status).toBe("pronto");
  });

  it("identificador desconhecido diz o que houve, em vez de devolver vazio", async () => {
    const env = ambiente();
    redeSimulada();
    await expect(consultar("nao-existe", env)).rejects.toThrow(/não encontrado|expira/i);
  });

  it("FALHA DE REDE na consulta não condena a peça", async () => {
    // O Kie.ai continua trabalhando. Marcar "falhou" aqui descartaria uma
    // imagem paga que talvez já esteja pronta.
    const env = ambiente();
    const rede = redeSimulada({ promptsGerados: 1, kieConsultaCai: true });
    const pedido = await pedir({ photo_url: FOTO, count: 1 }, env);

    const andamento = await consultar(pedido.job_id, env);
    expect(andamento.status, "rede ruim não é peça perdida").toBe("gerando");

    // Com a rede de volta, a mesma peça termina normalmente.
    rede.consertarRede();
    const depois = await consultar(pedido.job_id, env);
    expect(depois.status).toBe("pronto");
    expect(depois.imageUrls).toHaveLength(1);
  });
});
