// Webhook da API oficial do WhatsApp. Rota: /api/whatsapp-webhook
//
//   GET  → verificação da Meta (hub.mode / hub.verify_token / hub.challenge).
//   POST → mensagens recebidas; o atendente responde (cf-shared/whatsappAutomacao).
//
// Diferente do webhook do Instagram, aqui a assinatura é OBRIGATÓRIA: sem
// WHATSAPP_APP_SECRET a rota recusa tudo. Cada mensagem aceita pode gastar
// crédito de IA do dono — um POST forjado não pode fazer isso.
//
// A resposta à Meta sai na hora (200); o atendimento continua em segundo
// plano (waitUntil). A Meta reenvia o evento quando demora, e a IA leva
// segundos — a trava por id de mensagem cobre o que ainda assim repetir.

import { type AcessoEnv } from "../../cf-shared/acesso";
import { assinaturaValida, extrairMensagens, faltaParaReceber, type WhatsappApiEnv } from "../../cf-shared/whatsappApi";
import { atenderMensagem } from "../../cf-shared/whatsappAutomacao";

type Env = AcessoEnv & WhatsappApiEnv & { APP_URL?: string };

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const onRequest = async (context: {
  request: Request; env: Env; waitUntil?: (p: Promise<unknown>) => void;
}): Promise<Response> => {
  const { request, env } = context;

  if (request.method === "GET") {
    const url = new URL(request.url);
    const token = url.searchParams.get("hub.verify_token") || "";
    const challenge = url.searchParams.get("hub.challenge");
    const esperado = (env.WHATSAPP_VERIFY_TOKEN || "").trim();
    if (url.searchParams.get("hub.mode") === "subscribe" && esperado && challenge && timingSafeEqual(token, esperado)) {
      return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  if (faltaParaReceber(env).length) return new Response("WhatsApp webhook não configurado", { status: 503 });

  const corpoCru = await request.text();
  if (!(await assinaturaValida(corpoCru, request.headers.get("X-Hub-Signature-256"), env.WHATSAPP_APP_SECRET!.trim()))) {
    return new Response("Invalid signature", { status: 403 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(corpoCru);
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  // O número da empresa é do dono: o KV é o global, como os avisos de pagamento.
  const trabalho = (async () => {
    for (const mensagem of extrairMensagens(payload)) {
      await atenderMensagem(env.PMIA_KV, env, mensagem);
    }
  })().catch((erro) => console.warn("[whatsapp-webhook]", erro));
  if (context.waitUntil) context.waitUntil(trabalho); else await trabalho;

  return new Response("EVENT_RECEIVED", { status: 200 });
};
