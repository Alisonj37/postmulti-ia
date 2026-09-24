// "Esqueci minha senha". Rota: /api/esqueci-senha   POST { email }
//
// A resposta é SEMPRE a mesma, exista a conta ou não: dizer "este e-mail não
// tem conta" entregaria de graça a lista de quem é cliente. Pelo mesmo motivo o
// envio corre depois da resposta (`waitUntil`) — o tempo de resposta não pode
// denunciar quem existe.
//
// Dois freios: por IP (quem varre e-mails) e por e-mail (quem quer lotar a
// caixa de alguém de links).

import { contasHabilitadas, type AcessoEnv } from "../../cf-shared/acesso";
import { emailValido, lerContaPorEmail, normalizarEmail } from "../../cf-shared/contas";
import { enviarEmail, type EmailEnv } from "../../cf-shared/email";
import { emailDeRedefinicaoDeSenha } from "../../cf-shared/emailsDoCliente";
import { clientIp, isRateLimited, recordFailedAttempt } from "../../cf-shared/rateLimit";
import { criarPedido, podePedir, VALIDADE_DO_LINK_S } from "../../cf-shared/redefinicaoDeSenha";

type Env = AcessoEnv & EmailEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

export const RESPOSTA_GENERICA =
  "Se este e-mail tiver conta, o link para criar uma nova senha chega em alguns minutos. Confira também o spam.";

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const onRequest = async (context: { request: Request; env: Env; waitUntil?: (p: Promise<unknown>) => void }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (request.method !== "POST") return json({ error: "Use POST" }, 405);
  if (!contasHabilitadas(env) || !env.PMIA_KV) return json({ error: "Esta instalação não usa contas." }, 404);

  // Sem e-mail configurado não há como mandar o link. Dizer isso é melhor do
  // que "confira sua caixa" para um e-mail que nunca vai chegar.
  if (!(env.RESEND_API_KEY || "").trim() || !(env.EMAIL_REMETENTE || "").trim()) {
    return json({ error: "A redefinição por e-mail não está ativa nesta instalação. Fale com o suporte para trocar a senha.", semEmail: true }, 503);
  }

  // Todo pedido conta, não só os "errados": aqui não existe pedido certo que
  // um robô não pudesse repetir.
  const trava = `esqueci:${clientIp(request)}`;
  if (await isRateLimited(env.PMIA_KV, trava)) {
    return json({ error: "Muitos pedidos seguidos. Aguarde alguns minutos e tente de novo." }, 429);
  }
  await recordFailedAttempt(env.PMIA_KV, trava);

  let corpo: { email?: string };
  try {
    corpo = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }
  const email = normalizarEmail(String(corpo.email || ""));
  if (!emailValido(email)) return json({ error: "Digite um e-mail válido." }, 400);

  const kv = env.PMIA_KV;
  const origem = ((env.APP_URL || "").trim() || new URL(request.url).origin).replace(/\/+$/, "");
  const trabalho = (async () => {
    const conta = await lerContaPorEmail(kv, email);
    if (!conta) return;
    if (!(await podePedir(kv, email))) return;
    const token = await criarPedido(kv, conta.id);
    const mensagem = emailDeRedefinicaoDeSenha({
      nome: conta.nome || "cliente",
      link: `${origem}/redefinir-senha?token=${encodeURIComponent(token)}`,
      minutos: Math.round(VALIDADE_DO_LINK_S / 60),
    });
    const envio = await enviarEmail(env, { ...mensagem, para: conta.email });
    if (!envio.enviado && "motivo" in envio) console.warn("esqueci-senha: e-mail não saiu", envio.motivo);
  })().catch((erro) => console.warn("esqueci-senha: falhou", erro instanceof Error ? erro.message : erro));

  if (context.waitUntil) context.waitUntil(trabalho);
  else await trabalho;

  return json({ ok: true, mensagem: RESPOSTA_GENERICA });
};
