// Inteligência Viral — briefing e roteiro. Rota: /api/viral-intelligence-script
//
//   POST { opportunityId } → gera o roteiro no idioma do público e o GUARDA
//
// Antes o roteiro sumia ao recarregar, e reabrir pelo histórico pagava de novo.

import { chaveGuardada } from "../../cf-shared/chavesDaConta";
import { resolveServerModel } from "../../cf-shared/aiModels";
import type { KVNamespace } from "../../cf-shared/kvStore";
import { generateServerText } from "../../cf-shared/serverAi";
import { gerarRoteiro } from "../../cf-shared/viralServico";
import { abrirViral } from "./viral-intelligence";
import type { AcessoEnv } from "../../cf-shared/acesso";

interface Env extends AcessoEnv {
  VIRAL_INTELLIGENCE_ENABLED?: string;
}

const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method !== "POST") return json({ error: "Método não suportado" }, 405);
  const aberto = await abrirViral(request, env);
  if (aberto instanceof Response) return aberto;
  const kv = aberto.kv as unknown as KVNamespace;

  const corpo = (await request.json().catch(() => ({}))) as { opportunityId?: unknown };
  const id = String(corpo.opportunityId || "").trim().slice(0, 80);
  if (!id) return json({ error: "Informe a oportunidade salva." }, 400);

  const openai = await chaveGuardada(kv, "openai");
  const openrouter = await chaveGuardada(kv, "openrouter");
  if (!openai && !openrouter) return json({ error: "Configure sua chave OpenAI ou OpenRouter em Configurações." }, 400);
  // O modelo configurado em Configurações vale aqui também. Antes a rota
  // procurava um campo `model` que nunca existiu, e o ajuste era ignorado.
  const modelo = resolveServerModel(await chaveGuardada(kv, "modelo_servidor"));

  try {
    const resultado = await gerarRoteiro(
      aberto.kv,
      (prompt) => generateServerText({ openai: openai || null, openrouter: openrouter || null, model: modelo.model }, prompt, 2200, "low", "auto"),
      id,
    );
    return json(resultado);
  } catch (erro) {
    const texto = erro instanceof Error ? erro.message : "Não foi possível gerar o roteiro.";
    return json({ error: texto }, texto === "Oportunidade não encontrada." ? 404 : 502);
  }
};
