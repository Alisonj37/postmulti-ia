import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  avaliarDuracao,
  MAXIMO_DE_SEGUNDOS,
  MINIMO_DE_SEGUNDOS,
  promptDeVideoUnico,
} from "../../cf-shared/videoUnico";

// ============================================================================
// O VÍDEO INTEIRO NUMA GERAÇÃO SÓ.
//
// Pedido do dono: fazer o Seedance entregar um vídeo completo, sem dividir em
// cenas e sem render final. Dá — até doze segundos, que é o limite da API da
// BytePlus. Acima disso nenhum modelo do aplicativo resolve: o Veo, do Kie.ai,
// para em dez.
//
// O risco deste recurso não é falhar. É CORTAR CALADO: pedir dezesseis
// segundos, receber doze, e a pessoa achar que o aplicativo errou. Por isso a
// regra de duração é testada com mais cuidado que o prompt.
// ============================================================================

describe("a duração pedida contra o limite real do Seedance", () => {
  it("o que cabe passa intacto", () => {
    for (const segundos of [2, 5, 8, 12]) {
      expect(avaliarDuracao(segundos)).toEqual({ segundos, precisaDeCenas: false });
    }
  });

  it("O QUE NÃO CABE É DENUNCIADO, não cortado em silêncio", () => {
    // `precisaDeCenas` é o que faz a tela AVISAR em vez de entregar menos do
    // que foi pedido. Sem ele, dezesseis segundos viram doze sem explicação.
    const veredicto = avaliarDuracao(16);
    expect(veredicto.precisaDeCenas, "16s tem que mandar para a montagem por cenas").toBe(true);
    expect(veredicto.segundos).toBe(MAXIMO_DE_SEGUNDOS);
  });

  it("no Gemini Omni Flash 1.1 o limite é 10s (aceita até 10s e avisa acima de 10s)", () => {
    expect(avaliarDuracao(10, "gemini-omni-1.1-flash")).toEqual({
      segundos: 10,
      precisaDeCenas: false,
    });
    expect(avaliarDuracao(11, "gemini-omni-1.1-flash")).toEqual({
      segundos: 10,
      precisaDeCenas: true,
    });
  });

  it("o limite é o da BytePlus, não um número inventado aqui", () => {
    const rota = readFileSync("functions/api/hyperframes-byteplus.ts", "utf-8");
    // A rota corta pelo limite de cada modelo: 12 no Seedance 1.x (o menor),
    // 15 no 2.0 e 30 no 2.5. O vídeo único promete o menor deles; se os
    // números divergirem, a tela prometeria uma duração que o servidor não entrega.
    expect(rota).toContain("Math.min(maxSegundos(selectedModel), duration)");
    expect(rota).toContain(`BYTEPLUS_REFERENCE_MODELS.has(model) ? 15 : ${MAXIMO_DE_SEGUNDOS})`);
  });

  it("entrada estragada cai no mínimo, nunca no máximo", () => {
    // Vale dinheiro: vídeo mais longo custa mais. Campo vazio não pode virar
    // o pedido mais caro.
    for (const ruim of [undefined, null, "", "muitos", NaN, -5, 0]) {
      expect(avaliarDuracao(ruim), `entrada: ${String(ruim)}`).toEqual({
        segundos: MINIMO_DE_SEGUNDOS,
        precisaDeCenas: false,
      });
    }
  });

  it("número quebrado vira inteiro", () => {
    expect(avaliarDuracao(7.6).segundos).toBe(8);
  });
});

describe("o roteiro inteiro vira um prompt", () => {
  const ROTEIRO = "O novo iPhone 18 chega com chip A20 Pro e câmera variável.";

  it("o conteúdo do cliente entra no pedido", () => {
    expect(promptDeVideoUnico({ roteiro: ROTEIRO })).toContain(ROTEIRO);
  });

  it("PEDE UMA TOMADA CONTÍNUA — é o que evita a cara de emenda", () => {
    // Sem esta instrução o Seedance inventa cortes, e o vídeo fica com a mesma
    // aparência costurada que este modo existe para evitar.
    const prompt = promptDeVideoUnico({ roteiro: ROTEIRO });
    expect(prompt).toMatch(/continuous/i);
    expect(prompt).toMatch(/single flowing take/i);
  });

  it("proíbe texto na imagem", () => {
    // Texto gerado por IA sai torto, e o vídeo é para publicar.
    const prompt = promptDeVideoUnico({ roteiro: ROTEIRO });
    expect(prompt).toMatch(/no on-screen text/i);
    expect(prompt).toMatch(/no watermark/i);
  });

  it("o CTA entra como INTENÇÃO visual, não como frase a escrever", () => {
    const prompt = promptDeVideoUnico({ roteiro: ROTEIRO, cta: "siga o perfil" });
    expect(prompt).toContain("siga o perfil");
    expect(prompt).toMatch(/visually invites/i);
  });

  it("marca e instrução própria entram quando existem, e somem quando não", () => {
    const comTudo = promptDeVideoUnico({ roteiro: ROTEIRO, marca: "PostMulti", instrucaoPropria: "tom noturno" });
    expect(comTudo).toContain("PostMulti");
    expect(comTudo).toContain("tom noturno");

    const semNada = promptDeVideoUnico({ roteiro: ROTEIRO });
    expect(semNada).not.toMatch(/brand/i);
  });

  it("roteiro vazio não vira prompt — não se gasta por engano", () => {
    for (const vazio of ["", "   ", "\n\n"]) {
      expect(promptDeVideoUnico({ roteiro: vazio })).toBe("");
    }
  });
});

describe("o modo está ligado na tela, e não só no módulo", () => {
  const tela = () => readFileSync("src/pages/HyperframesStudio.tsx", "utf-8");

  it("existe um botão que chama a geração única", () => {
    expect(tela()).toContain("gerarVideoUnico");
    expect(tela()).toContain("promptDeVideoUnico");
  });

  it("NÃO passa pelo render final — é o ponto do recurso", () => {
    const fonte = tela();
    const inicio = fonte.indexOf("const gerarVideoUnico");
    const corpo = fonte.slice(inicio, fonte.indexOf("const montarCenasBytePlus"));
    // Se ele chamasse o render, teria as mesmas esperas e o mesmo travamento
    // que motivaram este caminho.
    expect(corpo).not.toContain("startRender");
    expect(corpo).toContain("generateBytePlusMedia");
  });

  it("avisa antes de gerar quando a duração não cabe", () => {
    const fonte = tela();
    const inicio = fonte.indexOf("const gerarVideoUnico");
    const corpo = fonte.slice(inicio, fonte.indexOf("const montarCenasBytePlus"));

    // A conferência é sobre a ORIGEM do veredicto, não sobre a palavra estar
    // escrita em algum lugar. A primeira versão deste teste só procurava o
    // nome "precisaDeCenas" no corpo — e passou quando eu o substituí por
    // `const precisaDeCenas = false`, que é exatamente o defeito que ele devia
    // pegar. Procurar palavra não é procurar comportamento.
    expect(corpo, "o veredicto tem que vir de avaliarDuracao").toMatch(
      /const\s*\{[^}]*precisaDeCenas[^}]*\}\s*=\s*avaliarDuracao\(/,
    );
    // E tem que ABORTAR: sem o return, avisar não impede a cobrança.
    //
    // A conferência é no trecho ENTRE o aviso e a primeira chamada paga. Um
    // regex de bloco não serve: `[\s\S]*?return;` atravessa as chaves e casa
    // com um return de muito mais adiante — foi o que aconteceu na primeira
    // tentativa, e o teste passou com o return removido.
    const doAvisoAteGastar = corpo.slice(
      corpo.indexOf("if (precisaDeCenas)"),
      corpo.indexOf("generateBytePlusMedia"),
    );
    expect(doAvisoAteGastar, "o aviso precisa interromper a geração").toContain("return;");
    expect(corpo.indexOf("precisaDeCenas")).toBeLessThan(corpo.indexOf("generateBytePlusMedia"));
  });
});
