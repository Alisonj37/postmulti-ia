import { describe, it, expect } from "vitest";
import {
  MEDIA_LIMIT,
  addItems,
  inferKind,
  makeItem,
  removeItems,
  sortByNewest,
  bestUrl,
  withoutCopy,
  storedKeysOf,
  attachCopy,
  renameItem,
  moveToFolder,
  listFolders,
  suggestFileName,
  TITLE_MAX,
  FOLDER_MAX,
  type MediaItem,
} from "../../cf-shared/mediaLibrary";
import { extensionFor, formatBytes, makeObjectKey, putBase64ToBucket, MAX_COPY_BYTES } from "../../cf-shared/mediaStore";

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

  it("guarda a pasta informada, e descarta pasta em branco", () => {
    expect(makeItem({ url: "https://x/1.png", folder: "  Frutas em Cena  " }).folder).toBe("Frutas em Cena");
    expect(makeItem({ url: "https://x/1.png", folder: "   " }).folder).toBeUndefined();
    expect(makeItem({ url: "https://x/1.png" }).folder).toBeUndefined();
  });
});

describe("cópias no armazenamento próprio", () => {
  it("bestUrl prefere a cópia guardada", () => {
    const item = { ...makeItem({ url: "https://origem/x.png" }), storedUrl: "https://app/media/a/b.png" };
    expect(bestUrl(item)).toBe("https://app/media/a/b.png");
  });

  it("bestUrl cai na origem quando não há cópia", () => {
    expect(bestUrl(makeItem({ url: "https://origem/x.png" }))).toBe("https://origem/x.png");
  });

  it("withoutCopy lista só o que ainda depende da origem", () => {
    const a = makeItem({ url: "https://o/1.png" });
    const b = { ...makeItem({ url: "https://o/2.png" }), storedUrl: "https://app/media/2.png" };
    expect(withoutCopy([a, b]).map((i) => i.id)).toEqual([a.id]);
  });

  it("storedKeysOf devolve as chaves dos itens que vão ser apagados", () => {
    // Sem isso o objeto ficaria órfão no bucket, ocupando espaço sem ninguém
    // conseguir alcançá-lo — a chave só existia no registro apagado.
    const a = { ...makeItem({ url: "https://o/1.png" }), storedKey: "2026-07-30/aaa.png" };
    const b = makeItem({ url: "https://o/2.png" });
    expect(storedKeysOf([a, b], [a.id, b.id])).toEqual(["2026-07-30/aaa.png"]);
  });

  it("attachCopy marca só o item alvo", () => {
    const a = makeItem({ url: "https://o/1.png" });
    const b = makeItem({ url: "https://o/2.png" });
    const r = attachCopy([a, b], b.id, { storedKey: "k", storedUrl: "https://app/media/k", bytes: 10 });
    expect(r[0].storedUrl).toBeUndefined();
    expect(r[1].storedUrl).toBe("https://app/media/k");
  });
});

describe("mediaStore", () => {
  it("o tipo declarado vence a extensão da URL", () => {
    // Vários geradores devolvem .png no caminho servindo um webp de verdade.
    expect(extensionFor("image/webp", "https://x/a.png")).toBe("webp");
  });

  it("sem tipo declarado, usa a extensão da URL", () => {
    expect(extensionFor(null, "https://x/a.mp4?v=2")).toBe("mp4");
  });

  it("sem tipo nem extensão, decide pela família do conteúdo", () => {
    expect(extensionFor("video/x-desconhecido", "https://x/abc")).toBe("mp4");
    expect(extensionFor(null, "https://x/abc")).toBe("png");
  });

  it("a chave é imprevisível e organizada por data", () => {
    // A rota que serve os arquivos é pública por necessidade; o que protege o
    // acervo é a chave não ser adivinhável.
    const a = makeObjectKey("png");
    const b = makeObjectKey("png");
    expect(a).not.toBe(b);
    expect(a).toMatch(/^\d{4}-\d{2}-\d{2}\/[a-z0-9]{12,}\.png$/);
  });

  it("formatBytes encurta sem casas desnecessárias", () => {
    expect(formatBytes(900)).toBe("900 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3 * 1048576)).toBe("3.0 MB");
    expect(formatBytes(undefined)).toBe("");
  });
});

describe("putBase64ToBucket", () => {
  // "hi" em base64 — pequeno de propósito, só para checar decodificação e roteamento.
  const HI_B64 = "aGk=";

  function fakeBucket() {
    const puts: { key: string; bytes: number; contentType?: string }[] = [];
    return {
      puts,
      put: async (key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }) => {
        puts.push({ key, bytes: (value as ArrayBuffer).byteLength, contentType: options?.httpMetadata?.contentType });
      },
      get: async () => null,
      delete: async () => {},
    };
  }

  it("decodifica e grava os bytes exatos no bucket", async () => {
    const bucket = fakeBucket();
    const r = await putBase64ToBucket(bucket, HI_B64, "image/png", "https://app.exemplo");
    expect(bucket.puts).toHaveLength(1);
    expect(bucket.puts[0].bytes).toBe(2); // "hi" tem 2 bytes
    expect(r.bytes).toBe(2);
    expect(r.contentType).toBe("image/png");
  });

  it("aceita o prefixo data: URI e usa só a parte depois da vírgula", async () => {
    const bucket = fakeBucket();
    const r = await putBase64ToBucket(bucket, `data:image/png;base64,${HI_B64}`, "image/png", "https://app.exemplo");
    expect(r.bytes).toBe(2);
  });

  it("a URL devolvida usa a extensão do tipo declarado, não uma adivinhada", async () => {
    const bucket = fakeBucket();
    const r = await putBase64ToBucket(bucket, HI_B64, "image/webp", "https://app.exemplo/");
    expect(r.url).toMatch(/^https:\/\/app\.exemplo\/media\/\d{4}-\d{2}-\d{2}\/[a-z0-9]+\.webp$/);
  });

  it("base64 inválido é erro claro, não um buffer corrompido salvo em silêncio", async () => {
    const bucket = fakeBucket();
    await expect(putBase64ToBucket(bucket, "isto não é base64 !!!", "image/png", "https://a")).rejects.toThrow(/base64 válido/i);
    expect(bucket.puts).toHaveLength(0);
  });

  it("conteúdo vazio é recusado — um objeto de 0 bytes no bucket não ajudaria ninguém", async () => {
    const bucket = fakeBucket();
    await expect(putBase64ToBucket(bucket, "", "image/png", "https://a")).rejects.toThrow(/vazio/i);
  });

  it("acima do limite é recusado antes de gravar, com o tamanho na mensagem", async () => {
    const bucket = fakeBucket();
    // Um base64 de tamanho conhecido acima do teto, sem montar um arquivo real de 100MB+.
    const grandeDemais = "A".repeat(Math.ceil((MAX_COPY_BYTES + 1024) / 3) * 4);
    await expect(putBase64ToBucket(bucket, grandeDemais, "image/png", "https://a")).rejects.toThrow(/Arquivo grande demais/i);
    expect(bucket.puts).toHaveLength(0);
  });

  it("sem tipo declarado, cai no padrão em vez de travar", async () => {
    const bucket = fakeBucket();
    const r = await putBase64ToBucket(bucket, HI_B64, "", "https://a");
    expect(r.contentType).toBe("application/octet-stream");
  });
});

// ─────────────────────────────────────────── renomear e baixar

const item = (over: Partial<MediaItem> = {}): MediaItem => ({
  id: "i1",
  url: "https://cdn.exemplo/uploads/1786043433559.mp4",
  kind: "video",
  createdAt: "2026-08-07T00:00:00.000Z",
  ...over,
});

describe("renameItem", () => {
  it("troca o título só do item pedido", () => {
    const list = [item(), item({ id: "i2", title: "outro" })];
    const next = renameItem(list, "i1", "Depoimento do cliente");
    expect(next[0].title).toBe("Depoimento do cliente");
    expect(next[1].title).toBe("outro");
  });

  it("título vazio volta ao estado 'sem título' em vez de virar string vazia", () => {
    const next = renameItem([item({ title: "tinha nome" })], "i1", "   ");
    expect(next[0].title).toBeUndefined();
  });

  it("corta o título no limite, para não inflar o registro do acervo inteiro", () => {
    const next = renameItem([item()], "i1", "a".repeat(300));
    expect(next[0].title).toHaveLength(TITLE_MAX);
  });

  it("id desconhecido não mexe em nada", () => {
    const list = [item({ title: "intacto" })];
    expect(renameItem(list, "nao-existe", "x")[0].title).toBe("intacto");
  });
});

describe("moveToFolder", () => {
  it("move só o item pedido para a pasta", () => {
    const list = [item(), item({ id: "i2", folder: "outro projeto" })];
    const next = moveToFolder(list, "i1", "Frutas em Cena");
    expect(next[0].folder).toBe("Frutas em Cena");
    expect(next[1].folder).toBe("outro projeto");
  });

  it("pasta vazia tira o item de qualquer pasta, em vez de virar string vazia", () => {
    const next = moveToFolder([item({ folder: "tinha pasta" })], "i1", "   ");
    expect(next[0].folder).toBeUndefined();
  });

  it("corta o nome da pasta no limite", () => {
    const next = moveToFolder([item()], "i1", "a".repeat(200));
    expect(next[0].folder).toHaveLength(FOLDER_MAX);
  });

  it("id desconhecido não mexe em nada", () => {
    const list = [item({ folder: "intacta" })];
    expect(moveToFolder(list, "nao-existe", "x")[0].folder).toBe("intacta");
  });
});

describe("listFolders", () => {
  it("lista as pastas em uso, sem repetir e em ordem alfabética", () => {
    const list = [
      item({ id: "i1", folder: "Frutas em Cena" }),
      item({ id: "i2", folder: "Lançamento X" }),
      item({ id: "i3", folder: "Frutas em Cena" }),
      item({ id: "i4" }), // sem pasta
    ];
    expect(listFolders(list)).toEqual(["Frutas em Cena", "Lançamento X"]);
  });

  it("acervo sem pasta nenhuma devolve lista vazia", () => {
    expect(listFolders([item(), item({ id: "i2" })])).toEqual([]);
  });
});

describe("suggestFileName", () => {
  it("usa o título como nome, mantendo a extensão do arquivo", () => {
    expect(suggestFileName(item({ title: "Depoimento do cliente" }))).toBe("depoimento-do-cliente.mp4");
  });

  it("tira acento e pontuação — nome de arquivo não é frase", () => {
    expect(suggestFileName(item({ title: "Promoção: 50% à vista!" }))).toBe("promocao-50-a-vista.mp4");
  });

  it("sem título, aproveita o nome do arquivo de origem", () => {
    expect(suggestFileName(item())).toBe("1786043433559.mp4");
  });

  it("ignora query string ao ler a extensão", () => {
    expect(suggestFileName(item({ url: "https://cdn/x/foto.png?v=2&t=abc", kind: "image" }))).toBe("foto.png");
  });

  it("sem extensão na URL, usa a padrão do tipo", () => {
    expect(suggestFileName(item({ url: "https://cdn/x/abc", kind: "image", title: "Capa" }))).toBe("capa.png");
    expect(suggestFileName(item({ url: "https://cdn/x/abc", kind: "audio", title: "Narração" }))).toBe("narracao.mp3");
  });

  it("prefere a cópia guardada — é dela que os bytes saem no download", () => {
    const withCopy = item({ storedUrl: "https://app.exemplo/media/abc.webm", title: "Corte final" });
    expect(suggestFileName(withCopy)).toBe("corte-final.webm");
  });
});
