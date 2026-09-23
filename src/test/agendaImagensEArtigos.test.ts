import { describe, expect, it } from "vitest";
import { FORMATO_DA_REDE, formatoParaGerador, postsSemImagem } from "../../cf-shared/weekPlan";
import { aindaAgendado, postsAgendadosDaZernio } from "../../cf-shared/agendadosDaZernio";
import { juntarArtigos } from "../../cf-shared/artigosPublicados";

describe("formato da imagem por rede", () => {
  it("cada rede recebe o formato em que ela mostra a imagem sem cortar", () => {
    expect(FORMATO_DA_REDE.instagram).toBe("4:5");
    expect(FORMATO_DA_REDE.facebook).toBe("4:5");
    expect(FORMATO_DA_REDE.linkedin).toBe("1:1");
    expect(FORMATO_DA_REDE.tiktok).toBe("9:16");
    expect(FORMATO_DA_REDE.x).toBe("16:9");
    expect(FORMATO_DA_REDE.pinterest).toBe("2:3");
  });

  it("o Seedream não faz 2:3: cai no 9:16; os outros geradores mantêm", () => {
    expect(formatoParaGerador("2:3", "seedream")).toBe("9:16");
    expect(formatoParaGerador("2:3", "cloudflare")).toBe("2:3");
    expect(formatoParaGerador("4:5", "seedream")).toBe("4:5");
  });

  it("nenhum post vai só com texto — de nenhuma rede", () => {
    const faltando = postsSemImagem([
      { channel: "facebook", imageUrl: "https://i/1.jpg" },
      { channel: "linkedin" },
      { channel: "x", imageUrl: "" },
    ]);
    expect(faltando.map((p) => p.channel)).toEqual(["linkedin", "x"]);
  });
});

describe("posts já agendados na Zernio aparecem na grade", () => {
  const inicio = new Date("2026-09-21T03:00:00Z");
  const fim = new Date("2026-09-28T03:00:00Z");

  it("um post com várias redes vira um cartão por rede; fora da semana e com falha ficam de fora", () => {
    const r = postsAgendadosDaZernio(
      {
        posts: [
          {
            _id: "a",
            content: "Post agendado",
            status: "scheduled",
            scheduledFor: "2026-09-24T14:00:00Z",
            platforms: [{ platform: "instagram" }, { platform: "twitter" }],
          },
          { _id: "b", content: "semana que vem", status: "scheduled", scheduledFor: "2026-09-30T14:00:00Z", platform: "facebook" },
          { _id: "c", content: "falhou", status: "failed", scheduledFor: "2026-09-24T15:00:00Z", platform: "facebook" },
        ],
      },
      inicio,
      fim,
    );
    expect(r.map((x) => x.channel)).toEqual(["instagram", "x"]);
    expect(r[0].at).toBe("2026-09-24T14:00:00.000Z");
  });

  it("post já publicado não aparece como agendado — nem o que saiu numa rede e segue na fila de outra", () => {
    const r = postsAgendadosDaZernio(
      [
        { _id: "pub", content: "Julien", status: "published", scheduledFor: "2026-09-22T23:13:00Z", platform: "instagram" },
        {
          _id: "parcial",
          content: "Episódio 16",
          status: "scheduled",
          scheduledFor: "2026-09-24T12:01:00Z",
          platforms: [
            { platform: "instagram", status: "published" },
            { platform: "facebook", status: "scheduled" },
          ],
        },
        { _id: "rasc", content: "rascunho", status: "draft", scheduledFor: "2026-09-24T12:00:00Z", platform: "linkedin" },
        { _id: "semdata", content: "publicado sem agendamento", status: "published", publishedAt: "2026-09-23T10:00:00Z", platform: "tiktok" },
      ],
      inicio,
      fim,
    );
    expect(r.map((x) => `${x.channel}`)).toEqual(["facebook"]);
  });

  it("classifica os status", () => {
    expect(aindaAgendado("scheduled")).toBe(true);
    expect(aindaAgendado("pending")).toBe(true);
    expect(aindaAgendado("published")).toBe(false);
    expect(aindaAgendado("failed")).toBe(false);
    expect(aindaAgendado("")).toBe(false);
  });

  it("aceita a resposta como lista pura ou vazia", () => {
    expect(postsAgendadosDaZernio([], inicio, fim)).toEqual([]);
    expect(postsAgendadosDaZernio(null, inicio, fim)).toEqual([]);
  });
});

describe("lista de artigos publicados", () => {
  it("junta o histórico com os lidos do site sem repetir, e o histórico vence (tem resumo e imagem)", () => {
    const r = juntarArtigos(
      [{ id: "h1", siteId: "s", title: "Artigo A", url: "https://site.test/a/", excerpt: "resumo", origem: "mcp", createdAt: "2026-09-23T11:00:00Z" }],
      [
        { id: "s-1", siteId: "s", title: "Artigo A", url: "https://site.test/a", origem: "site", createdAt: "2026-09-23T11:00:00" },
        { id: "s-2", siteId: "s", title: "Artigo B", url: "https://site.test/b", origem: "site", createdAt: "2026-09-22T11:00:00" },
      ],
    );
    expect(r.map((a) => a.id)).toEqual(["h1", "s-2"]);
    expect(r[0].excerpt).toBe("resumo");
  });
});

import { readFileSync } from "node:fs";

describe("artigo publicado pelo MCP entra no histórico", () => {
  it("publish_article grava no mesmo histórico da tela (chamada, não só o import)", () => {
    const mw = readFileSync("functions/_middleware.ts", "utf-8");
    const corpo = mw.slice(mw.indexOf("async function toolPublishArticle("), mw.indexOf("async function toolPublishArticle(") + 12000);
    expect(corpo).toMatch(/await recordHistory\(env\.PMIA_KV, "wordpress_post_history", \{/);
    expect(corpo).toContain('origem: "mcp"');
  });
});
