// O painel do dono. Rota: /api/admin/contas   GET (lista) | POST (ação)
//
// É o controle que o dono pediu, e é só isto: ver quem se cadastrou, liberar
// quem pagou, renovar, suspender. Nenhuma ação aqui mexe no conteúdo do
// cliente — o painel governa o ACESSO, não o trabalho de ninguém.
//
// Ações do POST:
//   { acao: "liberar",   contaId, dias, plano?, observacao? }
//   { acao: "suspender", contaId, observacao? }
//   { acao: "reativar",  contaId }
//   { acao: "zerarUso",  contaId? }   — sem contaId, zera o da instalação

import { contasHabilitadas, identificar, type AcessoEnv } from "../../../cf-shared/acesso";
import { kvDaConta } from "../../../cf-shared/kvDaConta";
import { mesDe, zerarUso } from "../../../cf-shared/limitesDoPlano";
import {
  avaliarConta,
  lerConta,
  liberarConta,
  listarContas,
  reativarConta,
  semSegredos,
  suspenderConta,
} from "../../../cf-shared/contas";

type Env = AcessoEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!contasHabilitadas(env)) return json({ error: "Esta instalação não usa contas." }, 404);

  const identidade = await identificar(request, env);
  // A mesma resposta para "não entrou" e "entrou mas não é dono": a existência
  // do painel não é informação que um cliente precise confirmar.
  if (!identidade || !identidade.dono) return json({ error: "Não autorizado." }, 401);
  if (!env.PMIA_KV) return json({ error: "Armazenamento (KV) não configurado no Cloudflare." }, 503);

  if (request.method === "GET") {
    const contas = await listarContas(env.PMIA_KV);
    const agora = Math.floor(Date.now() / 1000);
    return json({
      total: contas.length,
      // O veredito vai junto para o painel não ter de repetir a regra de
      // vencimento — que é calculada, e erraria se fosse recalculada na tela.
      contas: contas.map((conta) => ({ ...conta, veredito: avaliarConta(conta, agora) })),
    });
  }

  if (request.method !== "POST") return json({ error: "Use GET ou POST" }, 405);

  let corpo: { acao?: string; contaId?: string; dias?: number; plano?: string; observacao?: string; mes?: string };
  try {
    corpo = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  // ZERAR O USO É A ÚNICA AÇÃO QUE DISPENSA CONTA, e por isso vem antes de
  // `lerConta`. Sem `contaId` ela zera o contador da INSTALAÇÃO — o KV global,
  // que é onde cai quem chama pelo token mestre do MCP. As outras ações mexem
  // no cadastro de alguém e não teriam sentido sem esse alguém.
  if (corpo.acao === "zerarUso") {
    const mes = String(corpo.mes || mesDe());
    const contaId = String(corpo.contaId || "");
    if (contaId) {
      const conta = await lerConta(env.PMIA_KV, contaId);
      if (!conta) return json({ error: "Conta não encontrada." }, 404);
    }
    const kv = contaId ? kvDaConta(env.PMIA_KV, contaId) : env.PMIA_KV;
    const uso = await zerarUso(kv, mes);
    return json({ ok: true, mes, contaId: contaId || null, uso });
  }

  const conta = await lerConta(env.PMIA_KV, String(corpo.contaId || ""));
  if (!conta) return json({ error: "Conta não encontrada." }, 404);

  switch (corpo.acao) {
    case "liberar": {
      const dias = Number(corpo.dias);
      if (!Number.isFinite(dias) || dias < 1) return json({ error: "Informe por quantos dias liberar." }, 400);
      const atualizada = await liberarConta(env.PMIA_KV, conta, {
        dias,
        plano: corpo.plano,
        observacao: corpo.observacao,
      });
      return json({ ok: true, conta: semSegredos(atualizada), veredito: avaliarConta(atualizada) });
    }
    case "suspender": {
      const atualizada = await suspenderConta(env.PMIA_KV, conta, corpo.observacao);
      return json({ ok: true, conta: semSegredos(atualizada), veredito: avaliarConta(atualizada) });
    }
    case "reativar": {
      const atualizada = await reativarConta(env.PMIA_KV, conta);
      return json({ ok: true, conta: semSegredos(atualizada), veredito: avaliarConta(atualizada) });
    }
    default:
      return json({ error: 'Ação inválida. Use "liberar", "suspender", "reativar" ou "zerarUso".' }, 400);
  }
};
