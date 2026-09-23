// Os posts que já estão na fila da Zernio, para a grade da Agenda da Semana.

/** Um post que já está agendado na Zernio: só aparece na grade, não se edita aqui. */
export interface JaAgendado {
  id: string;
  channel: string;
  at: string;
  text: string;
}

/** Os posts da Zernio que caem nesta semana e ainda vão sair (ou já saíram nela). */
export function postsAgendadosDaZernio(dados: unknown, inicio: Date, fim: Date): JaAgendado[] {
  const lista = (Array.isArray(dados)
    ? dados
    : ((dados as { posts?: unknown[]; data?: unknown[] } | null)?.posts ||
        (dados as { data?: unknown[] } | null)?.data ||
        [])) as Record<string, unknown>[];
  const saida: JaAgendado[] = [];
  for (const p of lista) {
    const quando = String(p.scheduledFor || p.publishedAt || "");
    const ms = Date.parse(quando);
    if (!quando || Number.isNaN(ms) || ms < inicio.getTime() || ms >= fim.getTime()) continue;
    const status = String(p.status || "").toLowerCase();
    if (status.includes("fail") || status.includes("draft")) continue;
    const redes = Array.isArray(p.platforms) && p.platforms.length
      ? (p.platforms as { platform?: string }[]).map((x) => String(x.platform || ""))
      : [String(p.platform || "")];
    for (const rede of redes) {
      saida.push({
        id: `${String(p._id || p.id || "")}-${rede}`,
        channel: rede === "twitter" ? "x" : rede,
        at: new Date(ms).toISOString(),
        text: String(p.content || ""),
      });
    }
  }
  return saida.sort((a, b) => a.at.localeCompare(b.at));
}

