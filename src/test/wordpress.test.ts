import { describe, it, expect, vi, afterEach } from "vitest";
import {
  basicAuthHeader,
  createPost,
  describeWpError,
  normalizeSiteUrl,
  resolveTermIds,
  wpEndpoint,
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
