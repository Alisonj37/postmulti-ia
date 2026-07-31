// Erros do Graph do Meta, traduzidos para o que fazer a respeito.
//
// Fica num módulo próprio porque tanto a leitura de métricas quanto a
// publicação esbarram nos mesmos erros — e o pior deles, o token expirado,
// aparecia como "Invalid OAuth 2.0 Access Token" sem dizer de qual página era
// nem onde resolver.

/** Erro do Graph com o código preservado — é ele que separa token de permissão. */
export class GraphError extends Error {
  constructor(message: string, readonly code: number) {
    super(message);
    this.name = "GraphError";
  }
}

/** Token expirado/inválido: o caso em que o usuário precisa reconectar a conta. */
export function isTokenError(e: unknown): boolean {
  const code = e instanceof GraphError ? e.code : 0;
  const raw = e instanceof Error ? e.message : "";
  return code === 190 || /invalid oauth|access token (is )?(invalid|expired)|session has expired/i.test(raw);
}

/** Traduz o erro para uma instrução, quando dá para saber o que fazer. */
export function explainGraphError(e: unknown, label: string): string {
  const raw = e instanceof Error ? e.message : "erro";
  const code = e instanceof GraphError ? e.code : 0;
  if (isTokenError(e)) {
    return `Token da página "${label}" expirou. Reconecte-a em Meta Business Direto para voltar a publicar e a ler métricas.`;
  }
  if (code === 10 || code === 200 || /permission/i.test(raw)) {
    return `Permissão faltando para "${label}": ${raw}`;
  }
  return raw;
}
