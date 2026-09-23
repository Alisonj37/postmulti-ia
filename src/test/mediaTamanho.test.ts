import { describe, it, expect } from "vitest";
import { onRequest } from "../../functions/media/[[path]]";

// O HEAD da /media informa o tamanho. É por ele que a publicação no YouTube
// decide entre o caminho pelo servidor (até ~95 MB) e o envio direto do
// navegador.

function bucket(tamanho: number) {
  return {
    get: async () => ({
      size: tamanho,
      body: new ReadableStream(),
      writeHttpMetadata: (h: Headers) => h.set("Content-Type", "video/mp4"),
    }),
  };
}

describe("/media informa o tamanho", () => {
  it("no HEAD", async () => {
    const r = await onRequest({
      request: new Request("https://app.x/media/hf/v.mp4", { method: "HEAD" }),
      env: { PMIA_MEDIA: bucket(250_000_000) },
      params: { path: ["hf", "v.mp4"] },
    } as never);
    expect(r.headers.get("content-length")).toBe("250000000");
  });
});
