import { avaliarConta, ehDono, lerConta, semSegredos, type ContaPublica } from "./contas";
import { registroDaApiKey, type RegistroDaApiKey } from "./pmiaApiKey";
import { type AcessoEnv } from "./acesso";
import { planoEfetivo, podeUsar } from "./recursosDoPlano";

export interface IdentidadeDaApi {
  conta: ContaPublica;
  apiKey: RegistroDaApiKey;
}

/** O mesmo ambiente das rotas com sessão: a API lê conta, plano e dono do mesmo KV. */
export type ApiAuthEnv = AcessoEnv;

function bearer(request: Request): string {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || "";
}

export async function autenticarApi(
  request: Request,
  env: ApiAuthEnv,
  scopeObrigatorio?: string,
): Promise<{ identidade?: IdentidadeDaApi; resposta?: Response }> {
  const token = bearer(request);
  if (!token) {
    return { resposta: json({ error: "unauthorized", message: "Envie Authorization: Bearer <PMIA_API_KEY>." }, 401) };
  }

  const registro = await registroDaApiKey(env.PMIA_KV, token);
  if (!registro) {
    return { resposta: json({ error: "invalid_api_key", message: "PMIA API key inválida ou revogada." }, 401) };
  }

  const conta = await lerConta(env.PMIA_KV, registro.contaId);
  if (!conta) {
    return { resposta: json({ error: "invalid_tenant", message: "A conta vinculada a esta chave não existe." }, 401) };
  }

  const veredito = avaliarConta(conta);
  if (!veredito.liberado) {
    return {
      resposta: json(
        { error: "account_blocked", reason: veredito.motivo, message: veredito.texto },
        403,
      ),
    };
  }

  // A API DO POSTMULTI IA É DO PLANO AGENCY.
  //
  // Conferir aqui, e não só na porta que emite a chave, porque a chave
  // sobrevive à mudança de plano: quem assinou o Agency, gerou a chave e
  // depois caiu para o Pro continuaria entrando com ela para sempre.
  //
  // O plano sai de `planoEfetivo` — a mesma função que a tela, as rotas e o
  // MCP usam. Ler `conta.plano` direto aqui repetiria o erro que já barrou o
  // dono no próprio produto duas vezes.
  const plano = planoEfetivo({
    conta: { plano: conta.plano },
    dono: ehDono(conta, env),
    donoConfigurado: Boolean((env.PMIA_DONO_EMAIL || "").trim()),
  });
  if (!podeUsar(plano, "apiPropria")) {
    return {
      resposta: json(
        {
          error: "plan_required",
          required_plan: "agency",
          message: "A API do PostMulti IA faz parte do plano Agency.",
        },
        403,
      ),
    };
  }

  if (scopeObrigatorio && !registro.scopes.includes(scopeObrigatorio)) {
    return {
      resposta: json(
        { error: "insufficient_scope", required_scope: scopeObrigatorio },
        403,
      ),
    };
  }

  return { identidade: { conta: semSegredos(conta), apiKey: registro } };
}

export function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
