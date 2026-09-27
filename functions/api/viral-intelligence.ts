// Inteligência Viral — histórico e avaliação manual. Rota: /api/viral-intelligence
//
//   GET                         → os pedidos mais recentes da conta
//   POST  { topic, niche, … }   → avaliação com as notas da pessoa (sem IA, sem gasto)
//   PATCH { id, signals }       → refaz a conta com notas ajustadas
//
// A pesquisa com IA mora em /api/viral-intelligence-pesquisa, que conta no
// limite do plano. Esta rota não gasta nada, então não conta.
//
// As regras estão em cf-shared/viralServico.ts, as mesmas do assistente.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import {
  analisarManual,
  guardarRegistro,
  lerPedido,
  lerRegistro,
  lerSinais,
  listarRegistros,
  recalcular,
  viralLigada,
  type KvDoViral,
} from "../../cf-shared/viralServico";

export type { ViralOpportunityRecord } from "../../cf-shared/viralServico";

interface Env extends AcessoEnv {
  /** Ligada por padrão; "false" desliga na hora, sem mexer no app. */
  VIRAL_INTELLIGENCE_ENABLED?: string;
}

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** A porta comum das três rotas: chave de ligar, login, conta liberada e KV. */
export async function abrirViral(
  request: Request,
  env: Env,
): Promise<{ kv: KvDoViral; identidade: NonNullable<Awaited<ReturnType<typeof identificar>>> } | Response> {
  if (!viralLigada(env.VIRAL_INTELLIGENCE_ENABLED)) {
    return json({ error: "A Inteligência Viral está desligada no momento." }, 503);
  }
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);
  if (!identidade.veredito.liberado) return json({ error: identidade.veredito.texto }, 403);
  const kv = kvDoPedido(env, identidade);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare." }, 503);
  return { kv: kv as unknown as KvDoViral, identidade };
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (!["GET", "POST", "PATCH"].includes(request.method)) return json({ error: "Método não suportado" }, 405);
  const aberto = await abrirViral(request, env);
  if (aberto instanceof Response) return aberto;
  const { kv } = aberto;

  if (request.method === "GET") return json({ opportunities: await listarRegistros(kv) });

  const corpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  if (request.method === "PATCH") {
    const registro = await lerRegistro(kv, String(corpo.id || ""));
    if (!registro) return json({ error: "Oportunidade não encontrada." }, 404);
    // Notas novas mudam a nota final: o roteiro antigo deixa de valer.
    const refeito = { ...recalcular(registro, lerSinais(corpo.signals)), brief: undefined };
    await guardarRegistro(kv, refeito, false);
    return json({ record: refeito });
  }

  const pedido = lerPedido(corpo);
  if (typeof pedido === "string") return json({ error: pedido }, 400);
  const registro = analisarManual({ novoId: () => crypto.randomUUID(), agora: () => Date.now() }, pedido);
  await guardarRegistro(kv, registro, true);
  return json({ record: registro }, 201);
};
