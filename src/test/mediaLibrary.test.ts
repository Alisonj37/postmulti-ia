import { describe, it, expect } from "vitest";
import {
  MEDIA_LIMIT,
  addItems,
  inferKind,
  makeItem,
  removeItems,
  sortByNewest,
  type MediaItem,
} from "../../cf-shared/mediaLibrary";

describe("inferKind", () => {
  it("reconhece vídeo por extensão e por caminho", () => {
    expect(inferKind("https://x/y.mp4")).toBe("video");
    expect(inferKind("https://res.cloudinary.com/c/video/upload/abc")).toBe("video");
  });

  it("reconhece áudio", () => {
    expect(inferKind("https://x/fala.mp3")).toBe("audio");
  });

  it("reconhece imagem, inclusive com query na URL", () => {
    expect(inferKind("https://x/y.png?w=1080")).toBe("image");
    expect(inferKind("https://files.markupgo.com/abc.jpeg")).toBe("image");
  });

  it("sem pista, assume imagem — o palpite menos danoso", () => {
    expect(inferKind("https://x/abc123")).toBe("image");
  });
});

describe("addItems", () => {
  const base: MediaItem[] = [];

  it("adiciona os novos no topo", () => {
    const r = addItems(base, [{ url: "https://x/1.png" }, { url: "https://x/2.png" }]);
    expect(r).toHaveLength(2);
    expect(r[0].url).toBe("https://x/1.png");
  });

  it("não duplica a mesma URL — regerar devolve o mesmo endereço", () => {
    const first = addItems(base, [{ url: "https://x/1.png" }]);
    const second = addItems(first, [{ url: "https://x/1.png" }]);
    expect(second).toHaveLength(1);
    expect(second).toBe(first);
  });

  it("descarta URL vazia", () => {
    expect(addItems(base, [{ url: "   " }])).toHaveLength(0);
  });

  it("ignora duplicatas dentro do mesmo lote", () => {
    const r = addItems(base, [{ url: "https://x/1.png" }, { url: "https://x/1.png" }]);
    expect(r).toHaveLength(1);
  });

  it("respeita o teto, cortando os mais antigos", () => {
    const many: MediaItem[] = Array.from({ length: MEDIA_LIMIT }, (_, i) =>
      makeItem({ url: `https://x/old-${i}.png` }),
    );
    const r = addItems(many, [{ url: "https://x/novo.png" }]);
    expect(r).toHaveLength(MEDIA_LIMIT);
    expect(r[0].url).toBe("https://x/novo.png");
    expect(r.some((i) => i.url === `https://x/old-${MEDIA_LIMIT - 1}.png`)).toBe(false);
  });

  it("preserva o tipo informado em vez de deduzir", () => {
    const r = addItems(base, [{ url: "https://x/abc", kind: "video" }]);
    expect(r[0].kind).toBe("video");
  });
});

describe("removeItems", () => {
  it("apaga só os ids pedidos", () => {
    const list = addItems([], [{ url: "https://x/1.png" }, { url: "https://x/2.png" }]);
    const r = removeItems(list, [list[0].id]);
    expect(r).toHaveLength(1);
    expect(r[0].url).toBe("https://x/2.png");
  });

  it("id inexistente não mexe no acervo", () => {
    const list = addItems([], [{ url: "https://x/1.png" }]);
    expect(removeItems(list, ["nao-existe"])).toHaveLength(1);
  });
});

describe("sortByNewest", () => {
  it("põe o mais recente primeiro", () => {
    const older = { ...makeItem({ url: "https://x/a.png" }), createdAt: "2026-01-01T00:00:00.000Z" };
    const newer = { ...makeItem({ url: "https://x/b.png" }), createdAt: "2026-06-01T00:00:00.000Z" };
    expect(sortByNewest([older, newer])[0].url).toBe("https://x/b.png");
  });

  it("não altera a lista recebida", () => {
    const list = [makeItem({ url: "https://x/a.png" })];
    const copy = [...list];
    sortByNewest(list);
    expect(list).toEqual(copy);
  });
});

describe("makeItem", () => {
  it("gera ids distintos", () => {
    const a = makeItem({ url: "https://x/1.png" });
    const b = makeItem({ url: "https://x/2.png" });
    expect(a.id).not.toBe(b.id);
  });

  it("limpa espaços da URL e descarta título em branco", () => {
    const item = makeItem({ url: "  https://x/1.png  ", title: "   " });
    expect(item.url).toBe("https://x/1.png");
    expect(item.title).toBeUndefined();
  });
});
