import { describe, expect, it } from "vitest";
import { baseDoAtendente, perguntasDoFaq, textoLimpo } from "../../cf-shared/baseDoAtendente";
import { PLANOS_PAGOS } from "../../cf-shared/pagamento";
import { LIMITES } from "../../cf-shared/limitesDoPlano";
import { pt } from "../../src/locales/pt-BR";
import { CHAVE_WHATSAPP_AUTOMACAO, lerAutomacao, promptDoAtendente, WHATSAPP_AUTOMACAO_PADRAO } from "../../cf-shared/whatsappAutomacao";

// ============================================================================
// A BASE DO ATENDENTE VEM DO APLICATIVO, NÃO DE UM TEXTO ESCRITO À MÃO.
//
// O que importa: o preço que o robô fala é o que o checkout cobra, todas as
// perguntas do FAQ estão lá, e mudar um preço muda a resposta sem ninguém
// lembrar de "retreinar" nada.
// ============================================================================

const URL = "https://app.exemplo";

describe("base do atendente", () => {
  it("traz o preço de cada plano igual ao do checkout, em reais e dólares", () => {
    const base = baseDoAtendente(URL);
    for (const plano of PLANOS_PAGOS) {
      expect(base).toContain(`${plano.nome}: R$ ${plano.precoBRL.mensal.toLocaleString("pt-BR")}/mês`);
      expect(base).toContain(`R$ ${plano.precoBRL.anual.toLocaleString("pt-BR")}/ano`);
      expect(base).toContain(`US$ ${plano.precoUSD.mensal}/mês`);
    }
    expect(base).toContain(`${LIMITES.free.posts} publicações por mês em cada rede`);
    expect(base).toContain(`${LIMITES.pro.ia} gerações de IA por mês`);
    expect(base).toContain("publicações ilimitadas");
    expect(base).toContain(`Assinar ou renovar: ${URL}/planos`);
  });

  it("mudou o preço, a base muda junto — não há o que retreinar", () => {
    const pro = PLANOS_PAGOS.find((p) => p.id === "pro")!;
    const original = pro.precoBRL.mensal;
    try {
      pro.precoBRL.mensal = 59;
      expect(baseDoAtendente(URL)).toContain("Pro: R$ 59/mês");
    } finally {
      pro.precoBRL.mensal = original;
    }
  });

  it("inclui TODAS as perguntas do FAQ do site, com as respostas", () => {
    const noSite = Object.keys(pt).filter((k) => /^faq\.g\d+q\d+$/.test(k));
    const faq = perguntasDoFaq(URL);
    expect(faq).toHaveLength(noSite.length);
    expect(faq.length).toBeGreaterThanOrEqual(20);
    const base = baseDoAtendente(URL);
    for (const item of faq) {
      expect(base).toContain(`P: ${item.pergunta}`);
      expect(base).toContain(`R: ${item.resposta}`);
    }
  });

  it("sai limpa: sem {app}, sem **negrito**, links com o endereço do site", () => {
    const base = baseDoAtendente(URL);
    expect(base).not.toContain("{app}");
    expect(base).not.toContain("**");
    expect(base).toContain(`Política de Privacidade (${URL}/privacidade)`);
    expect(base).toContain(`Criar Post (${URL}/compose)`);
    expect(textoLimpo("O **{app}** usa `x` [aqui](/faq)", URL)).toBe(`O PostMulti IA usa x aqui (${URL}/faq)`);
  });

  it("cobre recursos, primeiros passos, MCP e privacidade", () => {
    const base = baseDoAtendente(URL);
    for (const trecho of ["# RECURSOS", "Comentário vira DM", "# PRIMEIROS PASSOS", "servidor MCP", "# PRIVACIDADE", "Content Studio"]) {
      expect(base).toContain(trecho);
    }
  });
});

describe("prompt do atendente", () => {
  const historico = [{ papel: "cliente" as const, texto: "Quanto custa o Pro?" }];

  it("leva a base inteira e as regras de não inventar", () => {
    const prompt = promptDoAtendente(WHATSAPP_AUTOMACAO_PADRAO, historico, URL);
    expect(prompt).toContain(baseDoAtendente(URL));
    expect(prompt).toContain("Não invente preços");
    expect(prompt).toContain("Cliente: Quanto custa o Pro?");
    expect(prompt).not.toContain("INFORMAÇÕES DO DONO");
  });

  it("as informações do dono entram por cima da base quando existem", () => {
    const config = { ...WHATSAPP_AUTOMACAO_PADRAO, atendente: { ...WHATSAPP_AUTOMACAO_PADRAO.atendente, instrucoes: "Cupom OUT20 dá 20% no anual." } };
    expect(promptDoAtendente(config, historico, URL)).toContain("INFORMAÇÕES DO DONO (valem por cima da base quando houver conflito)\nCupom OUT20 dá 20% no anual.");
  });

  it("o texto de fábrica antigo (sete redes) não vira informação do dono", async () => {
    const antigo = "O PostMulti IA é uma plataforma para criar conteúdo com IA e publicar em várias redes sociais (Instagram, Facebook, TikTok, LinkedIn, YouTube, X e Pinterest) de um lugar só, com agenda, vídeos e artigos. Os planos e preços estão na página de planos do site.";
    const kv = { get: async (k: string) => (k === CHAVE_WHATSAPP_AUTOMACAO ? JSON.stringify({ atendente: { ativo: true, instrucoes: antigo, limiteDiario: 50 } }) : null), put: async () => {} };
    const config = await lerAutomacao(kv);
    expect(config.atendente.instrucoes).toBe("");
    expect(config.atendente.limiteDiario).toBe(50);
  });
});
