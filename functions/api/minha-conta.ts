// A conta de quem está usando. Rota: /api/minha-conta   GET | POST (trocar senha)
//
// É desta rota que a tela decide o que mostrar: o aplicativo inteiro, a tela de
// "aguardando liberação", ou a de "plano venceu". Por isso ela responde 200 com
// o veredito mesmo quando o acesso está bloqueado — um 403 aqui deixaria a tela
// sem ter o que explicar.

import { contasHabilitadas, identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { lerUso, limitesDaConta, mesDe } from "../../cf-shared/limitesDoPlano";
import { autenticar, lerConta, salvarConta, semSegredos, trocarSenha } from "../../cf-shared/contas";
import { sessaoDaRequisicao, signSession } from "../../cf-shared/session";
import { normalizarNumero } from "../../cf-shared/whatsappContato";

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
  if (!contasHabilitadas(env)) return json({ contas: false });

  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — entre na sua conta." }, 401);

  if (request.method === "GET") {
    // O uso do mês vai junto. Sem isto, a pessoa só descobre o teto ao ser
    // barrada — e barrar sem mostrar o quanto já foi gasto vira suporte, não
    // venda.
    const limites = limitesDaConta(identidade.conta?.plano);
    const uso = await lerUso(kvDoPedido(env, identidade));
    return json({ contas: true, ...identidade, limites, uso, mes: mesDe() });
  }

  if (request.method === "POST") {
    if (!identidade.conta || !env.PMIA_KV) {
      // A sessão do dono por APP_PASSWORD não tem senha de conta para trocar:
      // a dele é a variável de ambiente.
      return json({ error: "Esta sessão não tem senha de conta para trocar." }, 400);
    }
    let corpo: {
      senhaAtual?: string;
      senhaNova?: string;
      revogarSessoes?: boolean;
      acao?: string;
      whatsapp?: string;
      aceitaWhatsapp?: boolean;
    };
    try {
      corpo = await request.json();
    } catch {
      return json({ error: "JSON inválido" }, 400);
    }

    // O WhatsApp e o aceite de mensagens: só a sessão basta (não é credencial).
    if (corpo.acao === "whatsapp") {
      const atual = await lerConta(env.PMIA_KV, identidade.conta.id);
      if (!atual) return json({ error: "Conta não encontrada." }, 404);
      let whatsapp = "";
      if (String(corpo.whatsapp || "").trim()) {
        try {
          whatsapp = normalizarNumero(String(corpo.whatsapp));
        } catch (erro) {
          return json({ error: erro instanceof Error ? erro.message : "WhatsApp inválido." }, 400);
        }
      }
      const aceita = Boolean(whatsapp) && corpo.aceitaWhatsapp === true;
      const atualizada = {
        ...atual,
        whatsapp: whatsapp || undefined,
        whatsappOptIn: aceita,
        // A data do aceite só muda quando o aceite NASCE: prova de quando foi dado.
        whatsappOptInEm: aceita ? (atual.whatsappOptIn && atual.whatsappOptInEm) || Math.floor(Date.now() / 1000) : undefined,
      };
      await salvarConta(env.PMIA_KV, atualizada);
      return json({ ok: true, conta: semSegredos(atualizada) });
    }

    // A senha atual é exigida mesmo já havendo sessão: um token roubado não
    // pode virar troca de senha, que é como se perde a conta de vez.
    const conferida = await autenticar(env.PMIA_KV, identidade.conta.email, String(corpo.senhaAtual || ""));
    if (!conferida) return json({ error: "Senha atual incorreta." }, 401);

    const atual = await lerConta(env.PMIA_KV, identidade.conta.id);
    if (!atual) return json({ error: "Conta não encontrada." }, 404);

    // Derruba sessões emitidas antes desta sessão (ou todas as anteriores se
    // revogarSessoes=true), mantendo a sessão atual funcional e devolvendo um
    // token recém-assinado.
    const sessaoAtual = await sessaoDaRequisicao(request, env);
    const agoraS = Math.floor(Date.now() / 1000);
    const corte = corpo.revogarSessoes
      ? agoraS
      : typeof sessaoAtual?.iat === "number"
        ? sessaoAtual.iat
        : agoraS;

    const resultado = await trocarSenha(env.PMIA_KV, atual, String(corpo.senhaNova || ""), {
      senhaTrocadaEm: corte,
    });
    if (!resultado.ok) return json({ error: resultado.erro }, 400);
    const novoToken = env.APP_PASSWORD ? await signSession(env.APP_PASSWORD, undefined, atual.id) : undefined;
    return json({ ok: true, conta: semSegredos(resultado.conta), ...(novoToken ? { token: novoToken } : {}) });
  }

  return json({ error: "Use GET ou POST" }, 405);
};
