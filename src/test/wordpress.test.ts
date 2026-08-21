import { describe, it, expect, vi, afterEach } from "vitest";
import {
  basicAuthHeader,
  createPost,
  describeWpError,
  normalizeSiteUrl,
  resolveTermIds,
  wpEndpoint,
  listPosts,
  getPost,
  updatePost,
  deletePost,
  listPlugins,
  installPlugin,
  setPluginStatus,
  getRobotsTxt,
  updateRobotsTxt,
  getRankMathOptions,
  updateRankMathOptions,
  getPluginOptions,
  updatePluginOptions,
  getIndexNowKey,
  pingIndexNow,
  listPages,
  createPage,
  getPage,
  updatePage,
  deletePage,
  getActiveTheme,
  setSiteIcon,
  listCategories,
  createCategory,
  listMenus,
  createMenu,
  listMenuItems,
  createMenuItem,
  listMenuLocations,
  setMenuLocation,
  listSidebars,
  addBlockWidget,
  listThemeFiles,
  getThemeFile,
  updateThemeFile,
  VETTED_PLUGINS,
  type WordPressSite,
} from "../../cf-shared/wordpress";

const site: WordPressSite = {
  id: "s1",
  label: "Meu site",
  baseUrl: "https://meusite.com.br",
  username: "alison",
  appPassword: "abcd EFGH ijkl MNOP qrst UVWX",
};

afterEach(() => vi.unstubAllGlobals());

describe("wpEndpoint", () => {
  it("monta o caminho da REST API sem barra dobrada", () => {
    expect(wpEndpoint("https://meusite.com.br", "posts")).toBe("https://meusite.com.br/wp-json/wp/v2/posts");
    expect(wpEndpoint("https://meusite.com.br/", "/posts")).toBe("https://meusite.com.br/wp-json/wp/v2/posts");
  });

  it("preserva subdiretório (site instalado em /blog)", () => {
    expect(wpEndpoint("https://meusite.com.br/blog", "posts")).toBe("https://meusite.com.br/blog/wp-json/wp/v2/posts");
  });
});

describe("normalizeSiteUrl", () => {
  it("http:// vira https:// — o redirecionamento descarta o Authorization", () => {
    // Foi exatamente o que aconteceu na prática: cadastro em http, o site
    // redireciona para https, o cabeçalho some no caminho e o WordPress
    // responde "não está logado" como se fosse senha errada.
    expect(normalizeSiteUrl("http://noticiadigitaltec.com.br")).toBe("https://noticiadigitaltec.com.br");
  });

  it("sem esquema, assume https", () => {
    expect(normalizeSiteUrl("meusite.com.br")).toBe("https://meusite.com.br");
  });

  it("tira a barra final e preserva subdiretório", () => {
    expect(normalizeSiteUrl("https://meusite.com.br/blog/")).toBe("https://meusite.com.br/blog");
  });

  it("wpEndpoint já sai em https mesmo com um site antigo salvo em http", () => {
    // Sites cadastrados antes desta correção continuam no KV com http; a
    // normalização no endpoint conserta sem precisar recadastrar.
    expect(wpEndpoint("http://meusite.com.br", "posts")).toBe("https://meusite.com.br/wp-json/wp/v2/posts");
  });
});

describe("basicAuthHeader", () => {
  it("tira os espaços que o WordPress mostra na Application Password", () => {
    // Colar a senha como aparece na tela é o caminho normal de quem configura;
    // manter os espaços faria toda autenticação falhar com "senha inválida".
    expect(basicAuthHeader("alison", "abcd EFGH ijkl")).toBe(`Basic ${btoa("alison:abcdEFGHijkl")}`);
  });
});

describe("describeWpError", () => {
  it('"não está logado" é cabeçalho descartado, NÃO senha errada', () => {
    // Os dois 401 do WordPress pedem consertos opostos. rest_not_logged_in
    // significa que nenhuma credencial chegou ao PHP — mandar a pessoa gerar
    // senha nova aqui faz ela tentar cinco vezes e desistir.
    const msg = describeWpError(401, '{"code":"rest_not_logged_in","message":"Você não está logado neste momento."}', "https://meusite.com.br");
    expect(msg).toContain("SEM as credenciais");
    expect(msg).toContain("HTTP_AUTHORIZATION");
    expect(msg).not.toMatch(/senha nova/i);
  });

  it("senha de fato incorreta manda gerar outra e avisa do e-mail", () => {
    const msg = describeWpError(401, '{"code":"incorrect_password","message":"Senha incorreta"}', "https://meusite.com.br");
    expect(msg).toMatch(/Application Password nova|Senhas de aplicativo/i);
    expect(msg).toMatch(/não o e-mail/i);
  });

  it("403 fala de papel do usuário, não de senha", () => {
    expect(describeWpError(403, "{}", "https://meusite.com.br")).toMatch(/permissão|Autor, Editor/i);
  });

  it("HTML na resposta = REST API desligada ou endereço errado", () => {
    expect(describeWpError(200, "<!DOCTYPE html><html>...", "https://meusite.com.br")).toMatch(/REST API/i);
  });
});

/** fetch falso que devolve JSON e guarda as chamadas. */
function stubFetch(handler: (url: string, init: RequestInit) => { status?: number; body: unknown }) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url: String(url), init });
      const r = handler(String(url), init);
      return {
        ok: (r.status ?? 200) < 400,
        status: r.status ?? 200,
        text: async () => JSON.stringify(r.body),
        headers: { get: () => "application/json" },
      };
    }),
  );
  return calls;
}

describe("createPost", () => {
  it("publica como rascunho e envia os campos que o WordPress espera", async () => {
    const calls = stubFetch(() => ({ body: { id: 42, link: "https://meusite.com.br/?p=42", status: "draft" } }));
    const r = await createPost(site, { title: "Review do fone X", content: "<p>corpo</p>", status: "draft" });

    expect(r).toMatchObject({ id: 42, link: "https://meusite.com.br/?p=42", status: "draft" });
    // context=edit é o que faz o WordPress devolver `meta` e `content.raw` —
    // sem isso não há como saber se os campos de SEO foram aceitos nem se o
    // <script> de dados estruturados sobreviveu ao kses. Os dois somem calados.
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/posts?context=edit");
    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent).toMatchObject({ title: "Review do fone X", status: "draft" });
    expect((calls[0].init.headers as Record<string, string>).Authorization).toContain("Basic ");
  });

  it("manda categorias, tags e imagem destacada quando existem", async () => {
    const calls = stubFetch(() => ({ body: { id: 1, link: "x", status: "publish" } }));
    await createPost(site, {
      title: "t",
      content: "c",
      status: "publish",
      categoryIds: [3],
      tagIds: [7, 9],
      featuredMediaId: 55,
      slug: "meu-slug",
      excerpt: "resumo",
    });
    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent.categories).toEqual([3]);
    expect(sent.tags).toEqual([7, 9]);
    expect(sent.featured_media).toBe(55);
    expect(sent.slug).toBe("meu-slug");
    expect(sent.excerpt).toBe("resumo");
  });

  it("agendamento sem data para antes de chegar ao servidor", async () => {
    stubFetch(() => ({ body: {} }));
    await expect(createPost(site, { title: "t", content: "c", status: "future" })).rejects.toThrow(/data de publicação/i);
  });

  it("título vazio não vira post", async () => {
    stubFetch(() => ({ body: {} }));
    await expect(createPost(site, { title: "  ", content: "c", status: "draft" })).rejects.toThrow(/título/i);
  });

  it("erro do servidor vira mensagem com conserto, não código cru", async () => {
    stubFetch(() => ({ status: 401, body: { message: "Senha incorreta" } }));
    await expect(createPost(site, { title: "t", content: "c", status: "draft" })).rejects.toThrow(/Application Password|Authorization/i);
  });
});

describe("resolveTermIds", () => {
  it("reaproveita a categoria existente em vez de criar duplicada", async () => {
    const calls = stubFetch((url) => {
      if (url.includes("search=")) return { body: [{ id: 12, name: "Fones" }] };
      return { body: { id: 99 } };
    });
    expect(await resolveTermIds(site, "categories", ["Fones"])).toEqual([12]);
    // Só a busca — nenhum POST de criação.
    expect(calls.filter((c) => c.init.method === "POST")).toHaveLength(0);
  });

  it("cria a que não existe", async () => {
    const calls = stubFetch((url) => {
      if (url.includes("search=")) return { body: [] };
      return { body: { id: 77 } };
    });
    expect(await resolveTermIds(site, "tags", ["Bluetooth"])).toEqual([77]);
    expect(calls.some((c) => c.init.method === "POST")).toBe(true);
  });

  it("ignora nomes em branco", async () => {
    stubFetch(() => ({ body: [] }));
    expect(await resolveTermIds(site, "tags", ["  ", ""])).toEqual([]);
  });

  it("não confunde uma categoria parecida com a pedida", async () => {
    // A busca do WordPress é por aproximação: pedir "Fone" traz "Fones sem fio"
    // também. Sem a checagem de nome exato, o artigo iria para a categoria errada.
    stubFetch((url) => {
      if (url.includes("search=")) return { body: [{ id: 12, name: "Fones sem fio" }] };
      return { body: { id: 88 } };
    });
    expect(await resolveTermIds(site, "categories", ["Fone"])).toEqual([88]);
  });
});

describe("listPosts", () => {
  it("pede context=edit para enxergar rascunhos e devolve título decodificado", async () => {
    const calls = stubFetch(() => ({
      body: [{ id: 1, slug: "meu-post", link: "https://meusite.com.br/meu-post", status: "draft", date: "2026-08-01T00:00:00", title: { raw: "Título com &amp; comercial" } }],
    }));
    const posts = await listPosts(site, { status: "draft" });
    expect(posts).toEqual([{ id: 1, title: "Título com & comercial", status: "draft", slug: "meu-post", url: "https://meusite.com.br/meu-post", date: "2026-08-01T00:00:00" }]);
    expect(calls[0].url).toContain("context=edit");
    expect(calls[0].url).toContain("status=draft");
  });

  it("status=any não filtra por status", async () => {
    const calls = stubFetch(() => ({ body: [] }));
    await listPosts(site, { status: "any" });
    expect(calls[0].url).not.toContain("status=");
  });
});

describe("getPost", () => {
  it("devolve o conteúdo cru, não o renderizado", async () => {
    stubFetch(() => ({
      body: {
        id: 5,
        slug: "s",
        link: "https://meusite.com.br/s",
        status: "publish",
        date: "2026-08-01T00:00:00",
        title: { raw: "T" },
        content: { raw: "<p>cru</p>", rendered: "<p>renderizado com filtro</p>" },
        excerpt: { raw: "resumo" },
        categories: [3],
        tags: [7],
      },
    }));
    const post = await getPost(site, 5);
    expect(post.contentRaw).toBe("<p>cru</p>");
    expect(post.categories).toEqual([3]);
    expect(post.tags).toEqual([7]);
  });
});

describe("updatePost", () => {
  it("manda só os campos informados — post_id na URL, sem method sobrando no corpo", async () => {
    const calls = stubFetch(() => ({ body: { id: 9, link: "https://meusite.com.br/9", status: "publish" } }));
    await updatePost(site, 9, { title: "Novo título" });
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/posts/9?context=edit");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ title: "Novo título" });
  });

  it("recusa update sem nenhum campo — silenciosamente não faria nada no WordPress", async () => {
    stubFetch(() => ({ body: {} }));
    await expect(updatePost(site, 9, {})).rejects.toThrow(/nada para atualizar/i);
  });

  it("passa a meta de SEO junto quando informada", async () => {
    const calls = stubFetch(() => ({ body: { id: 9, link: "x", status: "publish", meta: { rank_math_title: "T" } } }));
    await updatePost(site, 9, { meta: { rank_math_title: "T" } });
    expect(JSON.parse(String(calls[0].init.body)).meta).toEqual({ rank_math_title: "T" });
  });
});

describe("deletePost", () => {
  it("manda pra lixeira por padrão (force=false)", async () => {
    // Mandar pra lixeira devolve o post com status "trash" — sem campo `deleted`
    // nenhum (esse campo só aparece quando force=true apaga em definitivo).
    const calls = stubFetch(() => ({ body: { id: 9, status: "trash" } }));
    const r = await deletePost(site, 9);
    expect(calls[0].url).toContain("force=false");
    expect(calls[0].init.method).toBe("DELETE");
    expect(r.deleted).toBe(true); // ausência de `deleted:false` conta como removido do estado atual
  });

  it("force=true apaga em definitivo", async () => {
    const calls = stubFetch(() => ({ body: { deleted: true } }));
    await deletePost(site, 9, true);
    expect(calls[0].url).toContain("force=true");
  });
});

describe("plugins", () => {
  it("listPlugins lista o que está instalado", async () => {
    const calls = stubFetch(() => ({ body: [{ plugin: "akismet/akismet", status: "active", name: "Akismet" }] }));
    const plugins = await listPlugins(site);
    expect(plugins).toHaveLength(1);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/plugins?per_page=100");
  });

  it("installPlugin recusa slug fora da lista vetada, sem chamar o WordPress", async () => {
    const calls = stubFetch(() => ({ body: {} }));
    await expect(installPlugin(site, "plugin-qualquer-nao-vetado")).rejects.toThrow(/lista de plugins aprovados/i);
    expect(calls).toHaveLength(0);
  });

  it("installPlugin instala e ativa um slug vetado", async () => {
    const slug = Object.keys(VETTED_PLUGINS)[0];
    const calls = stubFetch(() => ({ body: { plugin: `${slug}/${slug}`, status: "active", name: VETTED_PLUGINS[slug] } }));
    await installPlugin(site, slug);
    const sent = JSON.parse(String(calls[0].init.body));
    expect(sent).toEqual({ slug, status: "active" });
  });

  it("setPluginStatus troca o status de um plugin já instalado", async () => {
    const calls = stubFetch(() => ({ body: { plugin: "akismet/akismet", status: "inactive", name: "Akismet" } }));
    await setPluginStatus(site, "akismet/akismet", "inactive");
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/plugins/akismet%2Fakismet");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ status: "inactive" });
  });
});

describe("robots.txt (conector)", () => {
  it("bate no namespace do conector, não no wp/v2", async () => {
    const calls = stubFetch(() => ({ body: { content: "User-agent: *\nDisallow:", is_custom: false } }));
    await getRobotsTxt(site);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/robots-txt");
  });

  it("404 vira mensagem pedindo pra instalar o conector, não um erro cru", async () => {
    stubFetch(() => ({ status: 404, body: { code: "rest_no_route" } }));
    await expect(getRobotsTxt(site)).rejects.toThrow(/conector do PostMulti IA instalado/i);
  });

  it("updateRobotsTxt manda o novo conteúdo por POST", async () => {
    const calls = stubFetch(() => ({ body: { content: "User-agent: GPTBot\nAllow: /" } }));
    await updateRobotsTxt(site, "User-agent: GPTBot\nAllow: /");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ content: "User-agent: GPTBot\nAllow: /" });
  });
});

describe("rank-math-options (conector)", () => {
  it("bate no namespace do conector, não no wp/v2", async () => {
    const calls = stubFetch(() => ({ body: { titles: { knowledgegraph_name: "Meu Site" }, general: {} } }));
    await getRankMathOptions(site);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/rank-math-options");
  });

  it("404 vira mensagem pedindo pra instalar o conector, não um erro cru", async () => {
    stubFetch(() => ({ status: 404, body: { code: "rest_no_route" } }));
    await expect(getRankMathOptions(site)).rejects.toThrow(/conector do PostMulti IA instalado/i);
  });

  it("updateRankMathOptions manda só os campos informados por POST, sem inventar os outros", async () => {
    const calls = stubFetch(() => ({
      body: { titles: { knowledgegraph_name: "Noticia Digital Tec" }, general: { social_url_facebook: "https://facebook.com/NoticiaDigitalTec" } },
    }));
    await updateRankMathOptions(site, {
      titles: { knowledgegraph_name: "Noticia Digital Tec" },
      general: { social_url_facebook: "https://facebook.com/NoticiaDigitalTec" },
    });
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/rank-math-options");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      titles: { knowledgegraph_name: "Noticia Digital Tec" },
      general: { social_url_facebook: "https://facebook.com/NoticiaDigitalTec" },
    });
  });

  it("devolve o array completo que o site salvou, para conferência sem abrir o painel", async () => {
    stubFetch(() => ({
      body: {
        titles: { knowledgegraph_type: "company", knowledgegraph_name: "Noticia Digital Tec" },
        general: { social_url_facebook: "https://facebook.com/NoticiaDigitalTec", social_url_instagram: "https://instagram.com/noticiadigitaltec" },
      },
    }));
    const result = await updateRankMathOptions(site, { titles: { knowledgegraph_name: "Noticia Digital Tec" } });
    expect(result.titles.knowledgegraph_type).toBe("company");
    expect(result.general.social_url_instagram).toBe("https://instagram.com/noticiadigitaltec");
  });
});

describe("plugin-options (conector genérico)", () => {
  it("getPluginOptions bate no namespace do conector com os nomes em query string", async () => {
    const calls = stubFetch(() => ({ body: { wpo_cache_config: { exists: true, value: { enabled: true } } } }));
    await getPluginOptions(site, ["wpo_cache_config"]);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/plugin-options?names=wpo_cache_config");
  });

  it("junta vários nomes com vírgula, sem repetir a chamada", async () => {
    const calls = stubFetch(() => ({ body: {} }));
    await getPluginOptions(site, ["akismet_strictness", "wpo_cache_config"]);
    expect(calls).toHaveLength(1);
    expect(decodeURIComponent(calls[0].url)).toBe(
      "https://meusite.com.br/wp-json/postmulti/v1/plugin-options?names=akismet_strictness,wpo_cache_config",
    );
  });

  it("404 vira mensagem pedindo pra instalar o conector, não um erro cru", async () => {
    stubFetch(() => ({ status: 404, body: { code: "rest_no_route" } }));
    await expect(getPluginOptions(site, ["wpo_cache_config"])).rejects.toThrow(/conector do PostMulti IA instalado/i);
  });

  it("updatePluginOptions manda options e merge por POST", async () => {
    const calls = stubFetch(() => ({
      body: { wpo_cache_config: { saved: true, value: { enabled: true, gzip: true } } },
    }));
    await updatePluginOptions(site, { wpo_cache_config: { enabled: true } });
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/plugin-options");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      options: { wpo_cache_config: { enabled: true } },
      merge: true,
    });
  });

  it("merge:false vai no corpo quando passado explicitamente", async () => {
    const calls = stubFetch(() => ({ body: { minha_option: { saved: true, value: "novo" } } }));
    await updatePluginOptions(site, { minha_option: "novo" }, false);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      options: { minha_option: "novo" },
      merge: false,
    });
  });

  it("devolve o resultado por option, incluindo blocked quando o conector recusa", async () => {
    stubFetch(() => ({
      body: { siteurl: { blocked: true, saved: false }, wpo_cache_config: { saved: true, value: { enabled: true } } },
    }));
    const result = await updatePluginOptions(site, { siteurl: "https://outro.com", wpo_cache_config: { enabled: true } });
    expect(result.siteurl).toEqual({ blocked: true, saved: false });
    expect(result.wpo_cache_config).toEqual({ saved: true, value: { enabled: true } });
  });
});

describe("IndexNow", () => {
  it("getIndexNowKey bate no namespace do conector", async () => {
    const calls = stubFetch(() => ({
      body: { key: "abc123", key_location: "https://meusite.com.br/abc123.txt", host: "meusite.com.br" },
    }));
    const info = await getIndexNowKey(site);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/indexnow-key");
    expect(info.key).toBe("abc123");
  });

  it("pingIndexNow busca a chave no conector e depois avisa a api.indexnow.org", async () => {
    const calls = stubFetch((url) => {
      if (url.includes("indexnow-key")) {
        return { body: { key: "abc123", key_location: "https://meusite.com.br/abc123.txt", host: "meusite.com.br" } };
      }
      return { body: {} };
    });
    const result = await pingIndexNow(site, ["https://meusite.com.br/artigo-novo/"]);

    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/indexnow-key");
    expect(calls[1].url).toBe("https://api.indexnow.org/indexnow");
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      host: "meusite.com.br",
      key: "abc123",
      keyLocation: "https://meusite.com.br/abc123.txt",
      urlList: ["https://meusite.com.br/artigo-novo/"],
    });
    expect(result.submitted).toBe(true);
  });

  it("lista vazia não faz nenhuma chamada de rede", async () => {
    const calls = stubFetch(() => ({ body: {} }));
    const result = await pingIndexNow(site, []);
    expect(calls.length).toBe(0);
    expect(result).toEqual({ submitted: false });
  });
});

describe("Páginas (wp/v2/pages)", () => {
  it("listPages bate em wp/v2/pages, não em posts", async () => {
    const calls = stubFetch(() => ({ body: [{ id: 5, link: "https://meusite.com.br/sobre/", title: { rendered: "Sobre" } }] }));
    const pages = await listPages(site, "Sobre");
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/pages?status=publish,draft&per_page=20&search=Sobre");
    expect(pages).toEqual([{ id: 5, title: "Sobre", url: "https://meusite.com.br/sobre/" }]);
  });

  it("createPage publica em wp/v2/pages sem categorias/tags", async () => {
    const calls = stubFetch(() => ({ body: { id: 9, link: "https://meusite.com.br/sobre/", status: "publish" } }));
    const r = await createPage(site, { title: "Sobre", content: "<p>Quem somos</p>", status: "publish" });
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/pages?context=edit");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ title: "Sobre", content: "<p>Quem somos</p>", status: "publish" });
    expect(r).toEqual({ id: 9, link: "https://meusite.com.br/sobre/", status: "publish" });
  });

  it("getPage bate em wp/v2/pages/{id}, não em posts", async () => {
    const calls = stubFetch(() => ({
      body: { id: 9, slug: "sobre", link: "https://meusite.com.br/sobre/", status: "publish", date: "2026-01-01", title: { raw: "Sobre" }, content: { raw: "<p>Quem somos</p>" } },
    }));
    const page = await getPage(site, 9);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/pages/9?context=edit");
    expect(page.title).toBe("Sobre");
    expect(page.contentRaw).toBe("<p>Quem somos</p>");
  });

  it("updatePage manda só os campos informados por POST", async () => {
    const calls = stubFetch(() => ({ body: { id: 9, link: "https://meusite.com.br/sobre/", status: "publish" } }));
    await updatePage(site, 9, { content: "<p>Novo texto</p>" });
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/pages/9?context=edit");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ content: "<p>Novo texto</p>" });
  });

  it("deletePage manda pra lixeira por padrão", async () => {
    const calls = stubFetch(() => ({ body: { id: 9, status: "trash" } }));
    const r = await deletePage(site, 9);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/pages/9?force=false");
    expect(calls[0].init.method).toBe("DELETE");
    expect(r).toEqual({ deleted: true });
  });
});

describe("getActiveTheme", () => {
  it("bate em themes?status=active e devolve o stylesheet do tema ativo", async () => {
    const calls = stubFetch(() => ({ body: [{ stylesheet: "twentytwentyfour", name: { rendered: "Twenty Twenty-Four" }, version: "1.2" }] }));
    const theme = await getActiveTheme(site);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/themes?status=active");
    expect(theme).toEqual({ stylesheet: "twentytwentyfour", name: "Twenty Twenty-Four", version: "1.2" });
  });

  it("sem tema ativo na resposta é erro claro", async () => {
    stubFetch(() => ({ body: [] }));
    await expect(getActiveTheme(site)).rejects.toThrow(/tema ativo/i);
  });
});

describe("setSiteIcon", () => {
  it("grava site_icon em wp/v2/settings", async () => {
    const calls = stubFetch(() => ({ body: { site_icon: 42 } }));
    const r = await setSiteIcon(site, 42);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/settings");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ site_icon: 42 });
    expect(r).toEqual({ siteIcon: 42 });
  });
});

describe("categorias (wp/v2/categories)", () => {
  it("listCategories busca por nome quando informado", async () => {
    const calls = stubFetch(() => ({ body: [{ id: 3, name: "Notícias", slug: "noticias", count: 12, parent: 0 }] }));
    const cats = await listCategories(site, "Notí");
    expect(calls[0].url).toContain("categories?per_page=100&orderby=count&order=desc&search=Not");
    expect(cats).toHaveLength(1);
  });

  it("createCategory manda nome, slug, pai e descrição quando informados", async () => {
    const calls = stubFetch(() => ({ body: { id: 9, name: "Reviews", slug: "reviews", count: 0, parent: 3 } }));
    await createCategory(site, { name: "Reviews", slug: "reviews", parentId: 3, description: "Análises de produto" });
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/categories");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      name: "Reviews",
      slug: "reviews",
      parent: 3,
      description: "Análises de produto",
    });
  });

  it("createCategory recusa nome vazio antes de chamar o servidor", async () => {
    const calls = stubFetch(() => ({ body: {} }));
    await expect(createCategory(site, { name: "  " })).rejects.toThrow(/nome da categoria/i);
    expect(calls).toHaveLength(0);
  });
});

describe("menus (wp/v2/menus, wp/v2/menu-items, wp/v2/menu-locations)", () => {
  it("listMenus lista os menus do site", async () => {
    const calls = stubFetch(() => ({ body: [{ id: 2, name: "Menu Principal", slug: "menu-principal" }] }));
    const menus = await listMenus(site);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/menus?per_page=100");
    expect(menus).toEqual([{ id: 2, name: "Menu Principal", slug: "menu-principal" }]);
  });

  it("createMenu cria um menu vazio pelo nome", async () => {
    const calls = stubFetch(() => ({ body: { id: 5, name: "Rodapé", slug: "rodape" } }));
    await createMenu(site, "Rodapé");
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/menus");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ name: "Rodapé" });
  });

  it("createMenu recusa nome vazio", async () => {
    const calls = stubFetch(() => ({ body: {} }));
    await expect(createMenu(site, "  ")).rejects.toThrow(/nome do menu/i);
    expect(calls).toHaveLength(0);
  });

  it("listMenuItems filtra por menus=<id> e decodifica o título", async () => {
    const calls = stubFetch(() => ({
      body: [{ id: 10, title: { rendered: "Notícias &amp; Reviews" }, url: "https://meusite.com.br/categoria/noticias/", type: "taxonomy", object: "category", object_id: 3, parent: 0, menu_order: 1 }],
    }));
    const items = await listMenuItems(site, 2);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/menu-items?menus=2&per_page=100");
    expect(items[0].title).toBe("Notícias & Reviews");
    expect(items[0].objectId).toBe(3);
  });

  it("createMenuItem custom exige url", async () => {
    const calls = stubFetch(() => ({ body: {} }));
    await expect(createMenuItem(site, { menuId: 2, title: "Contato", type: "custom" })).rejects.toThrow(/precisa de 'url'/i);
    expect(calls).toHaveLength(0);
  });

  it("createMenuItem taxonomy/post_type exige object_id", async () => {
    const calls = stubFetch(() => ({ body: {} }));
    await expect(createMenuItem(site, { menuId: 2, title: "Notícias", type: "taxonomy", object: "category" })).rejects.toThrow(/object_id/i);
    expect(calls).toHaveLength(0);
  });

  it("createMenuItem custom manda title/type/url/menus", async () => {
    const calls = stubFetch(() => ({
      body: { id: 11, title: { rendered: "Contato" }, url: "https://meusite.com.br/contato/", type: "custom", object: "custom", object_id: 0, parent: 0, menu_order: 2 },
    }));
    await createMenuItem(site, { menuId: 2, title: "Contato", type: "custom", url: "https://meusite.com.br/contato/", order: 2 });
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/menu-items");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      title: "Contato",
      type: "custom",
      status: "publish",
      menus: 2,
      url: "https://meusite.com.br/contato/",
      menu_order: 2,
    });
  });

  it("createMenuItem taxonomy manda object/object_id, sem url", async () => {
    const calls = stubFetch(() => ({
      body: { id: 12, title: { rendered: "Notícias" }, url: "https://meusite.com.br/categoria/noticias/", type: "taxonomy", object: "category", object_id: 3, parent: 0, menu_order: 0 },
    }));
    await createMenuItem(site, { menuId: 2, title: "Notícias", type: "taxonomy", object: "category", objectId: 3 });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      title: "Notícias",
      type: "taxonomy",
      status: "publish",
      menus: 2,
      object: "category",
      object_id: 3,
    });
  });

  it("listMenuLocations traduz o objeto {location: {...}} do core num array", async () => {
    const calls = stubFetch(() => ({
      body: { primary: { name: "Cabeçalho", description: "Menu do topo", menu: 2 }, footer: { name: "Rodapé", description: "Menu do rodapé", menu: 0 } },
    }));
    const locations = await listMenuLocations(site);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/menu-locations");
    expect(locations).toEqual([
      { location: "primary", name: "Cabeçalho", description: "Menu do topo", menuId: 2 },
      { location: "footer", name: "Rodapé", description: "Menu do rodapé", menuId: 0 },
    ]);
  });
});

describe("setMenuLocation (theme_mods via conector)", () => {
  it("lê o tema ativo, faz merge só de nav_menu_locations e grava por POST", async () => {
    const calls = stubFetch((url) => {
      if (url.includes("/themes?status=active")) {
        return { body: [{ stylesheet: "twentytwentyfour", name: "Twenty Twenty-Four" }] };
      }
      if (url.includes("plugin-options") && !url.includes("names")) {
        // é o POST — nunca deveria ter names na query
        return { body: {} };
      }
      if (url.includes("plugin-options?names=")) {
        return {
          body: {
            theme_mods_twentytwentyfour: {
              exists: true,
              value: { nav_menu_locations: { primary: 2 }, background_color: "#fff" },
            },
          },
        };
      }
      return {
        body: { theme_mods_twentytwentyfour: { saved: true, value: { nav_menu_locations: { primary: 2, footer: 5 }, background_color: "#fff" } } },
      };
    });

    const r = await setMenuLocation(site, "footer", 5);

    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/themes?status=active");
    expect(calls[1].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/plugin-options?names=theme_mods_twentytwentyfour");
    expect(calls[2].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/plugin-options");
    const sent = JSON.parse(String(calls[2].init.body));
    // primary (já salvo) preservado, footer (novo) adicionado — outras chaves do
    // theme_mods (background_color) não são tocadas pois o PHP faz array_merge
    // no nível de cima, mantendo o que já existia.
    expect(sent).toEqual({
      options: { theme_mods_twentytwentyfour: { nav_menu_locations: { primary: 2, footer: 5 } } },
      merge: true,
    });
    expect(r).toEqual({ location: "footer", menuId: 5 });
  });

  it("theme_mods ainda inexistente (site novo) não quebra — parte de um objeto vazio", async () => {
    const calls = stubFetch((url) => {
      if (url.includes("/themes?status=active")) return { body: [{ stylesheet: "minhaloja", name: "Minha Loja" }] };
      if (url.includes("plugin-options?names=")) return { body: { theme_mods_minhaloja: { exists: false, value: null } } };
      return { body: {} };
    });
    await setMenuLocation(site, "primary", 9);
    const sent = JSON.parse(String(calls[2].init.body));
    expect(sent.options.theme_mods_minhaloja).toEqual({ nav_menu_locations: { primary: 9 } });
  });

  it("option bloqueada pelo conector é um erro claro, sem tentar gravar", async () => {
    const calls = stubFetch((url) => {
      if (url.includes("/themes?status=active")) return { body: [{ stylesheet: "x", name: "X" }] };
      if (url.includes("plugin-options?names=")) return { body: { theme_mods_x: { blocked: true } } };
      return { body: {} };
    });
    await expect(setMenuLocation(site, "primary", 1)).rejects.toThrow(/bloqueada/i);
    expect(calls).toHaveLength(2); // não chegou a fazer o POST de gravação
  });
});

describe("sidebars/widgets (wp/v2/sidebars, wp/v2/widgets)", () => {
  it("listSidebars lista as áreas de widget do tema", async () => {
    const calls = stubFetch(() => ({ body: [{ id: "footer-1", name: "Rodapé 1", description: "" }] }));
    const sidebars = await listSidebars(site);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/sidebars");
    expect(sidebars).toEqual([{ id: "footer-1", name: "Rodapé 1", description: "" }]);
  });

  it("addBlockWidget manda id_base=block com o HTML em instance.raw.content", async () => {
    const calls = stubFetch(() => ({ body: { id: "block-9", sidebar: "footer-1" } }));
    const r = await addBlockWidget(site, "footer-1", "<p>© 2026 Meu Site</p>");
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/wp/v2/widgets");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      id_base: "block",
      sidebar: "footer-1",
      instance: { raw: { content: "<p>© 2026 Meu Site</p>" } },
    });
    expect(r).toEqual({ id: "block-9", sidebar: "footer-1" });
  });

  it("addBlockWidget recusa HTML vazio", async () => {
    const calls = stubFetch(() => ({ body: {} }));
    await expect(addBlockWidget(site, "footer-1", "   ")).rejects.toThrow(/conteúdo do widget/i);
    expect(calls).toHaveLength(0);
  });
});

describe("arquivos do tema (conector)", () => {
  it("listThemeFiles bate no namespace do conector com os tipos na query", async () => {
    const calls = stubFetch(() => ({ body: [{ path: "functions.php", bytes: 1200, modified: "2026-01-01T00:00:00+00:00" }] }));
    await listThemeFiles(site, ["php"]);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/theme-files?types=php");
  });

  it("listThemeFiles sem tipos não manda query string", async () => {
    const calls = stubFetch(() => ({ body: [] }));
    await listThemeFiles(site);
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/theme-files");
  });

  it("getThemeFile lê um arquivo pelo caminho", async () => {
    const calls = stubFetch(() => ({ body: { path: "style.css", content: "/* Theme Name: X */" } }));
    const file = await getThemeFile(site, "style.css");
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/theme-file?path=style.css");
    expect(file.content).toBe("/* Theme Name: X */");
  });

  it("404 vira mensagem pedindo pra instalar o conector, não um erro cru", async () => {
    stubFetch(() => ({ status: 404, body: { code: "rest_no_route" } }));
    await expect(listThemeFiles(site)).rejects.toThrow(/conector do PostMulti IA instalado/i);
  });

  it("updateThemeFile manda path e content por POST e devolve o conteúdo anterior para backup manual", async () => {
    const calls = stubFetch(() => ({
      body: { path: "functions.php", saved: true, previous_content: "<?php // versão antiga", syntax_checked: true },
    }));
    const r = await updateThemeFile(site, "functions.php", "<?php // versão nova");
    expect(calls[0].url).toBe("https://meusite.com.br/wp-json/postmulti/v1/theme-file");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ path: "functions.php", content: "<?php // versão nova" });
    expect(r).toEqual({ path: "functions.php", saved: true, previousContent: "<?php // versão antiga", syntaxChecked: true });
  });

  it("erro de sintaxe do conector chega como mensagem, sem o front achar que salvou", async () => {
    stubFetch(() => ({ status: 400, body: { code: "postmulti_syntax_error", message: "O PHP enviado tem erro de sintaxe" } }));
    await expect(updateThemeFile(site, "functions.php", "<?php função quebrada(")).rejects.toThrow(/sintaxe/i);
  });
});
