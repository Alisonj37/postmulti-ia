// A lista de artigos publicados que a Agenda da Semana e o Content Studio
// mostram para divulgar.

export interface ArtigoDaLista {
  id: string;
  siteId: string;
  siteLabel?: string;
  title: string;
  url: string;
  status?: string;
  createdAt?: string;
  excerpt?: string;
  imageUrl?: string;
  /** "content-studio" (tela), "mcp" (rotinas/agente) ou "site" (lido direto do WordPress). */
  origem?: string;
}

const chaveDaUrl = (url: string) => url.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();

/**
 * Junta o histórico do app com o que foi lido direto dos sites, sem repetir
 * o mesmo artigo. O registro do histórico vence: ele tem resumo e imagem.
 * Mais recentes primeiro.
 */
export function juntarArtigos(doHistorico: ArtigoDaLista[], doSite: ArtigoDaLista[]): ArtigoDaLista[] {
  const vistos = new Map<string, ArtigoDaLista>();
  for (const a of [...doHistorico, ...doSite]) {
    const chave = chaveDaUrl(a.url);
    if (!chave || vistos.has(chave)) continue;
    vistos.set(chave, a);
  }
  return [...vistos.values()].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}
