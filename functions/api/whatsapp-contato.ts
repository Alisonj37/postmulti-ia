// O número do botão "Falar no WhatsApp". Rota: /api/whatsapp-contato
//
//   GET  → público: a landing page e o checkout precisam dele antes de existir
//          sessão. Só devolve o número quando o botão está ligado.
//   POST → só o dono grava { ativo, numero, mensagem }.

import { identificar, type AcessoEnv } from "../../cf-shared/acesso";
import {
  CHAVE_WHATSAPP_CONTATO,
  WHATSAPP_CONTATO_PADRAO,
  validarContato,
  type WhatsappContato,
} from "../../cf-shared/whatsappContato";

type Env = AcessoEnv;

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function ler(env: Env): Promise<WhatsappContato> {
  const bruto = await env.PMIA_KV?.get(CHAVE_WHATSAPP_CONTATO).catch(() => null);
  if (!bruto) return WHATSAPP_CONTATO_PADRAO;
  try {
    return { ...WHATSAPP_CONTATO_PADRAO, ...(JSON.parse(bruto) as Partial<WhatsappContato>) };
  } catch {
    return WHATSAPP_CONTATO_PADRAO;
  }
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "GET") {
    const contato = await ler(env);
    const identidade = await identificar(request, env).catch(() => null);
    // O dono vê a configuração inteira (para editar); o público, só o botão ligado.
    if (identidade?.dono) return json({ contato });
    if (!contato.ativo || !contato.numero) return json({ contato: { ativo: false } });
    return json({ contato: { ativo: true, numero: contato.numero, mensagem: contato.mensagem } });
  }

  if (request.method === "POST") {
    const identidade = await identificar(request, env);
    if (!identidade?.dono) return json({ error: "Não autorizado." }, 401);
    if (!env.PMIA_KV) return json({ error: "Armazenamento (KV) não configurado no Cloudflare." }, 503);
    let contato: WhatsappContato;
    try {
      contato = validarContato(await request.json().catch(() => ({})));
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Dados inválidos." }, 400);
    }
    await env.PMIA_KV.put(CHAVE_WHATSAPP_CONTATO, JSON.stringify(contato));
    return json({ contato });
  }

  return json({ error: "Método não suportado." }, 405);
};
