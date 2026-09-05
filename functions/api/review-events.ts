// Cliques nos links de afiliado dos artigos publicados.
// Rota: /api/review-events
//   POST  → registra um clique. PÚBLICA por necessidade.
//   GET   → resumo agregado. Exige sessão.
//
// A assimetria é o ponto: o artigo mora no site do usuário, então o evento
// chega de outra origem e sem sessão — não há como exigir login de um
// visitante anônimo. O que protege a rota é ela ser pobre: aceita poucos
// campos curtos (sanitizeEvent descarta o resto), tem limite por IP, e não
// guarda nada que identifique pessoa. Ler os dados, esse sim, exige sessão.

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { emCadaConta } from "../../cf-shared/varredura";
import type { WordPressSite } from "../../cf-shared/wordpress";
import { readList, writeList, type KVNamespace } from "../../cf-shared/kvStore";
import { clientIp, isRateLimited, recordFailedAttempt } from "../../cf-shared/rateLimit";
import {
  EVENTS_KEY,
  addEvent,
  articlesWithoutClicks,
  sanitizeEvent,
  summarize,
  type ReviewEvent,
} from "../../cf-shared/reviewEvents";

/** Onde wp-sites.ts guarda os sites conectados — é por ele que o clique acha a conta dona. */
const SITES_KEY = "wordpress_sites";

type Env = AcessoEnv;

interface WpHistoryEntry {
  siteId?: string;
  siteLabel?: string;
  title?: string;
  url?: string;
  error?: string;
}

const HISTORY_KEY = "wordpress_post_history";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

/** Slug a partir da URL do post, para casar o histórico com os eventos. */
function slugOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const path = new URL(url).pathname.replace(/\/+$/, "");
    const last = path.split("/").pop();
    return last || null;
  } catch {
    return null;
  }
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  // ── Registrar um clique. SEM SESSÃO: quem clica é um visitante anônimo, que
  // nem conta tem. O clique, porém, é de alguém: do cliente que publicou aquele
  // artigo. É o siteId do evento que diz quem — e é por ele que a varredura
  // encontra a conta dona, do mesmo jeito que o webhook do Instagram encontra a
  // sua. Sem isso, ou o clique se perderia, ou cairia num balde comum onde o
  // dono de cada artigo não o encontraria mais.
  if (request.method === "POST") {
    if (!env.PMIA_KV) return json({ ok: true, stored: false });

    // Um IP só não pode encher o acervo de eventos. O limite é GLOBAL de
    // propósito: ele protege a instalação, e não a conta de ninguém — e nem
    // sabemos de qual conta é antes de ler o corpo. Passar do teto responde ok
    // mesmo assim: o visitante não tem nada a ver com isso, e devolver erro só
    // entregaria ao curioso um sinal de que o limite existe.
    const key = `rl:review-events:${clientIp(request)}`;
    if (await isRateLimited(env.PMIA_KV, key)) return json({ ok: true, stored: false });
    await recordFailedAttempt(env.PMIA_KV, key);

    const body = await request.json().catch(() => null);
    const event = sanitizeEvent(body);
    if (!event) return json({ ok: true, stored: false });

    const { resultados } = await emCadaConta(env, async (kvDaVez, passada) => {
      // Fora do regime de contas há uma passada só, e ela é a instalação
      // inteira: grava sem procurar dono nenhum.
      if (passada.contaId) {
        const sites = await readList<WordPressSite>(kvDaVez, SITES_KEY);
        if (!sites.some((site) => site.id === event.siteId)) return false;
      }
      const events = await readList<ReviewEvent>(kvDaVez, EVENTS_KEY);
      await writeList(kvDaVez!, EVENTS_KEY, addEvent(events, event));
      return true;
    });

    return json({ ok: true, stored: resultados.some(Boolean) });
  }

  // ── Ler os números. Aqui sim, só o dono.
  if (request.method === "GET") {
    const identidade = await identificar(request, env);
    if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

    // Os registros de review são do cliente que publicou o artigo.
    const kv = kvDoPedido(env, identidade);

    const events = await readList<ReviewEvent>(kv, EVENTS_KEY);
    const history = await readList<WpHistoryEntry>(kv, HISTORY_KEY);

    const published = history
      .filter((h) => !h.error && h.siteId && h.url)
      .map((h) => ({ slug: slugOf(h.url) || "", siteId: h.siteId as string, title: h.title }))
      .filter((p) => p.slug);

    return json({
      summary: summarize(events),
      // O artigo publicado que nunca recebeu clique é onde mexer primeiro:
      // ou a CTA está fraca, ou o produto foi mal escolhido.
      semCliques: articlesWithoutClicks(published, events).slice(0, 20),
      totalPublicados: published.length,
    });
  }

  return json({ error: "Método não suportado" }, 405);
};
