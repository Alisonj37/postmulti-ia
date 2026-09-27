// Inteligência Viral — pesquisa com IA. Rota: /api/viral-intelligence-pesquisa
//
//   POST { topic, niche, country, platform, idioma, sourceUrls }
//
// Procura o tema na web com as chaves de busca da conta (Jina, Firecrawl,
// Tavily ou Exa — as mesmas da Central de Scraping, com o mesmo cache de 1 h
// e o mesmo rodízio), lê as páginas que a pessoa indicou e pede à IA as
// notas, o porquê de cada uma e as ideias, no idioma do público.
//
// Conta 1 uso de IA do plano.

import { chaveGuardada } from "../../cf-shared/chavesDaConta";
import { resolveServerModel } from "../../cf-shared/aiModels";
import { extrairEconomizando, pesquisarEconomizando } from "../../cf-shared/economiaDeScraping";
import type { KVNamespace } from "../../cf-shared/kvStore";
import type { ScrapeKeys } from "../../cf-shared/scraping";
import { generateServerText } from "../../cf-shared/serverAi";
import { guardarRegistro, lerPedido, pesquisarOportunidade } from "../../cf-shared/viralServico";
import { abrirViral } from "./viral-intelligence";
import type { AcessoEnv } from "../../cf-shared/acesso";

interface Env extends AcessoEnv {
  VIRAL_INTELLIGENCE_ENABLED?: string;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);
  const aberto = await abrirViral(request, env);
  if (aberto instanceof Response) return aberto;
  const kv = aberto.kv as unknown as KVNamespace;

  const pedido = lerPedido((await request.json().catch(() => ({}))) as Record<string, unknown>);
  if (typeof pedido === "string") return json({ error: pedido }, 400);

  // As chaves são conferidas ANTES de gastar: sem busca não há fonte, e sem
  // IA não há análise.
  const busca: ScrapeKeys = {
    jina: await chaveGuardada(kv, "jina"),
    firecrawl: await chaveGuardada(kv, "firecrawl"),
    tavily: await chaveGuardada(kv, "tavily"),
    exa: await chaveGuardada(kv, "exa"),
  };
  if (!busca.jina && !busca.firecrawl && !busca.tavily && !busca.exa) {
    return json({ error: "Para pesquisar, cadastre ao menos uma chave de busca (Jina, Firecrawl, Tavily ou Exa) em Configurações. Sem ela, use “Avaliar com minhas notas”.", falta: "busca" }, 400);
  }
  const openai = await chaveGuardada(kv, "openai");
  const openrouter = await chaveGuardada(kv, "openrouter");
  if (!openai && !openrouter) {
    return json({ error: "Cadastre sua chave da OpenAI ou do OpenRouter em Configurações.", falta: "ia" }, 400);
  }
  const modelo = resolveServerModel(await chaveGuardada(kv, "modelo_servidor"));

  try {
    const registro = await pesquisarOportunidade(
      {
        buscar: async (consulta, foco) => (await pesquisarEconomizando(kv, consulta, busca, foco)).results,
        extrair: (url) => extrairEconomizando(kv, url, busca),
        escrever: (prompt) => generateServerText({ openai: openai || null, openrouter: openrouter || null, model: modelo.model }, prompt, 2200),
        novoId: () => crypto.randomUUID(),
        agora: () => Date.now(),
      },
      pedido,
    );
    await guardarRegistro(aberto.kv, registro, true);
    return json({ record: registro }, 201);
  } catch (erro) {
    return json({ error: erro instanceof Error ? erro.message : "Não foi possível pesquisar." }, 502);
  }
};
