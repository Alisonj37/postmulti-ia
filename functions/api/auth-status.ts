// Tells the frontend whether a login is required (i.e. APP_PASSWORD is set)
// and, if a session token is sent, whether it is currently valid.
// Route: /api/auth-status

import { contasHabilitadas, type AcessoEnv } from "../../cf-shared/acesso";
import { loginRequired, requireSession, SEM_SENHA_CONFIGURADA } from "../../cf-shared/session";

type Env = AcessoEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  // ESTA ROTA CONTINUA PÚBLICA DE PROPÓSITO: é ela que a tela de login consulta
  // antes de existir sessão. Ela não revela nada — só diz se há senha
  // configurada e se o token enviado vale.
  const configured = loginRequired(env);
  const authed = await requireSession(request, env);
  return new Response(
    JSON.stringify({
      // `required` fica por compatibilidade com o front que já existe.
      required: configured,
      // A tela de login precisa saber ANTES de existir sessão se pede e-mail de
      // conta ou a senha do dono. É a única coisa que ela não conseguiria
      // descobrir sozinha.
      contas: contasHabilitadas(env),
      configured,
      authed,
      // Sem senha o aplicativo não abre. Dizer isso aqui evita o pior cenário
      // de suporte: a tela recusando tudo sem explicar o porquê.
      ...(configured ? {} : { setupNeeded: true, setupMessage: SEM_SENHA_CONFIGURADA }),
    }),
    { headers: { ...cors, "Content-Type": "application/json" } },
  );
};
