// Cloudflare replacement for the Supabase "late-proxy" edge function.
// Generic passthrough to the Zernio API using the user's ZERNIO_API_KEY
// (set as a Cloudflare environment variable). Route: /api/late-proxy?path=...

import { zernioProxy } from "../../cf-shared/zernio";
import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { chaveZernio, FALTA_ZERNIO } from "../../cf-shared/chavesDaConta";
import { triggerAutomations } from "../../cf-shared/automations";
import { recordServerActivity } from "../../cf-shared/activityLog";
import { filterAccountsByProfile, loadAssignments, resolveProfileId } from "../../cf-shared/profiles";
import type { KVNamespace } from "../../cf-shared/kvStore";

/** O KV já no escopo da conta — é o que estas funções auxiliares recebem. */
type KVDoPedido =
  | {
      get(key: string): Promise<string | null>;
      put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
    }
  | undefined;

interface Env extends AcessoEnv {
  ZERNIO_API_KEY?: string;
}

interface PostRequestBody {
  content?: string;
  platforms?: { platform: string; accountId: string }[];
  mediaItems?: { url: string }[];
  scheduledFor?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(typeof payload === "string" ? payload : JSON.stringify(payload), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

interface ZernioAccountShape {
  _id?: string;
  id?: string;
}

/** Returns the re-serialised body, or null when the payload isn't in the expected shape (then the original is passed through untouched). */
async function filterZernioAccounts(kv: KVDoPedido, requestedProfile: string | null, respBody: string): Promise<string | null> {
  try {
    const profileId = await resolveProfileId(kv, requestedProfile);
    const assignments = await loadAssignments(kv);
    const data = JSON.parse(respBody) as { accounts?: ZernioAccountShape[] };
    if (!Array.isArray(data.accounts)) return null;
    return JSON.stringify({
      ...data,
      accounts: filterAccountsByProfile(data.accounts, "zernio", (a) => a._id || a.id, profileId, assignments),
    });
  } catch {
    return null;
  }
}

export const onRequest = async (context: { request: Request; env: Env; waitUntil?: (p: Promise<unknown>) => void }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });

  const identidade = await identificar(request, env);
  if (!identidade) {
    return json({ error: "Não autorizado — faça login" }, 401);
  }

  // O que passa pelo Zernio é do cliente: contas dele, publicações dele.
  const kv = kvDoPedido(env, identidade);
  // A CHAVE É DE QUEM PEDIU. Com uma chave global, todo cliente listaria as
  // contas conectadas do dono e publicaria por elas.
  const zernio = await chaveZernio(env, kv, identidade);
  if (!zernio) {
    return json({ error: identidade?.conta && !identidade.dono ? FALTA_ZERNIO : "ZERNIO_API_KEY não configurada no Cloudflare" }, 500);
  }

  const url = new URL(request.url);
  const path = url.searchParams.get("path") || "accounts";
  const method = (request.method === "GET" ? "GET" : request.method) as "GET" | "POST" | "PUT";

  try {
    const body = method !== "GET" ? await request.text() : undefined;
    const { status, body: respBody } = await zernioProxy(zernio, path, method, body);

    // Fire automations for a successful post creation — runs in background
    // (or bounded) so webhook/repost automations never delay or time out the
    // main publish response to Compose.tsx.
    if (path === "posts" && method === "POST" && status >= 200 && status < 300 && body) {
      const sideEffects = (async () => {
        try {
          const parsed = JSON.parse(body) as PostRequestBody;
          const platforms = parsed.platforms || [];
          const platNames = platforms.map((p) => p.platform).filter(Boolean);
          await recordServerActivity(kv, {
            category: "post_creation",
            action: parsed.scheduledFor ? "post_scheduled" : "post_published",
            title: parsed.scheduledFor
              ? `Post agendado (${platNames.join(", ") || "redes conectadas"})`
              : `Post publicado (${platNames.join(", ") || "redes conectadas"})`,
            detail: (parsed.content || "").slice(0, 120) || "Publicação enviada via Zernio",
            status: "success",
            actor: "user",
            platform: platNames.join(", ") || "Zernio",
          });
          await triggerAutomations(kv, zernio, parsed.scheduledFor ? "post_scheduled" : "post_published", {
            content: parsed.content || "",
            platforms: platNames,
            sourceAccountIds: platforms.map((p) => p.accountId),
            mediaUrls: (parsed.mediaItems || []).map((m) => m.url),
            scheduledFor: parsed.scheduledFor,
          });
        } catch (err) {
          console.warn("[late-proxy] Falha ao disparar automações:", err);
        }
      })();

      if (typeof context.waitUntil === "function") {
        context.waitUntil(sideEffects);
      } else {
        await Promise.race([
          sideEffects,
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
    }

    // Narrow the account list to the selected profile. Done here rather than
    // in the browser so every caller of this route — and the profile choice
    // itself — stays consistent with the MCP server.
    if (path === "accounts" && status >= 200 && status < 300) {
      const filtered = await filterZernioAccounts(kv, url.searchParams.get("profile_id"), respBody);
      if (filtered !== null) {
        return new Response(filtered, { status, headers: { ...cors, "Content-Type": "application/json" } });
      }
    }

    return new Response(respBody, {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
