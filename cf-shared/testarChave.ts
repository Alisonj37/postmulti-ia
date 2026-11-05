// "Essa chave que eu colei funciona?"
//
// ===================== POR QUE ISTO VALE UMA ENTREGA =====================
//
// A Central de APIs aceitava qualquer texto. Quem colava uma chave com um
// caractere a menos, ou a chave de teste no lugar da de produção, só descobria
// o erro na primeira geração — minutos depois, numa tela diferente, com uma
// mensagem do provedor que não diz "sua chave está errada".
//
// Num aplicativo vendido por anúncio isso é onde o cadastro morre: não há
// ninguém para segurar a mão de cada pessoa que chega às três da manhã.
//
// ================= TRÊS REGRAS QUE O TESTE NÃO QUEBRA =================
//
// 1. NÃO GASTA DINHEIRO DE NINGUÉM. Só chamadas de leitura e gratuitas. Um
//    "teste" que consome crédito faria a pessoa pagar para descobrir que a
//    chave dela é válida.
//
// 2. NÃO CRIA NADA. Nenhuma chamada aqui gera imagem, publica post ou deixa
//    rastro na conta do provedor.
//
// 3. NÃO CHUTA. Serviço sem uma verificação barata e inequívoca é declarado
//    NÃO TESTÁVEL, e a tela diz isso. Um "funciona" falso é pior do que botão
//    nenhum: manda a pessoa procurar o defeito no lugar errado.
//
// ============ A DIFERENÇA QUE MAIS IMPORTA: RECUSADA ≠ FORA DO AR ============
//
// 401/403 é a chave errada. 500, tempo esgotado ou rede caída é o PROVEDOR com
// problema — e dizer "sua chave é inválida" nesse caso faz a pessoa apagar uma
// chave perfeitamente boa e gerar outra, que vai falhar igual.

import { type KVNamespace } from "./kvStore";
import { chaveGuardada } from "./chavesDaConta";

export type MotivoDoTeste =
  | "ok"
  | "sem-chave"
  | "chave-recusada"
  | "servico-fora"
  | "demorou"
  | "nao-testavel";

export interface ResultadoDoTeste {
  /** Existe verificação barata e confiável para este serviço? */
  testavel: boolean;
  ok: boolean;
  motivo: MotivoDoTeste;
  /** O que o provedor respondeu, quando disse algo útil. Vai para a tela. */
  detalhe?: string;
}

/** Dez segundos: acima disso o provedor está com problema, não a chave. */
export const PRAZO_DO_TESTE_MS = 10_000;

/**
 * Quem sabe testar, e como.
 *
 * Todos são GET, todos gratuitos, todos sem efeito colateral. Serviço que não
 * está nesta lista devolve `nao-testavel` — ver a regra 3 no topo.
 */
const COMO_TESTAR: Record<string, { url: string; cabecalho: (chave: string) => Record<string, string> }> = {
  // Lista os modelos disponíveis. É a verificação canônica da OpenAI: não
  // consome tokens e responde 401 na hora com chave errada.
  openai: {
    url: "https://api.openai.com/v1/models",
    cabecalho: (chave) => ({ Authorization: `Bearer ${chave}` }),
  },
  // Google Gemini (endpoint compatível com OpenAI do Google AI Studio).
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai/models",
    cabecalho: (chave) => ({ Authorization: `Bearer ${chave}` }),
  },
  gemini_2: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai/models",
    cabecalho: (chave) => ({ Authorization: `Bearer ${chave}` }),
  },
  // Devolve os dados da própria chave (limite e crédito). Gratuito.
  //
  // O endereço é `/auth/key`, e não `/key`: é o que a validação que já existia
  // no navegador usa há tempo, então está provado contra a API de verdade.
  openrouter: {
    url: "https://openrouter.ai/api/v1/auth/key",
    cabecalho: (chave) => ({ Authorization: `Bearer ${chave}` }),
  },
};

/**
 * A Meta é o caso especial: a verificação precisa de DOIS campos juntos.
 *
 * `client_credentials` troca App ID + App Secret por um token de aplicativo. É
 * o mesmo caminho que o login usa, é gratuito e não cria nada — e é de longe a
 * configuração que mais dá trabalho neste aplicativo, então vale a exceção.
 */
const META_ID = "meta_app_id";
const META_SECRET = "meta_app_secret";
const GRAPH = "https://graph.facebook.com/v21.0";

/** Os campos que ganham botão de testar. */
export function podeTestar(nome: string): boolean {
  return nome in COMO_TESTAR || nome === META_ID || nome === META_SECRET;
}

const naoTestavel: ResultadoDoTeste = { testavel: false, ok: false, motivo: "nao-testavel" };

/**
 * Traduz a resposta HTTP em veredito.
 *
 * A separação entre "recusada" e "fora do ar" está aqui, num lugar só, porque
 * é a decisão que os dois provedores compartilham e a que não pode divergir.
 */
async function veredito(resposta: Response): Promise<ResultadoDoTeste> {
  if (resposta.ok) return { testavel: true, ok: true, motivo: "ok" };

  const corpo = await resposta.text().catch(() => "");
  // O detalhe é cortado: mensagem de provedor às vezes vem com um HTML inteiro,
  // e a tela precisa de uma linha, não de uma página.
  const detalhe = corpo.slice(0, 200) || undefined;

  if (resposta.status === 401 || resposta.status === 403) {
    return { testavel: true, ok: false, motivo: "chave-recusada", detalhe };
  }
  // 429 entra em "fora do ar" de propósito: a chave está CERTA, só passou do
  // limite. Chamar isso de recusada faria a pessoa trocar uma chave boa.
  return { testavel: true, ok: false, motivo: "servico-fora", detalhe };
}

async function comPrazo(url: string, cabecalho: Record<string, string>): Promise<ResultadoDoTeste> {
  const controle = new AbortController();
  const alarme = setTimeout(() => controle.abort(), PRAZO_DO_TESTE_MS);
  try {
    return await veredito(await fetch(url, { headers: cabecalho, signal: controle.signal }));
  } catch (erro) {
    // Abortado por tempo, DNS caído, rede fora — nada disso diz que a chave é
    // ruim, e por isso nenhum destes vira "chave-recusada".
    const demorou = erro instanceof Error && erro.name === "AbortError";
    return {
      testavel: true,
      ok: false,
      motivo: demorou ? "demorou" : "servico-fora",
      detalhe: erro instanceof Error && !demorou ? erro.message.slice(0, 200) : undefined,
    };
  } finally {
    clearTimeout(alarme);
  }
}

/**
 * Testa a chave JÁ GUARDADA, lendo do KV escopado da conta.
 *
 * O valor não vem da tela: o navegador só enxerga a versão mascarada, e mandar
 * a chave de volta para o servidor num teste seria expor em trânsito algo que
 * hoje nunca sai do KV.
 */
export async function testarChaveGuardada(kv: KVNamespace | undefined, nome: string): Promise<ResultadoDoTeste> {
  if (!podeTestar(nome)) return naoTestavel;

  if (nome === META_ID || nome === META_SECRET) {
    const id = await chaveGuardada(kv, META_ID);
    const segredo = await chaveGuardada(kv, META_SECRET);
    // Um sem o outro não é testável nem utilizável: a tela pede os dois.
    if (!id || !segredo) return { testavel: true, ok: false, motivo: "sem-chave" };
    const url =
      `${GRAPH}/oauth/access_token?grant_type=client_credentials` +
      `&client_id=${encodeURIComponent(id)}&client_secret=${encodeURIComponent(segredo)}`;
    return comPrazo(url, {});
  }

  const chave = await chaveGuardada(kv, nome);
  if (!chave) return { testavel: true, ok: false, motivo: "sem-chave" };

  const teste = COMO_TESTAR[nome];
  return comPrazo(teste.url, teste.cabecalho(chave));
}
