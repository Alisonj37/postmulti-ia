import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { TOOLS } from "../../functions/_middleware";
import {
  ESTILOS_DE_CRIATIVO,
  MAXIMO_DE_IMAGENS,
  MINIMO_DE_IMAGENS,
  MODELOS_COM_REFERENCIA,
  quantidadeValida,
} from "../../cf-shared/criativos";

// ============================================================================
// O ROBÔ DE CRIATIVOS PELO MCP.
//
// O pedido foi direto: o assistente precisa alcançar o robô. O risco de uma
// ferramenta assim não é ela não funcionar — é ela funcionar PARECIDO. Se a
// declaração descrever outros estilos, ou aceitar um modelo que não usa a foto
// de referência, o assistente gera uma imagem bonita de um produto genérico e
// chama isso de anúncio. Ninguém vê erro: só a peça não vende.
//
// Por isso o que estes testes cobram é CORRESPONDÊNCIA — entre o que a
// ferramenta anuncia e o que o módulo compartilhado de fato oferece.
// ============================================================================

const ferramenta = TOOLS.find((t) => t.name === "generate_criativos");
const middleware = readFileSync("functions/_middleware.ts", "utf-8");
// A tela e o assistente passaram a usar o mesmo caminho: as regras moram aqui.
const servico = readFileSync("cf-shared/criativosServico.ts", "utf-8");

describe("a ferramenta existe e está ligada", () => {
  it("está declarada na lista que o assistente lê", () => {
    expect(ferramenta, "generate_criativos não aparece em TOOLS").toBeTruthy();
  });

  it("está ligada ao executor — declarar sem executar é o defeito clássico", () => {
    // Uma ferramenta anunciada e sem `case` correspondente aparece para o
    // assistente, ele a chama, e recebe "ferramenta desconhecida".
    expect(middleware).toContain('case "generate_criativos":');
    expect(middleware).toContain("return toolGenerateCriativos(env, args);");
  });

  it("exige a foto: sem ela não há anúncio, só imagem inventada", () => {
    const schema = ferramenta!.inputSchema as { required?: string[]; properties: Record<string, unknown> };
    expect(schema.required).toContain("photo_url");
    expect(schema.properties).toHaveProperty("photo_url");
  });
});

describe("o que a ferramenta anuncia bate com o que o app oferece", () => {
  it("os estilos são exatamente os do módulo, sem inventar nem esquecer", () => {
    const schema = ferramenta!.inputSchema as { properties: { style: { enum: string[] } } };
    expect([...schema.properties.style.enum].sort()).toEqual(ESTILOS_DE_CRIATIVO.map((e) => e.id).sort());
  });

  it("só oferece modelo que ACEITA foto de referência", () => {
    // É a linha que decide se o anúncio mostra o produto da pessoa. Um modelo
    // sem referência geraria um produto parecido, e a peça perderia o sentido.
    const schema = ferramenta!.inputSchema as { properties: { model: { enum: string[] } } };
    expect([...schema.properties.model.enum].sort()).toEqual(MODELOS_COM_REFERENCIA.map((m) => m.id).sort());
  });

  it("a descrição avisa do custo e do teto", () => {
    expect(ferramenta!.description).toContain(String(MAXIMO_DE_IMAGENS));
    expect(ferramenta!.description.toLowerCase()).toContain("paga");
  });

  it("a descrição diz quando NÃO usar, para não brigar com generate_image", () => {
    expect(ferramenta!.description).toContain("generate_image");
  });
});

describe("o dinheiro do cliente tem freio, também por conversa", () => {
  it("pedido exagerado cai no teto", () => {
    expect(quantidadeValida(50)).toBe(MAXIMO_DE_IMAGENS);
  });

  it("pedido estragado cai no MÍNIMO, nunca no máximo", () => {
    // "faz uns dez" digitado errado não pode virar dez cobranças.
    for (const ruim of [undefined, null, "muitos", NaN, -3, 0]) {
      expect(quantidadeValida(ruim), `entrada: ${String(ruim)}`).toBe(MINIMO_DE_IMAGENS);
    }
  });

  it("a implementação usa o teto compartilhado, não um número solto", () => {
    const impl = middleware.slice(middleware.indexOf("async function toolGenerateCriativos"));
    const corpo = impl.slice(0, impl.indexOf("\nasync function "));
    expect(corpo).toContain("iniciarJobDeCriativos(");
    expect(corpo).toContain("quantidade: args.count");
    expect(servico).toContain("quantidadeValida(pedido.quantidade");
    expect(servico).toContain("inputImage: fotoUrl");
  });

  it("uma tarefa recusada não derruba as outras, e a recusa fica registrada", () => {
    const impl = middleware.slice(middleware.indexOf("async function toolGenerateCriativos"));
    const corpo = impl.slice(0, impl.indexOf("\nasync function "));
    // Cada peça carrega o próprio estado; uma recusa vira `falhou` com motivo,
    // em vez de interromper as demais.
    expect(corpo).toContain("iniciarJobDeCriativos(");
    expect(servico).toContain('estado: "falhou"');
    expect(servico).toContain("erro:");
  });

  it("NÃO ESPERA pelas imagens — é o que impede o timeout do cliente MCP", () => {
    const impl = middleware.slice(middleware.indexOf("async function toolGenerateCriativos"));
    const corpo = impl.slice(0, impl.indexOf("\nasync function "));
    // generateKieImage cria a tarefa E espera até 120s por ela. Com seis
    // imagens em sequência isso passa de doze minutos, contra um cliente que
    // desiste em sessenta segundos. A criação sozinha responde na hora.
    expect(corpo, "voltar a esperar reintroduz o timeout").not.toContain("generateKieImage");
    expect(corpo).toContain("createKieImageTask");
  });

  it("a ferramenta de consulta existe e está ligada ao executor", () => {
    expect(TOOLS.some((t) => t.name === "get_criativos_job"), "get_criativos_job não aparece em TOOLS").toBe(true);
    expect(middleware).toContain('case "get_criativos_job":');
    expect(middleware).toContain("return toolGetCriativosJob(env, args);");
  });

  it("a declaração manda ESPERAR entre consultas", () => {
    // Sem isso o assistente pergunta em laço, sem acelerar nada.
    const consulta = TOOLS.find((t) => t.name === "get_criativos_job")!;
    expect(consulta.description).toMatch(/espere|aguarde/i);
    expect(ferramenta!.description).toContain("get_criativos_job");
  });

  it("cobra as duas chaves ANTES de gastar qualquer coisa", () => {
    const impl = middleware.slice(middleware.indexOf("async function toolGenerateCriativos"));
    const corpo = impl.slice(0, impl.indexOf("\nasync function "));
    const ondeChecaKie = corpo.indexOf("Cadastre a chave do Kie.ai");
    const ondeAnalisa = corpo.indexOf("analisarProdutoComVisao");
    expect(ondeChecaKie).toBeGreaterThan(-1);
    // Analisar a foto já custa. Descobrir que falta a chave do Kie.ai depois
    // disso seria cobrar do cliente por um trabalho que não termina.
    expect(ondeChecaKie).toBeLessThan(ondeAnalisa);
  });

  it("exige o KV ANTES de gastar — senão o job_id nasce órfão", () => {
    const impl = middleware.slice(middleware.indexOf("async function toolGenerateCriativos"));
    const corpo = impl.slice(0, impl.indexOf("\nasync function "));
    const ondeExigeKv = corpo.indexOf("kvDosCriativos(env)");
    const ondeAnalisa = corpo.indexOf("analisarProdutoComVisao");
    expect(ondeExigeKv, "a exigência do KV sumiu").toBeGreaterThan(-1);
    // Sem KV o job não tem onde ser gravado. Descobrir isso no fim significa
    // ter pago a visão, a escrita e seis imagens para devolver um job_id que
    // nenhuma consulta encontra depois.
    expect(ondeExigeKv).toBeLessThan(ondeAnalisa);
  });

  it("grava o job sem `?.` — a gravação silenciosamente pulada é o mesmo órfão", () => {
    const impl = middleware.slice(middleware.indexOf("async function toolGenerateCriativos"));
    const corpo = impl.slice(0, impl.indexOf("\nasync function "));
    expect(corpo).toContain("await kv.put(chaveDoJobDeCriativos(job.jobId)");
    expect(corpo, "`env.PMIA_KV?.put` engole a falha e devolve job_id assim mesmo").not.toContain("PMIA_KV?.put");
  });
});
