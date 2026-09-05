// Busca de produto no marketplace, via provedor de dados configurado.
// Rota: /api/product-lookup?q=<termo>  |  ?asin=<ASIN>
//
// Fica no servidor pelo mesmo motivo de /api/kie-generate: a chave do RapidAPI
// não pode chegar ao navegador. O cliente manda o termo, o servidor devolve os
// produtos já normalizados.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { podeHerdarChaveDoDono } from "../../cf-shared/chavesDaConta";
import { readRecord, type KVNamespace } from "../../cf-shared/kvStore";
import {
  detailsRequest,
  parseProductDetails,
  parseSearchResults,
  searchRequest,
  type RapidApiConfig,
} from "../../cf-shared/productLookup";

interface Env extends AcessoEnv {
  RAPIDAPI_KEY?: string;
}

const KEYS_KEY = "api_keys";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

/**
 * A chave vem do KV (cadastrada em Configurações) ou do ambiente — e o ambiente
 * só vale para quem pode herdá-lo. Para o cliente, a busca usa a chave dele ou
 * não acontece: a do ambiente é paga, e é do dono.
 */
async function resolveConfig(env: Env, kv: Parameters<typeof readRecord>[0], herdar: boolean): Promise<RapidApiConfig | null> {
  const stored = await readRecord<Record<string, string>>(kv, KEYS_KEY);
  const key = stored?.rapidapi || (herdar ? env.RAPIDAPI_KEY : "");
  if (!key) return null;
  return { key, host: stored?.rapidapi_host || undefined, country: stored?.rapidapi_country || "BR" };
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "GET") return json({ error: "Método não suportado" }, 405);
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // A busca usa as credenciais do cliente.
  const kv = kvDoPedido(env, identidade);

  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim();
  const asin = url.searchParams.get("asin")?.trim();
  if (!query && !asin) return json({ error: "Informe 'q' (termo de busca) ou 'asin'." }, 400);

  const config = await resolveConfig(env, kv, podeHerdarChaveDoDono(env, identidade));
  if (!config) {
    return json(
      {
        error:
          "Nenhuma chave de busca de produto configurada. Cadastre a chave do RapidAPI em Configurações para pesquisar produtos por palavra — ou continue colando o link do produto, que funciona sem chave.",
      },
      400,
    );
  }

  const { url: target, headers } = asin ? detailsRequest(config, asin) : searchRequest(config, query as string);

  let res: Response;
  try {
    res = await fetch(target, { headers });
  } catch (e) {
    return json({ error: `Não consegui falar com o provedor de dados: ${e instanceof Error ? e.message : "erro"}` }, 502);
  }

  const text = await res.text();
  if (!res.ok) {
    // 401/403 = chave errada ou sem assinatura no plano; 429 = cota estourada.
    // Dizer qual é evita a caça ao erro no painel do RapidAPI.
    const hint =
      res.status === 401 || res.status === 403
        ? " — confira a chave e se a sua assinatura cobre esta API no RapidAPI."
        : res.status === 429
          ? " — cota do plano esgotada."
          : "";
    return json({ error: `O provedor respondeu ${res.status}${hint}` }, 502);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return json({ error: "O provedor não devolveu JSON." }, 502);
  }

  if (asin) {
    const details = parseProductDetails(payload);
    if (!details) return json({ error: "Produto não encontrado ou resposta em formato inesperado." }, 404);
    return json({ product: details });
  }

  return json({ products: parseSearchResults(payload).slice(0, 12) });
};
