// Profiles CRUD + account assignment + which profile is currently active.
//
// The active profile is stored server-side rather than in the browser on
// purpose: it has to apply to the MCP server too, so an AI agent publishing
// through create_post targets the same profile the user has selected in the
// app. A browser-only selection could not do that.
//
// Route: /api/profiles
//   GET                                    → { profiles, activeProfileId, assignments }
//   POST   { name, color? }                → cria
//   PATCH  { id, name }                    → renomeia
//   PATCH  { activeProfileId }             → troca o perfil ativo
//   PATCH  { refs: [], profileId|null }    → atribui contas
//   DELETE { id }                          → exclui (contas ficam sem perfil)

import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { readList, type KVNamespace } from "../../cf-shared/kvStore";
import {
  loadProfiles,
  createProfile,
  renameProfile,
  deleteProfile,
  loadAssignments,
  assignAccounts,
  getActiveProfile,
  setActiveProfile,
  ALL_PROFILES,
  garantirPerfilDosSites,
  SITES_KEY,
} from "../../cf-shared/profiles";

type Env = AcessoEnv;

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identidade = await identificar(request, env);
  if (!identidade) return json({ error: "Não autorizado — faça login" }, 401);

  // Os perfis são o espaço de trabalho do cliente: só o dele.
  const kvDaVez = kvDoPedido(env, identidade);
  const kvConfigured = !!kvDaVez;

  if (request.method === "GET") {
    // OS SITES SE ORGANIZAM SOZINHOS, AQUI.
    //
    // É neste GET e não num botão porque site novo entra pela tela do Content
    // Studio, e quem acabou de conectar um site não passa na tela de Perfis
    // para arrumá-lo. Pendurado na leitura, o site já chega no lugar certo.
    //
    // `garantirPerfilDosSites` devolve os perfis e as atribuições JÁ com o que
    // ela mudou, então a resposta sai coerente sem uma segunda leitura.
    const sites = await readList<{ id?: string }>(kvDaVez, SITES_KEY);
    const [dosSites, activeProfileId] = await Promise.all([
      garantirPerfilDosSites(kvDaVez, sites.map((s) => String(s?.id || "")).filter(Boolean)),
      getActiveProfile(kvDaVez),
    ]);
    return json({
      kvConfigured,
      profiles: dosSites.profiles,
      activeProfileId,
      assignments: dosSites.assignments,
    });
  }

  if (!kvConfigured) return json({ error: "Armazenamento (KV) não configurado no Cloudflare", kvConfigured: false }, 503);
  const kv = kvDaVez!;

  try {
    if (request.method === "POST") {
      const body = (await request.json()) as { name?: string; color?: string };
      const profile = await createProfile(kv, body.name || "", body.color);
      return json({ ok: true, profile });
    }

    if (request.method === "PATCH") {
      const body = (await request.json()) as {
        id?: string;
        name?: string;
        activeProfileId?: string;
        refs?: string[];
        profileId?: string | null;
      };

      if (body.activeProfileId !== undefined) {
        const target = body.activeProfileId || ALL_PROFILES;
        // Guard against selecting a profile that no longer exists — the app
        // would then show an empty account list with no obvious cause.
        if (target !== ALL_PROFILES) {
          const profiles = await loadProfiles(kv);
          if (!profiles.some((p) => p.id === target)) return json({ error: "Perfil não encontrado" }, 404);
        }
        await setActiveProfile(kv, target);
        return json({ ok: true, activeProfileId: target });
      }

      if (Array.isArray(body.refs)) {
        const assignments = await assignAccounts(kv, body.refs, body.profileId ?? null);
        return json({ ok: true, assignments });
      }

      if (body.id && body.name !== undefined) {
        const profiles = await renameProfile(kv, body.id, body.name);
        return json({ ok: true, profiles });
      }

      return json({ error: "Informe activeProfileId, refs+profileId, ou id+name" }, 400);
    }

    if (request.method === "DELETE") {
      const body = (await request.json()) as { id?: string };
      if (!body.id) return json({ error: "id é obrigatório" }, 400);
      const profiles = await deleteProfile(kv, body.id);
      return json({ ok: true, profiles });
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }

  return json({ error: "Método não suportado" }, 405);
};
