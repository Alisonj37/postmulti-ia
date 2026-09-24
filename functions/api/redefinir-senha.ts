// Criar a senha nova pelo link. Rota: /api/redefinir-senha   POST { token, senha }
//
// O token vale uma vez: é gasto ANTES de trocar a senha, então dois cliques no
// mesmo link não fazem duas trocas. Se a senha nova for curta demais o token já
// foi gasto — por isso a tela confere o tamanho antes de mandar.
//
// Depois da troca, toda sessão aberta antes cai (`senhaTrocadaEm`): quem pede o
// link muitas vezes está tirando o acesso de alguém.

import { contasHabilitadas, type AcessoEnv } from "../../cf-shared/acesso";
import { lerConta, salvarConta, TAMANHO_MINIMO_DA_SENHA, trocarSenha } from "../../cf-shared/contas";
import { clientIp, isRateLimited, recordFailedAttempt, clearAttempts } from "../../cf-shared/rateLimit";
import { consumirPedido } from "../../cf-shared/redefinicaoDeSenha";

type Env = AcessoEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const LINK_INVALIDO = "Este link não vale mais — ele expira em 1 hora e funciona uma vez só. Peça um novo em \"Esqueci minha senha\".";

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);
  if (!contasHabilitadas(env) || !env.PMIA_KV) return json({ error: "Esta instalação não usa contas." }, 404);

  const trava = `redefinir:${clientIp(request)}`;
  if (await isRateLimited(env.PMIA_KV, trava)) {
    return json({ error: "Muitas tentativas. Aguarde alguns minutos." }, 429);
  }

  let corpo: { token?: string; senha?: string };
  try {
    corpo = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  const senha = String(corpo.senha || "");
  // Confere antes de gastar o token: senha curta não pode queimar o link.
  if (senha.length < TAMANHO_MINIMO_DA_SENHA) {
    return json({ error: `A senha precisa de pelo menos ${TAMANHO_MINIMO_DA_SENHA} caracteres.` }, 400);
  }

  const contaId = await consumirPedido(env.PMIA_KV, String(corpo.token || ""));
  if (!contaId) {
    await recordFailedAttempt(env.PMIA_KV, trava);
    return json({ error: LINK_INVALIDO }, 400);
  }
  const conta = await lerConta(env.PMIA_KV, contaId);
  if (!conta) return json({ error: LINK_INVALIDO }, 400);

  const resultado = await trocarSenha(env.PMIA_KV, conta, senha);
  if (!resultado.ok) return json({ error: resultado.erro }, 400);
  await salvarConta(env.PMIA_KV, { ...resultado.conta, senhaTrocadaEm: Math.floor(Date.now() / 1000) });
  await clearAttempts(env.PMIA_KV, trava);

  return json({ ok: true, email: conta.email });
};
