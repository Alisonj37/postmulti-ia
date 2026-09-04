// Estado da licença desta instalação. Rota: /api/licenca   GET, POST
//
// GET responde o que a tela precisa mostrar e, se já passou do intervalo, fala
// com a central de passagem. Isso dispensa agendador: o aplicativo é aberto
// todo dia, e é a própria abertura que renova a autorização.
//
// POST força o contato agora — é o que o suporte pede ao cliente quando acabou
// de renovar e ele não quer esperar o próximo ciclo.
//
// A rota exige sessão. O estado da licença diz o nome do cliente e o plano; não
// é informação para a internet, mesmo sendo pouca coisa.

import { type KVNamespace } from "../../cf-shared/kvStore";
import {
  avaliar,
  fazerCheckin,
  horaDeFalarComACentral,
  lerEstado,
  lerLicenca,
  licencaExigida,
  type LicencaEnv,
} from "../../cf-shared/licenca";
import { requireSession, SEM_SENHA_CONFIGURADA } from "../../cf-shared/session";

interface Env extends LicencaEnv {
  APP_PASSWORD?: string;
  PMIA_KV?: KVNamespace;
  CF_PAGES_COMMIT_SHA?: string;
}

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

  if (!(await requireSession(request, env))) {
    return json({ error: env.APP_PASSWORD ? "não autorizado" : SEM_SENHA_CONFIGURADA }, 401);
  }

  // A instalação do dono não roda sob licença, e responder isto claramente é o
  // que impede a tela de inventar aviso onde não há regime nenhum.
  if (!licencaExigida(env)) return json({ exigida: false });

  const licenca = await lerLicenca(env);
  const agoraS = Math.floor(Date.now() / 1000);
  let guardado = await lerEstado(env.PMIA_KV);

  const forcado = request.method === "POST";
  let erroDoContato: string | undefined;
  if (licenca && (forcado || horaDeFalarComACentral(guardado, agoraS))) {
    const resultado = await fazerCheckin(env, env.PMIA_KV, licenca, { versao: env.CF_PAGES_COMMIT_SHA });
    if (resultado.falou && resultado.estado) guardado = resultado.estado;
    else erroDoContato = resultado.erro;
  }

  const veredito = avaliar(licenca, guardado, agoraS);
  return json({
    exigida: true,
    ...veredito,
    cliente: licenca?.cli,
    instalacao: licenca?.ins,
    plano: licenca?.plano,
    venceEm: licenca?.exp,
    ultimoContato: guardado?.verificadoEm,
    // O erro do contato NÃO derruba a resposta: a instalação segue liberada
    // pela carência, e quem lê a tela precisa saber que a central não respondeu.
    ...(erroDoContato ? { avisoDoContato: erroDoContato } : {}),
  });
};
