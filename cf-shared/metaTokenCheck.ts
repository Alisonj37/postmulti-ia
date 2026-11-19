// Diagnóstico do que cada token Meta consegue fazer de verdade.
//
// Descobrir permissão que falta por tentativa e erro é o que vinha
// acontecendo: um número zerado no painel não diz se o problema é o token, a
// permissão ou o nome da métrica. Aqui o aplicativo pergunta ao próprio Graph,
// uma capacidade de cada vez, e mostra o que passou e o que não passou — com a
// mensagem original da Meta ao lado.
//
// Duas fontes, de propósito:
//   1. /debug_token lista os escopos concedidos, quando aceita ser chamado.
//   2. As sondagens batem nos endpoints que o aplicativo usa de fato.
//
// A segunda é a que vale: escopo concedido não garante que a chamada funciona
// (a métrica pode ter sido aposentada, a página pode não pertencer ao app).
// Por isso o resultado nunca se apoia só na lista de escopos.

const GRAPH = "https://graph.facebook.com/v21.0";

export interface ProbeResult {
  id: string;
  /** O que o usuário entende que isso destrava. */
  label: string;
  ok: boolean;
  /** Mensagem crua da Meta quando falhou — é o que permite agir. */
  detail?: string;
  /** O que fazer quando falha. */
  hint?: string;
}

export interface AccountCheck {
  accountId: string;
  label: string;
  facebook: ProbeResult[];
  instagram: ProbeResult[];
  /** Escopos que o token declara ter, quando deu para ler. */
  scopes?: string[];
  /** Por que os escopos não puderam ser lidos. */
  scopeError?: string;
  /** Tarefas que o token pode executar na Página (CREATE_CONTENT, ANALYZE…). */
  tasks?: string[];
  /** Data ISO de expiração retornada por /debug_token, quando o token expira. */
  tokenExpiresAt?: string | null;
  /** Data ISO de expiração de acesso a dados (90 dias Meta), quando retornada. */
  dataAccessExpiresAt?: string | null;
  /** Verdadeiro quando o /debug_token informa expires_at === 0 (ex.: Usuário do Sistema). */
  neverExpires?: boolean;
}

export type GraphFetch = (url: string) => Promise<{ ok: boolean; status: number; json: Record<string, unknown> }>;

const realFetch: GraphFetch = async (url) => {
  const res = await fetch(url);
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, json };
};

function errorOf(json: Record<string, unknown>): string {
  const err = json.error as { message?: string } | undefined;
  return err?.message || "sem detalhe";
}

async function probe(
  fetcher: GraphFetch,
  id: string,
  label: string,
  path: string,
  params: Record<string, string>,
  hint: string,
): Promise<ProbeResult> {
  const url = new URL(`${GRAPH}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  try {
    const r = await fetcher(url.toString());
    if (r.ok && !r.json.error) return { id, label, ok: true };
    return { id, label, ok: false, detail: errorOf(r.json), hint };
  } catch (e) {
    return { id, label, ok: false, detail: e instanceof Error ? e.message : "erro de rede", hint };
  }
}

/**
 * Verifica uma conta Meta inteira.
 *
 * Nunca lança: uma sondagem que falha é justamente o resultado que interessa.
 */
export async function checkMetaAccount(
  account: {
    id: string;
    label: string;
    pageId?: string;
    pageAccessToken: string;
    igAccessToken?: string;
    igUserId?: string;
  },
  fetcher: GraphFetch = realFetch,
): Promise<AccountCheck> {
  const out: AccountCheck = { accountId: account.id, label: account.label, facebook: [], instagram: [] };
  const fbToken = account.pageAccessToken;
  const igToken = account.igAccessToken || account.pageAccessToken;

  // Escopos: informativo. Falha aqui não invalida nada — o /debug_token exige
  // um token de app ou de admin, que nem sempre é o que está guardado.
  try {
    const url = new URL(`${GRAPH}/debug_token`);
    url.searchParams.set("input_token", fbToken);
    url.searchParams.set("access_token", fbToken);
    const r = await fetcher(url.toString());
    const data = (r.json.data || {}) as {
      scopes?: string[];
      expires_at?: number;
      data_access_expires_at?: number;
      is_valid?: boolean;
    };
    if (r.ok && Array.isArray(data.scopes)) out.scopes = data.scopes;
    else if (!r.ok || r.json.error) out.scopeError = errorOf(r.json);
    if (r.ok && typeof data.expires_at === "number") {
      if (data.expires_at === 0) {
        out.neverExpires = true;
        out.tokenExpiresAt = null;
      } else if (data.expires_at > 0) {
        out.neverExpires = false;
        out.tokenExpiresAt = new Date(data.expires_at * 1000).toISOString();
      }
    }
    if (r.ok && typeof data.data_access_expires_at === "number" && data.data_access_expires_at > 0) {
      out.dataAccessExpiresAt = new Date(data.data_access_expires_at * 1000).toISOString();
    }
  } catch {
    out.scopeError = "não foi possível ler os escopos deste token";
  }

  if (account.pageId) {
    out.facebook.push(
      await probe(fetcher, "fb_page", "Ler a Página (nome e seguidores)", account.pageId,
        { fields: "name,fan_count,followers_count", access_token: fbToken },
        "Token da Página inválido ou de outra página. Gere um novo em me/accounts."),
    );
    out.facebook.push(
      await probe(fetcher, "fb_posts", "Ler publicações, curtidas e comentários", `${account.pageId}/posts`,
        { fields: "id,likes.summary(true)", limit: "1", access_token: fbToken },
        "Falta pages_read_engagement ou pages_read_user_content."),
    );
    out.facebook.push(
      await probe(fetcher, "fb_insights", "Alcance e impressões da Página", `${account.pageId}/insights`,
        { metric: "page_impressions", period: "days_28", access_token: fbToken },
        "Falta read_insights — é a permissão que destrava Impressões e Alcance."),
    );

    // tasks diz o que o token pode fazer na Página, incluindo publicar.
    try {
      const url = new URL(`${GRAPH}/${account.pageId}`);
      url.searchParams.set("fields", "tasks");
      url.searchParams.set("access_token", fbToken);
      const r = await fetcher(url.toString());
      const tasks = r.json.tasks;
      if (Array.isArray(tasks)) out.tasks = tasks.map(String);
    } catch {
      /* informativo */
    }
    out.facebook.push({
      id: "fb_publish",
      label: "Publicar na Página",
      ok: !!out.tasks?.includes("CREATE_CONTENT"),
      detail: out.tasks ? `tarefas do token: ${out.tasks.join(", ") || "nenhuma"}` : undefined,
      hint: "Falta pages_manage_posts, ou o token não é de um administrador da Página.",
    });
  }

  if (account.igUserId) {
    out.instagram.push(
      await probe(fetcher, "ig_account", "Ler a conta (seguidores)", account.igUserId,
        { fields: "username,followers_count", access_token: igToken },
        "Token do Instagram inválido, ou a conta não está ligada à Página."),
    );
    out.instagram.push(
      await probe(fetcher, "ig_media", "Ler publicações, curtidas e comentários", `${account.igUserId}/media`,
        { fields: "id,like_count", limit: "1", access_token: igToken },
        "Falta instagram_basic."),
    );
    out.instagram.push(
      await probe(fetcher, "ig_insights", "Alcance e impressões do Instagram", `${account.igUserId}/insights`,
        { metric: "reach", period: "day", access_token: igToken },
        "Falta instagram_manage_insights."),
    );
  }

  return out;
}

/** Resumo de uma conta, para o cabeçalho do cartão. */
export function summarize(check: AccountCheck): { total: number; ok: number; failing: string[] } {
  const all = [...check.facebook, ...check.instagram];
  const failing = all.filter((p) => !p.ok);
  return { total: all.length, ok: all.length - failing.length, failing: failing.map((p) => p.label) };
}

/**
 * As permissões que faltam, deduzidas do que falhou.
 *
 * Sai da sondagem, não da lista de escopos: é o que de fato não funcionou.
 */
export function missingPermissions(check: AccountCheck): string[] {
  const map: Record<string, string> = {
    fb_posts: "pages_read_engagement",
    fb_insights: "read_insights",
    fb_publish: "pages_manage_posts",
    ig_media: "instagram_basic",
    ig_insights: "instagram_manage_insights",
  };
  const out = new Set<string>();
  for (const p of [...check.facebook, ...check.instagram]) {
    if (!p.ok && map[p.id]) out.add(map[p.id]);
  }
  return [...out];
}
