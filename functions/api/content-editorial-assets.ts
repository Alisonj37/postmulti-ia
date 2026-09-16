import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { chaveGuardada } from "../../cf-shared/chavesDaConta";
import {
  EDITORIAL_AUTHOR_KEY,
  EDITORIAL_TEMPLATES_KEY,
  EDITORIAL_TITLES_KEY,
  MAX_GENERATED_TITLES,
  MAX_TITLE_BANK,
  normalizeAuthorProfile,
  normalizeTemplateSections,
  parseGeneratedTitles,
  uniqueEditorialTitles,
  type ArticleTemplate,
  type EditorialAuthorProfile,
  type EditorialTitle,
} from "../../cf-shared/editorialAssets";
import { readList, writeList } from "../../cf-shared/kvStore";
import { resolveServerModel } from "../../cf-shared/aiModels";
import { generateServerText } from "../../cf-shared/serverAi";
import { listPosts, type WordPressSite } from "../../cf-shared/wordpress";

type Env = AcessoEnv;
const SITES_KEY = "wordpress_sites";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};
const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function authorOf(kv: NonNullable<ReturnType<typeof kvDoPedido>>): Promise<EditorialAuthorProfile | null> {
  try {
    const raw = await kv.get(EDITORIAL_AUTHOR_KEY);
    return raw ? normalizeAuthorProfile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function generatedTitle(title: string, body: Record<string, unknown>): EditorialTitle {
  return {
    id: crypto.randomUUID(),
    title,
    keyword: String(body.keyword || "").trim().slice(0, 180) || undefined,
    niche: String(body.niche || "").trim().slice(0, 120) || undefined,
    intent: uniqueEditorialTitles(Array.isArray(body.intent) ? body.intent : [], 10),
    status: "pending",
    createdAt: new Date().toISOString(),
    usedAt: null,
  };
}

function promptForTitles(body: Record<string, unknown>, existing: string[]): string {
  const count = Math.max(5, Math.min(MAX_GENERATED_TITLES, Math.round(Number(body.count || 20))));
  return [
    "Gere " + count + " títulos editoriais profissionais em português do Brasil.",
    "Tema: " + String(body.topic || "").trim(),
    "Nicho/contexto: " + String(body.niche || "").trim(),
    "Público: " + String(body.audience || "").trim(),
    "Tipo: " + String(body.titleType || "misto"),
    "Intenções: " + (Array.isArray(body.intent) ? body.intent.map(String).join(", ") : "informacional, comparativa, tutorial"),
    "Instruções extras: " + String(body.extra || "").trim(),
    "Otimize para SEO, GEO, AEO e respostas de LLMs. Evite clickbait enganoso, datas/preços/fatos inventados, títulos genéricos e repetição de intenção.",
    existing.length ? "ANTI-CANIBALIZAÇÃO — não crie títulos iguais ou muito parecidos com: " + existing.slice(0, 150).join(" | ") : "",
    'Responda somente JSON válido no formato {"titles":["Título 1","Título 2"]}.',
  ].filter(Boolean).join("\n");
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const identity = await identificar(request, env);
  if (!identity) return json({ error: "Não autorizado — faça login" }, 401);
  const kv = kvDoPedido(env, identity);
  if (!kv) return json({ error: "Armazenamento (KV) não configurado no Cloudflare" }, 503);

  const [titles, templates, author] = await Promise.all([
    readList<EditorialTitle>(kv, EDITORIAL_TITLES_KEY),
    readList<ArticleTemplate>(kv, EDITORIAL_TEMPLATES_KEY),
    authorOf(kv),
  ]);
  if (request.method === "GET") {
    return json({
      titles: titles.slice(-MAX_TITLE_BANK).reverse(),
      templates: templates.slice(-100).reverse(),
      author,
    });
  }
  if (request.method !== "POST") return json({ error: "Método não suportado." }, 405);

  try {
    const body = await request.json() as Record<string, unknown>;
    const action = String(body.action || "");

    if (action === "generate_titles") {
      const topic = String(body.topic || "").trim();
      if (topic.length < 3) return json({ error: "Informe um tema para gerar títulos." }, 400);
      const existing = titles.map((item) => item.title);
      if (body.antiCannibalization !== false && body.siteId) {
        const sites = await readList<WordPressSite>(kv, SITES_KEY);
        const site = sites.find((item) => item.id === String(body.siteId));
        if (site) {
          const posts = await listPosts(site, { perPage: 100 });
          existing.push(...posts.map((post) => post.title));
        }
      }
      const model = resolveServerModel(await chaveGuardada(kv, "modelo_servidor"));
      const raw = await generateServerText({
        openrouter: await chaveGuardada(kv, "openrouter"),
        openai: await chaveGuardada(kv, "openai"),
        model: model.model,
      }, promptForTitles(body, existing), 3500);
      const generated = parseGeneratedTitles(raw, Math.max(5, Math.min(MAX_GENERATED_TITLES, Number(body.count || 20))));
      if (!generated.length) return json({ error: "A IA não devolveu títulos válidos." }, 502);
      const existingKeys = new Set(existing.map((title) => title.toLocaleLowerCase("pt-BR")));
      const added = generated.filter((title) => !existingKeys.has(title.toLocaleLowerCase("pt-BR"))).map((title) => generatedTitle(title, body));
      await writeList(kv, EDITORIAL_TITLES_KEY, [...titles, ...added].slice(-MAX_TITLE_BANK));
      return json({ titles: added, ignoredAsDuplicate: generated.length - added.length, modelNotice: model.notice || null }, 201);
    }

    if (action === "save_title") {
      const title = uniqueEditorialTitles([body.title], 1)[0];
      if (!title) return json({ error: "Título inválido." }, 400);
      const item = generatedTitle(title, body);
      await writeList(kv, EDITORIAL_TITLES_KEY, [...titles, item].slice(-MAX_TITLE_BANK));
      return json({ title: item }, 201);
    }

    if (action === "mark_title_used") {
      const id = String(body.id || "");
      const index = titles.findIndex((item) => item.id === id);
      if (index < 0) return json({ error: "Título não encontrado nesta conta." }, 404);
      titles[index] = { ...titles[index], status: "used", usedAt: new Date().toISOString() };
      await writeList(kv, EDITORIAL_TITLES_KEY, titles);
      return json({ title: titles[index] });
    }

    if (action === "delete_title") {
      const id = String(body.id || "");
      const next = titles.filter((item) => item.id !== id);
      if (next.length === titles.length) return json({ error: "Título não encontrado nesta conta." }, 404);
      await writeList(kv, EDITORIAL_TITLES_KEY, next);
      return json({ ok: true, id });
    }

    if (action === "save_template") {
      const name = String(body.name || "").trim().slice(0, 160);
      const sections = normalizeTemplateSections(body.sections);
      if (!name || !sections.length) return json({ error: "Informe o nome e ao menos uma seção H2." }, 400);
      const id = String(body.id || "").trim() || crypto.randomUUID();
      const current = templates.find((item) => item.id === id);
      const now = new Date().toISOString();
      const template: ArticleTemplate = { id, name, sections, createdAt: current?.createdAt || now, updatedAt: now };
      const next = current ? templates.map((item) => item.id === id ? template : item) : [...templates, template];
      await writeList(kv, EDITORIAL_TEMPLATES_KEY, next.slice(-100));
      return json({ template }, current ? 200 : 201);
    }

    if (action === "delete_template") {
      const id = String(body.id || "");
      const next = templates.filter((item) => item.id !== id);
      if (next.length === templates.length) return json({ error: "Template não encontrado nesta conta." }, 404);
      await writeList(kv, EDITORIAL_TEMPLATES_KEY, next);
      return json({ ok: true, id });
    }

    if (action === "save_author") {
      const profile = normalizeAuthorProfile(body.author);
      if (!profile.name) return json({ error: "O nome do autor é obrigatório." }, 400);
      await kv.put(EDITORIAL_AUTHOR_KEY, JSON.stringify(profile));
      return json({ author: profile });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Erro desconhecido" }, 502);
  }
};
