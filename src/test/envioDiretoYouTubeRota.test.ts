import { describe, it, expect, vi, afterEach } from "vitest";
import { onRequest } from "../../functions/api/youtube-publish";
import { signSession } from "../../cf-shared/session";
import { criarConta, liberarConta } from "../../cf-shared/contas";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { chaveDoUso, mesDe, LIMITES } from "../../cf-shared/limitesDoPlano";

// O servidor, no envio direto, só faz o que exige segredo: renovar o token e
// abrir a sessão. Estes testes olham o que ele manda ao Google — e o que ele
// NÃO faz: baixar vídeo nenhum.

const SESSAO = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=xyz";
type Chamada = { url: string; init?: RequestInit };
let chamadas: Chamada[] = [];

function google() {
  chamadas = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    chamadas.push({ url: String(url), init });
    if (String(url).includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "at-1", expires_in: 3600 }), { status: 200 });
    }
    if (String(url).includes("/upload/youtube/v3/videos")) {
      return new Response("{}", { status: 200, headers: { location: SESSAO } });
    }
    if (String(url).includes("/thumbnails/")) return new Response("{}", { status: 200 });
    return new Response("inesperado", { status: 500 });
  }));
}

afterEach(() => vi.unstubAllGlobals());

async function ambiente() {
  const dados = new Map<string, string>();
  dados.set("youtube_accounts", JSON.stringify([{ id: "yt-1", label: "SmartphoneCerto", clientId: "c", clientSecret: "s", refreshToken: "r" }]));
  const kv = {
    dados,
    get: async (k: string) => dados.get(k) ?? null,
    put: async (k: string, v: string) => void dados.set(k, v),
    delete: async (k: string) => void dados.delete(k),
    list: async () => ({ keys: [] }),
  };
  return { kv, env: { APP_PASSWORD: "senha", PMIA_KV: kv }, token: await signSession("senha", 3600) };
}

const pedido = (token: string, corpo: unknown) =>
  new Request("https://multipost-ai-suite.pages.dev/api/youtube-publish", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });

describe("iniciar", () => {
  it("abre a sessão declarando a origem do aplicativo e devolve o endereço", async () => {
    google();
    const { env, token } = await ambiente();

    const r = await onRequest({
      request: pedido(token, { action: "iniciar", accountId: "yt-1", title: "T", contentType: "video/mp4", tamanho: 250_000_000 }),
      env,
    } as never);

    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, uploadUrl: SESSAO });

    const ini = chamadas.find((c) => c.url.includes("/upload/youtube/v3/videos"))!;
    const h = new Headers(ini.init?.headers);
    // Sem a origem, o Google recusaria o envio do navegador (CORS).
    expect(h.get("origin")).toBe("https://multipost-ai-suite.pages.dev");
    expect(h.get("x-upload-content-length")).toBe("250000000");
    expect(h.get("x-upload-content-type")).toBe("video/mp4");
  });

  it("aceita vídeo bem acima dos 95 MB do caminho antigo", async () => {
    google();
    const { env, token } = await ambiente();
    const r = await onRequest({
      request: pedido(token, { action: "iniciar", accountId: "yt-1", title: "T", contentType: "video/mp4", tamanho: 2 * 1024 ** 3 }),
      env,
    } as never);
    expect(r.status).toBe(200);
  });

  it("não baixa vídeo nenhum — os bytes não passam pelo servidor", async () => {
    google();
    const { env, token } = await ambiente();
    await onRequest({
      request: pedido(token, { action: "iniciar", accountId: "yt-1", title: "T", contentType: "video/mp4", tamanho: 10 }),
      env,
    } as never);
    const hosts = chamadas.map((c) => new URL(c.url).host);
    expect(hosts.every((h) => h === "oauth2.googleapis.com" || h === "www.googleapis.com")).toBe(true);
  });

  it("recusa arquivo que não é vídeo", async () => {
    google();
    const { env, token } = await ambiente();
    const r = await onRequest({
      request: pedido(token, { action: "iniciar", accountId: "yt-1", title: "T", contentType: "image/png", tamanho: 10 }),
      env,
    } as never);
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/precisa ser um vídeo/);
  });
});

describe("concluir", () => {
  it("registra o vídeo no histórico com o link", async () => {
    google();
    const { env, token, kv } = await ambiente();

    const r = await onRequest({
      request: pedido(token, { action: "concluir", accountId: "yt-1", title: "T", videoId: "abc" }),
      env,
    } as never);

    expect(await r.json()).toMatchObject({ ok: true, videoId: "abc", url: "https://www.youtube.com/watch?v=abc" });
    const hist = JSON.parse(kv.dados.get("youtube_post_history") || "[]");
    expect(hist[0]).toMatchObject({ videoId: "abc", accountLabel: "SmartphoneCerto" });
  });

  it("uma falha do navegador vira linha de erro no histórico", async () => {
    google();
    const { env, token, kv } = await ambiente();
    await onRequest({
      request: pedido(token, { action: "concluir", accountId: "yt-1", title: "T", error: "a conexão caiu" }),
      env,
    } as never);
    const hist = JSON.parse(kv.dados.get("youtube_post_history") || "[]");
    expect(hist[0]).toMatchObject({ error: "a conexão caiu" });
  });
});

describe("o caminho antigo, por link, continua de pé", () => {
  it("sem ação e sem videoUrl, recusa como antes", async () => {
    google();
    const { env, token } = await ambiente();
    const r = await onRequest({ request: pedido(token, { accountId: "yt-1", title: "T" }), env } as never);
    expect(r.status).toBe(400);
  });
});

describe("o limite do plano vale para o envio direto", () => {
  async function cliente(plano: string) {
    const dados = new Map<string, string>();
    const kv = {
      dados,
      get: async (k: string) => dados.get(k) ?? null,
      put: async (k: string, v: string) => void dados.set(k, v),
      delete: async (k: string) => void dados.delete(k),
      list: async ({ prefix }: { prefix: string }) => ({ keys: [...dados.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }),
    };
    const r = await criarConta(kv, { email: "c@x.com", senha: "senha-do-cliente" });
    const conta = await liberarConta(kv, r.conta!, { dias: 30, plano });
    const doCliente = kvDaConta(kv, conta.id)!;
    await doCliente.put("youtube_accounts", JSON.stringify([{ id: "yt-1", label: "L", clientId: "c", clientSecret: "s", refreshToken: "r" }]));
    const env = { APP_PASSWORD: "senha", PMIA_CONTAS: "true", PMIA_DONO_EMAIL: "dono@x.com", PMIA_KV: kv };
    return { env, doCliente, token: await signSession("senha", 3600, conta.id) };
  }

  it("concluir conta a publicação no mês do cliente", async () => {
    google();
    const { env, doCliente, token } = await cliente("free");
    await onRequest({ request: pedido(token, { action: "concluir", accountId: "yt-1", title: "T", videoId: "abc" }), env } as never);
    const uso = JSON.parse((await doCliente.get(chaveDoUso(mesDe())))!);
    expect(uso.posts.youtube).toBe(1);
  });

  it("iniciar recusa quem já estourou o mês — antes de ele gastar minutos enviando", async () => {
    google();
    const { env, doCliente, token } = await cliente("free");
    await doCliente.put(chaveDoUso(mesDe()), JSON.stringify({ posts: { youtube: LIMITES.free.posts }, ia: 0 }));

    const r = await onRequest({
      request: pedido(token, { action: "iniciar", accountId: "yt-1", title: "T", contentType: "video/mp4", tamanho: 10 }),
      env,
    } as never);

    expect(r.status).toBe(429);
    expect(chamadas.some((c) => c.url.includes("/upload/youtube"))).toBe(false);
  });
});
