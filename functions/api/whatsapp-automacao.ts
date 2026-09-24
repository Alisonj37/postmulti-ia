// Configuração da automação de WhatsApp (API oficial). Rota: /api/whatsapp-automacao
//
//   GET  → só o dono: a configuração, o que falta nas variáveis de ambiente
//          (nomes, nunca valores) e a URL do webhook para colar na Meta.
//   POST → só o dono: { config } grava; { acao: "teste" } manda um aviso de
//          teste para o número do dono, para conferir modelo e credenciais.

import { identificar, type AcessoEnv } from "../../cf-shared/acesso";
import { normalizarNumero } from "../../cf-shared/whatsappContato";
import { enviarTemplate, faltaParaEnviar, faltaParaReceber, numeroValido, type WhatsappApiEnv } from "../../cf-shared/whatsappApi";
import { CHAVE_WHATSAPP_AUTOMACAO, lerAutomacao, validarAutomacao } from "../../cf-shared/whatsappAutomacao";
import { baseDoAtendente } from "../../cf-shared/baseDoAtendente";

type Env = AcessoEnv & WhatsappApiEnv;

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  const identidade = await identificar(request, env);
  // A mesma resposta para "não entrou" e "não é dono", como no painel de clientes.
  if (!identidade?.dono) return json({ error: "Não autorizado." }, 401);
  if (!env.PMIA_KV) return json({ error: "Armazenamento (KV) não configurado no Cloudflare." }, 503);

  if (request.method === "GET") {
    return json({
      config: await lerAutomacao(env.PMIA_KV),
      credenciais: { faltaParaEnviar: faltaParaEnviar(env), faltaParaReceber: faltaParaReceber(env) },
      webhookUrl: `${new URL(request.url).origin}/api/whatsapp-webhook`,
      // O que o atendente sabe, para o dono conferir antes de ligar.
      base: baseDoAtendente(new URL(request.url).origin),
    });
  }

  if (request.method === "POST") {
    const corpo = (await request.json().catch(() => ({}))) as { acao?: string; config?: unknown };

    if (corpo.acao === "teste") {
      const config = await lerAutomacao(env.PMIA_KV);
      const falta = faltaParaEnviar(env);
      if (falta.length) return json({ error: `Faltam variáveis no Cloudflare: ${falta.join(", ")}.` }, 400);
      if (!numeroValido(config.donoNumero) || !config.avisosDono.template) {
        return json({ error: "Salve antes o seu número e o nome do modelo de aviso." }, 400);
      }
      const envio = await enviarTemplate(env, config.donoNumero, config.avisosDono.template, config.idioma,
        ["Teste do PostMulti IA: se esta mensagem chegou, os avisos pelo WhatsApp estão funcionando."]);
      if ("motivo" in envio) return json({ error: `A Meta recusou: ${envio.detalhe || envio.motivo}` }, 502);
      return json({ ok: true, id: envio.id });
    }

    try {
      const config = validarAutomacao(corpo.config, normalizarNumero);
      await env.PMIA_KV.put(CHAVE_WHATSAPP_AUTOMACAO, JSON.stringify(config));
      return json({ config });
    } catch (erro) {
      return json({ error: erro instanceof Error ? erro.message : "Dados inválidos." }, 400);
    }
  }

  return json({ error: "Método não suportado." }, 405);
};
