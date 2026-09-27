import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  ESTILOS_DE_CRIATIVO,
  MAXIMO_DE_IMAGENS,
  MINIMO_DE_IMAGENS,
  PROMPT_ANALISE_DO_PRODUTO,
  estiloDeCriativo,
  MODELOS_COM_REFERENCIA,
  lerAnaliseDoProduto,
  modeloComReferencia,
  lerPromptsGerados,
  oQueFalta,
  promptDosCriativos,
  quantidadeValida,
} from "../../cf-shared/criativos";

// O robô de criativos. O que estes testes protegem é o que separa um anúncio
// de uma foto bonita: a análise do produto entrar no prompt, o prompt sair em
// inglês, e o modelo não gerar (nem cobrar) mais imagens do que foi pedido.

const analise = {
  tipo: "produto",
  nome_aparente: "Whey Protein 900g",
  categoria: "suplemento",
  beneficio_visual: "ganho de massa muscular",
  persona: "homens 25-35 que treinam",
  paleta_cores: ["#1a1a1a", "#c8102e"],
};

describe("os estilos", () => {
  it("tem os cinco da fonte, cada um com guia de verdade", () => {
    expect(ESTILOS_DE_CRIATIVO.map((e) => e.id)).toEqual(["auto", "ugc", "pro", "showcase", "comparacao"]);
    for (const estilo of ESTILOS_DE_CRIATIVO) {
      expect(estilo.guia.length, estilo.id).toBeGreaterThan(80);
      expect(estilo.nome, estilo.id).toMatch(/^criativos\.estilo\./);
    }
  });

  it("estilo desconhecido cai no automático, e não quebra", () => {
    expect(estiloDeCriativo("inventado").id).toBe("auto");
    expect(estiloDeCriativo("").id).toBe("auto");
  });

  it("UGC e Showcase pedem coisas OPOSTAS — senão os estilos não serviriam para nada", () => {
    const ugc = estiloDeCriativo("ugc").guia.toLowerCase();
    const showcase = estiloDeCriativo("showcase").guia.toLowerCase();
    expect(ugc).toContain("celular");
    expect(showcase).toContain("estúdio");
  });
});

describe("a análise do produto", () => {
  it("o prompt pede o que serve para ANÚNCIO, não descrição de imagem", () => {
    // É isto que faz o prompt seguinte gerar anúncio em vez de foto bonita.
    for (const campo of ["persona", "beneficio_visual", "estilo_recomendado", "paleta_cores"]) {
      expect(PROMPT_ANALISE_DO_PRODUTO, campo).toContain(campo);
    }
    expect(PROMPT_ANALISE_DO_PRODUTO).toContain("APENAS JSON");
  });

  it("lê o JSON normal", () => {
    expect(lerAnaliseDoProduto(JSON.stringify(analise)).persona).toBe("homens 25-35 que treinam");
  });

  it("AGUENTA O MODELO EMBRULHAR EM ```json", () => {
    // Perder o criativo inteiro por causa de três caracteres seria absurdo.
    const cru = "```json\n" + JSON.stringify(analise) + "\n```";
    expect(lerAnaliseDoProduto(cru).nome_aparente).toBe("Whey Protein 900g");
  });

  it("SEM JSON, O TEXTO CRU SEGUE — melhor que parar", () => {
    const r = lerAnaliseDoProduto("O produto parece um suplemento escuro.");
    expect(r.bruto).toContain("suplemento");
  });

  it("resposta vazia não quebra", () => {
    expect(lerAnaliseDoProduto("")).toHaveProperty("bruto");
  });
});

describe("o prompt que pede os prompts", () => {
  const pedido = {
    detalheDoProduto: "Whey sabor baunilha, 900g",
    analise,
    formato: "1:1",
    quantidade: 3,
    estilo: "ugc",
  };

  it("PEDE EM INGLÊS, mesmo com tudo em português", () => {
    // Modelo de imagem foi treinado majoritariamente em inglês. Não é
    // preferência: pedir em português produz resultado pior.
    expect(promptDosCriativos(pedido)).toContain("EM INGLÊS");
  });

  it("A ANÁLISE ENTRA INTEIRA — é o que liga a foto ao anúncio", () => {
    // Sem ela sai um anúncio genérico de "um produto", que é o que não vende.
    const p = promptDosCriativos(pedido);
    expect(p).toContain("homens 25-35 que treinam");
    expect(p).toContain("ganho de massa muscular");
  });

  it("leva o estilo escolhido, e não sempre o automático", () => {
    expect(promptDosCriativos(pedido)).toContain("UGC Style");
    expect(promptDosCriativos({ ...pedido, estilo: "showcase" })).toContain("Showcase Style");
  });

  it("a instrução da pessoa vira OBRIGATÓRIA, e some quando não há", () => {
    expect(promptDosCriativos({ ...pedido, instrucaoPropria: "sem pessoas" })).toContain("OBRIGATÓRIAS");
    expect(promptDosCriativos(pedido)).not.toContain("OBRIGATÓRIAS");
    // Espaço em branco não conta como instrução.
    expect(promptDosCriativos({ ...pedido, instrucaoPropria: "   " })).not.toContain("OBRIGATÓRIAS");
  });

  it("pede a quantidade e o formato escolhidos", () => {
    const p = promptDosCriativos({ ...pedido, quantidade: 5, formato: "9:16" });
    expect(p).toContain("Crie 5 prompt(s)");
    expect(p).toContain("Formato: 9:16");
  });

  it("O PRODUTO FICA IGUAL À FOTO, sem texto inventado nem promessa que a rede recusa", () => {
    const p = promptDosCriativos(pedido);
    expect(p).toContain("The exact product from the reference image");
    expect(p).toContain("Nunca redesenhe");
    expect(p).toContain("Não escreva texto, preço, slogan");
    expect(p).toContain("Nada de promessa de saúde");
  });

  it("produto sem descrição não deixa um buraco no prompt", () => {
    expect(promptDosCriativos({ ...pedido, detalheDoProduto: "" })).toContain("(não informado)");
  });
});

describe("ler os prompts gerados", () => {
  const tres = JSON.stringify({
    prompts: [
      { prompt: "a man holding the product", descricao: "UGC" },
      { prompt: "studio shot" },
      { prompt: "lifestyle scene" },
    ],
  });

  it("lê a forma normal", () => {
    const r = lerPromptsGerados(tres, 3);
    expect(r).toHaveLength(3);
    expect(r[0].prompt).toBe("a man holding the product");
    expect(r[0].descricao).toBe("UGC");
  });

  it("MODELO GENEROSO NÃO GERA MAIS DO QUE FOI PEDIDO", () => {
    // Cada imagem é uma chamada paga na conta do cliente. Um modelo que
    // devolve cinco quando se pediu duas viraria fatura que ele não esperava.
    expect(lerPromptsGerados(tres, 2)).toHaveLength(2);
  });

  it("aceita lista solta e objeto único", () => {
    expect(lerPromptsGerados('[{"prompt":"a"},{"prompt":"b"}]', 5)).toHaveLength(2);
    expect(lerPromptsGerados('{"prompt":"só um"}', 5)).toHaveLength(1);
  });

  it("aceita lista de strings puras", () => {
    expect(lerPromptsGerados('["primeiro","segundo"]', 5)[1].prompt).toBe("segundo");
  });

  it("descarta prompt vazio em vez de gerar imagem de nada", () => {
    expect(lerPromptsGerados('{"prompts":[{"prompt":"  "},{"prompt":"bom"}]}', 5)).toHaveLength(1);
  });

  it("resposta que não é JSON devolve lista vazia — a tela avisa e não gera", () => {
    expect(lerPromptsGerados("desculpe, não consegui", 3)).toEqual([]);
  });
});

describe("a quantidade", () => {
  it("TEM TETO, porque cada imagem custa dinheiro do cliente", () => {
    expect(quantidadeValida(50)).toBe(MAXIMO_DE_IMAGENS);
    expect(quantidadeValida(0)).toBe(MINIMO_DE_IMAGENS);
    expect(quantidadeValida(-3)).toBe(MINIMO_DE_IMAGENS);
  });

  it("texto e lixo caem no mínimo, não no máximo", () => {
    // Errar para o lado barato: um campo estragado não pode gerar seis imagens.
    expect(quantidadeValida("abc")).toBe(MINIMO_DE_IMAGENS);
    expect(quantidadeValida(undefined)).toBe(MINIMO_DE_IMAGENS);
    expect(quantidadeValida(null)).toBe(MINIMO_DE_IMAGENS);
  });

  it("número quebrado vira inteiro", () => {
    expect(quantidadeValida(3.9)).toBe(3);
  });
});

describe("quais modelos de imagem servem aqui", () => {
  it("SÓ OS QUE ACEITAM A FOTO COMO REFERÊNCIA", () => {
    // Esta é a regra que faz o recurso existir. Um modelo texto→imagem geraria
    // um produto GENÉRICO parecido com o do cliente, em vez do produto dele —
    // bonito e errado, e ninguém perceberia olhando a tela.
    //
    // A conferência é por COMPOSIÇÃO, não por ordem: a ordem virou a escolha
    // do padrão e muda quando o dono quiser, sem que isto aqui deixe de valer.
    expect(MODELOS_COM_REFERENCIA.map((m) => m.id).sort()).toEqual([
      "google/nano-banana",
      "gpt-image-2-text-to-image",
    ]);
  });

  it("O PADRÃO — o primeiro da lista — aceita a foto de referência", () => {
    // A tela e a ferramenta MCP usam `[0]` quando ninguém escolhe, e quem não
    // escolhe é a maioria. Um padrão sem variante de edição geraria produto
    // genérico para quase todo mundo, calado.
    //
    // O teste não fixa QUAL modelo é o padrão: essa é decisão de produto e
    // muda. Fixa a propriedade que não pode mudar junto.
    const padrao = MODELOS_COM_REFERENCIA[0];
    expect(modeloComReferencia(padrao.id), `${padrao.id} é o padrão`).toBe(true);
  });

  it("o padrão de hoje é o GPT Image 2, por escolha do dono", () => {
    // Separado do teste acima de propósito: este documenta uma DECISÃO, e
    // quebrá-lo deve ser um ato consciente de quem mudar de ideia — não um
    // efeito colateral de reordenar a lista por engano.
    expect(MODELOS_COM_REFERENCIA[0].id).toBe("gpt-image-2-text-to-image");
  });

  it("os que NÃO recebem referência ficam de fora, e cada um por um motivo", () => {
    // Nano Banana Pro/2: texto→imagem, sem editId no catálogo do Kie.ai.
    // Seedream: a rota da BytePlus manda só {model, prompt, size} — nunca imagem.
    // FLUX/Lucid/Phoenix: Workers AI, grátis, também sem referência.
    for (const fora of [
      "nano-banana-pro",
      "nano-banana-2",
      "seedream-4-5-251128",
      "@cf/black-forest-labs/flux-1-schnell",
      "bytedance/seedance-2",
    ]) {
      expect(modeloComReferencia(fora), fora).toBe(false);
    }
  });

  it("e a lista bate com quem tem editId no catálogo do Kie.ai", async () => {
    // Guarda contra as duas listas divergirem: se alguém acrescentar um editId
    // lá e esquecer daqui, o modelo novo nunca apareceria nesta tela.
    const { KIE_IMAGE_MODELS } = await import("../../cf-shared/kieai");
    const comEdit = KIE_IMAGE_MODELS.filter((m) => m.editId).map((m) => m.id).sort();
    expect(MODELOS_COM_REFERENCIA.map((m) => m.id).sort()).toEqual(comEdit);
  });
});

describe("o que falta antes de gerar", () => {
  const tudo = { fotoUrl: "https://x/p.jpg", chaveOpenai: true, chaveKie: true };

  it("diz na ordem em que a pessoa resolve", () => {
    expect(oQueFalta({ ...tudo, fotoUrl: "" })).toBe("criativos.faltaFoto");
    expect(oQueFalta({ ...tudo, fotoUrl: "http://x/p.jpg" })).toBe("criativos.fotoInvalida");
    expect(oQueFalta({ ...tudo, chaveOpenai: false })).toBe("criativos.faltaOpenai");
    expect(oQueFalta(tudo)).toBeNull();
  });

  it("A CHAVE DO KIE.AI TAMBÉM É CONFERIDA ANTES — sem ela, análise e textos seriam pagos à toa", () => {
    expect(oQueFalta({ ...tudo, chaveKie: false })).toBe("criativos.faltaKie");
  });

  it("devolve a CHAVE, e não o texto — quem sabe o idioma é a tela", () => {
    expect(oQueFalta({ ...tudo, fotoUrl: "" })).toMatch(/^criativos\./);
  });
});

describe("o robô está ligado na tela, e não só no módulo", () => {
  // A lição das quatro vezes em que um motor ficou ligado a nada nesta sessão.
  const tela = () => readFileSync("src/pages/Criativos.tsx", "utf-8");
  const rota = () => readFileSync("functions/api/criativos.ts", "utf-8");
  const servico = () => readFileSync("cf-shared/criativosServico.ts", "utf-8");

  it("a geração roda no SERVIDOR — fechar a aba não perde imagens pagas", () => {
    const fonte = tela();
    expect(fonte).toContain("pedirCriativos(");
    expect(fonte).toContain("consultarCriativos(");
    // A tela não chama mais o gerador de imagem direto, uma por uma.
    expect(fonte).not.toContain("generateAIImage");
  });

  it("voltar à página retoma o acompanhamento, pelo histórico", () => {
    expect(tela()).toContain("historicoDeCriativos()");
  });

  it("a rota usa o mesmo caminho do assistente, com os prompts do módulo", () => {
    expect(rota()).toContain("iniciarJobDeCriativos(");
    expect(servico()).toContain("promptDosCriativos(");
    expect(servico()).toContain("lerPromptsGerados(");
    expect(servico()).toContain("lerAnaliseDoProduto(");
  });

  it("A FOTO DO PRODUTO VAI COMO REFERÊNCIA — sem isso o anúncio é de outro produto", () => {
    expect(servico()).toContain("inputImage: fotoUrl");
  });

  it("O MODELO DE IMAGEM É ESCOLHIDO, não cravado", () => {
    expect(tela()).toContain("modeloImagem,");
    expect(tela()).toContain("MODELOS_COM_REFERENCIA");
  });

  it("E O MODELO DE TEXTO TAMBÉM — e chega ao servidor", () => {
    expect(tela()).toContain("ModelSelector");
    expect(tela()).toContain("modeloTexto,");
    expect(rota()).toContain("corpo.modeloTexto");
  });

  it("o formato e o estilo escolhidos chegam na geração", () => {
    const fonte = tela();
    expect(fonte).toContain("formato,");
    expect(fonte).toContain("estilo,");
  });

  it("AS DUAS CHAVES SÃO CONFERIDAS ANTES, na tela e na rota", () => {
    expect(tela()).toContain("oQueFalta");
    expect(tela()).toContain('hasApiKey("kieai")');
    expect(rota()).toContain('chaveGuardada(kv, "kieai")');
  });

  it("uma peça que falha aparece com o motivo, sem derrubar as outras", () => {
    expect(tela()).toContain("criativos.pecaFalhou");
  });

  it("a rota de visão existe e usa a chave do cliente, do KV escopado", () => {
    const rota = readFileSync("functions/api/analisar-produto.ts", "utf-8");
    expect(rota).toContain("kvDoPedido(env, identidade)");
    expect(rota).toContain('chaveGuardada(kvDoPedido(env, identidade), "openai")');
  });

  // A análise tem DOIS chamadores: esta rota, que serve a tela, e a ferramenta
  // MCP, que serve o assistente. Se um deles montar o pedido por conta
  // própria, os dois continuam "funcionando" e entregam anúncios diferentes a
  // partir da mesma foto — divergência que ninguém vê, porque nada quebra.
  it("a tela e o assistente olham a foto pela MESMA peça", () => {
    const compartilhado = readFileSync("cf-shared/criativos.ts", "utf-8");
    expect(compartilhado).toContain("PROMPT_ANALISE_DO_PRODUTO");
    // gpt-4o porque precisa ENXERGAR: o padrão barato do servidor não tem visão.
    expect(compartilhado).toContain('model: "gpt-4o"');

    for (const arquivo of ["functions/api/analisar-produto.ts", "functions/_middleware.ts"]) {
      const fonte = readFileSync(arquivo, "utf-8");
      expect(fonte, `${arquivo} deve chamar a análise compartilhada`).toContain("analisarProdutoComVisao");
      expect(fonte, `${arquivo} não pode montar o pedido de visão por conta própria`).not.toContain('model: "gpt-4o"');
    }
  });
});
