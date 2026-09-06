import { autenticarApi, json, type ApiAuthEnv } from "../../../cf-shared/pmiaApiAuth";

type Env = ApiAuthEnv;

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;

  if (request.method !== "GET") {
    return json({ error: "method_not_allowed", message: "Use GET." }, 405);
  }

  const auth = await autenticarApi(request, env, "account:read");
  if (auth.resposta) return auth.resposta;

  const { conta, apiKey } = auth.identidade!;
  return json({
    data: {
      tenant: {
        id: conta.id,
        email: conta.email,
        nome: conta.nome,
        plano: conta.plano ?? null,
        expiraEm: conta.expiraEm ?? null,
      },
      apiKey: {
        prefixo: apiKey.prefixo,
        criadoEm: apiKey.criadoEm,
        scopes: apiKey.scopes,
      },
    },
  });
};
