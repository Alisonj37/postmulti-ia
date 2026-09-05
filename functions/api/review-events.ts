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

  // ── Registrar um clique. Sem sessão: quem clica é um visitante anônimo.
  if (request.method === "POST") {
    if (!kv) return json({ ok: true, stored: false });

    // Um IP só não pode encher o acervo de eventos. Passar do teto responde
    // ok mesmo assim: o visitante não tem nada a ver com isso, e devolver erro
    // só entregaria ao curioso um sinal de que o limite existe.
    const key = `rl:review-events:${clientIp(request)}`;
    if (await isRateLimited(kv, key)) return json({ ok: true, stored: false });
    await recordFailedAttempt(kv, key);

    const body = await request.json().catch(() => null);
    const event = sanitizeEvent(body);
    if (!event) return json({ ok: true, stored: false });

    const events = await readList<ReviewEvent>(kv, EVENTS_KEY);
    await writeList(kv, EVENTS_KEY, addEvent(events, event));
    return json({ ok: true, stored: true });
  }

  // ── Ler os números. Aqui sim, só o dono.
  if (request.method === "GET") {
    const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // Os registros de review são do cliente.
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
