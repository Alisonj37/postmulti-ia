// Cadastro de cliente. Rota: /api/cadastrar   POST { email, senha, nome }
//
// A conta nasce AGUARDANDO. Quem se cadastra recebe uma sessão e entra — mas
// não usa nada até o dono liberar. Devolver a sessão já aqui é de propósito: a
// pessoa cai direto na tela que explica o que está faltando, em vez de num
// login que ela acabou de criar e ainda não sabe se funcionou.

import { contasHabilitadas, type AcessoEnv } from "../../cf-shared/acesso";
import { avaliarConta, criarConta, semSegredos } from "../../cf-shared/contas";
import { clientIp, isRateLimited, recordFailedAttempt, MAX_ATTEMPTS } from "../../cf-shared/rateLimit";
import { signSession, SEM_SENHA_CONFIGURADA } from "../../cf-shared/session";

type Env = AcessoEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

const SESSAO_S = 60 * 60 * 24 * 30;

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
  if (!contasHabilitadas(env)) return json({ error: "Cadastro não está aberto nesta instalação." }, 404);
  if (!env.APP_PASSWORD) return json({ error: SEM_SENHA_CONFIGURADA }, 503);

  // Sem isto, um script abre mil contas numa tarde. O limite é por IP e conta
  // TODA tentativa, não só as que falham — criar conta é a ação a limitar.
  const trava = `cadastro:${clientIp(request)}`;
  if (await isRateLimited(env.PMIA_KV, trava)) {
    return json({ error: `Muitas contas criadas deste endereço (limite: ${MAX_ATTEMPTS}). Tente mais tarde.` }, 429);
  }

  let corpo: { email?: string; senha?: string; nome?: string };
  try {
    corpo = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  await recordFailedAttempt(env.PMIA_KV, trava);

  const resultado = await criarConta(env.PMIA_KV, {
    email: String(corpo.email || ""),
    senha: String(corpo.senha || ""),
    nome: String(corpo.nome || ""),
  });
  if (!resultado.ok) return json({ error: resultado.erro }, 400);

  const token = await signSession(env.APP_PASSWORD, SESSAO_S, resultado.conta.id);
  return json({
    ok: true,
    token,
    expiresIn: SESSAO_S,
    conta: semSegredos(resultado.conta),
    veredito: avaliarConta(resultado.conta),
  });
};
