// Entrada do cliente. Rota: /api/entrar   POST { email, senha }
//
// Entrar e PODER USAR são coisas diferentes. Quem está aguardando liberação,
// vencido ou suspenso entra do mesmo jeito — e recebe, junto com a sessão, o
// veredito que explica o que está faltando. Recusar a entrada deixaria a pessoa
// sem ter onde ler o motivo, e o suporte viraria adivinhação.

import { contasHabilitadas, type AcessoEnv } from "../../cf-shared/acesso";
import { autenticar, avaliarConta, ehDono, semSegredos } from "../../cf-shared/contas";
import { clientIp, isRateLimited, recordFailedAttempt, clearAttempts, MAX_ATTEMPTS } from "../../cf-shared/rateLimit";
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
  if (!contasHabilitadas(env)) return json({ error: "Esta instalação não usa contas." }, 404);
  if (!env.APP_PASSWORD) return json({ error: SEM_SENHA_CONFIGURADA }, 503);

  const trava = `entrar:${clientIp(request)}`;
  if (await isRateLimited(env.PMIA_KV, trava)) {
    return json({ error: `Muitas tentativas incorretas (limite: ${MAX_ATTEMPTS}). Aguarde alguns minutos.` }, 429);
  }

  let corpo: { email?: string; senha?: string };
  try {
    corpo = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const conta = await autenticar(env.PMIA_KV, String(corpo.email || ""), String(corpo.senha || ""));
  if (!conta) {
    await recordFailedAttempt(env.PMIA_KV, trava);
    // Uma mensagem só para os dois casos: dizer "este e-mail não existe"
    // entregaria de graça a lista de quem é cliente.
    return json({ error: "E-mail ou senha incorretos." }, 401);
  }

  await clearAttempts(env.PMIA_KV, trava);
  const dono = ehDono(conta, env);
  const token = await signSession(env.APP_PASSWORD, SESSAO_S, conta.id);
  return json({
    ok: true,
    token,
    expiresIn: SESSAO_S,
    conta: semSegredos(conta),
    dono,
    veredito: dono ? { liberado: true, motivo: "ativa", texto: "Sessão do dono." } : avaliarConta(conta),
  });
};
