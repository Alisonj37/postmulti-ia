// Olhar a foto do produto. Rota: /api/analisar-produto   POST { fotoUrl, detalhe? }
//
// É a única peça do Robô de Criativos que o aplicativo não tinha: ler uma
// IMAGEM com o modelo. Todo o resto — gerar prompt, gerar imagem com Nano
// Banana, guardar na Biblioteca — já existia.
//
// POR QUE NO SERVIDOR, E NÃO NO NAVEGADOR:
//
// A chave da OpenAI é do cliente e mora no KV. Mandá-la ao navegador para
// chamar a OpenAI de lá exporia em trânsito uma chave que hoje nunca sai do
// armazenamento — e é a mesma razão pela qual o teste de chave também roda
// aqui.
//
// O MODELO É FIXO E NÃO É NEGOCIÁVEL AQUI:
//
// `gpt-4o` porque precisa ENXERGAR a foto, e o padrão barato do servidor não
// tem visão. É a exceção consciente à regra de aiModels.ts — declarada aqui,
// numa rota só, em vez de virar permissão geral para gastar mais.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { chaveGuardada } from "../../cf-shared/chavesDaConta";
import { PROMPT_ANALISE_DO_PRODUTO } from "../../cf-shared/criativos";

type Env = AcessoEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  Vary: "Origin",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Só http(s). Um `data:` gigante ou um esquema estranho não vai para a OpenAI. */
function fotoAceitavel(url: string): boolean {
  return /^https?:\/\//i.test(url) && url.length <= 2000;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  let corpo: { fotoUrl?: string; detalhe?: string };
  try {
    corpo = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const fotoUrl = String(corpo.fotoUrl || "").trim();
  if (!fotoAceitavel(fotoUrl)) return json({ error: "Envie a foto do produto por um endereço http(s)." }, 400);

  // A chave é a do cliente, do KV escopado dele. Sem ela não há o que fazer —
  // e dizer isso é melhor do que deixar a OpenAI devolver 401.
  const chave = (await chaveGuardada(kvDoPedido(env, identidade), "openai")).trim();
  if (!chave) {
    return json({ error: "Cadastre sua chave da OpenAI em Configurações para analisar o produto." }, 400);
  }

  // O detalhe que a pessoa escreveu vem ANTES do prompt, como contexto — é o
  // que a fonte fazia, e faz diferença: "é para público fitness" muda a
  // persona que o modelo devolve.
  const detalhe = String(corpo.detalhe || "").trim().slice(0, 500);
  const texto = detalhe ? `CONTEXTO DO PRODUTO: ${detalhe}\n\n${PROMPT_ANALISE_DO_PRODUTO}` : PROMPT_ANALISE_DO_PRODUTO;

  try {
    const resposta = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: texto },
              { type: "image_url", image_url: { url: fotoUrl } },
            ],
          },
        ],
        response_format: { type: "json_object" },
        max_tokens: 1000,
      }),
    });

    const dados = (await resposta.json().catch(() => ({}))) as {
      choices?: { message?: { content?: string } }[];
      error?: { message?: string };
    };
    if (!resposta.ok) {
      return json({ error: dados.error?.message || `A OpenAI recusou a análise (${resposta.status}).` }, 502);
    }
    const conteudo = dados.choices?.[0]?.message?.content || "";
    if (!conteudo) return json({ error: "A OpenAI não devolveu análise." }, 502);

    // O texto cru volta para a tela, e quem interpreta é `lerAnaliseDoProduto`
    // — que sabe aguentar ```json e resposta sem JSON nenhum.
    return json({ ok: true, analise: conteudo });
  } catch (erro) {
    return json({ error: erro instanceof Error ? erro.message : "Não deu para analisar o produto." }, 502);
  }
};
