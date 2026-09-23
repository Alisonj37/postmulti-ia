// Os posts que já estão na fila da Zernio, para a grade da Agenda da Semana.

/** Um post que já está agendado na Zernio: só aparece na grade, não se edita aqui. */
export interface JaAgendado {
  id: string;
  channel: string;
  at: string;
  text: string;
}

/** "scheduled"/"pending"/"queued": ainda na fila. Publicado, com falha ou rascunho: não. */
export function aindaAgendado(status: string): boolean {
  const s = status.toLowerCase();
  return /schedul|pending|queue|agend/.test(s) && !/publish|fail|error|draft|cancel/.test(s);
}

/** Os posts da Zernio que caem nesta semana e ainda estão na fila para sair. */
export function postsAgendadosDaZernio(dados: unknown, inicio: Date, fim: Date): JaAgendado[] {
  const lista = (Array.isArray(dados)
    ? dados
    : ((dados as { posts?: unknown[]; data?: unknown[] } | null)?.posts ||
        (dados as { data?: unknown[] } | null)?.data ||
        [])) as Record<string, unknown>[];
  const saida: JaAgendado[] = [];
  for (const p of lista) {
    const quando = String(p.scheduledFor || "");
    const ms = Date.parse(quando);
    if (!quando || Number.isNaN(ms) || ms < inicio.getTime() || ms >= fim.getTime()) continue;
    // SÓ O QUE AINDA VAI SAIR. A Zernio devolve publicados, com falha e
    // rascunhos na mesma lista; a grade mostrava post já publicado como se
    // estivesse agendado. O status de cada rede vence o do post (um post pode
    // ter saído no Instagram e ainda estar na fila do TikTok).
    const statusDoPost = String(p.status || "");
    const entradas = Array.isArray(p.platforms) && p.platforms.length
      ? (p.platforms as { platform?: string; status?: string }[]).map((x) => ({
          rede: String(x.platform || ""),
          status: String(x.status || statusDoPost),
        }))
      : [{ rede: String(p.platform || ""), status: statusDoPost }];
    for (const { rede, status } of entradas) {
      if (!aindaAgendado(status)) continue;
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

