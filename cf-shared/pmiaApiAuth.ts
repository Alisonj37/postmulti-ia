import { avaliarConta, lerConta, semSegredos, type ContaPublica } from "./contas";
import { registroDaApiKey, type RegistroDaApiKey } from "./pmiaApiKey";
import { type AcessoEnv } from "./acesso";

export interface IdentidadeDaApi {
  conta: ContaPublica;
  apiKey: RegistroDaApiKey;
}

export interface ApiAuthEnv extends AcessoEnv {}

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
