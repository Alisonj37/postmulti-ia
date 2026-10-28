import { afterEach, expect, it, vi } from "vitest";
import { openaiNarration } from "../../cf-shared/openaiNarration";
afterEach(() => vi.unstubAllGlobals());
const alignment = { duration: 2, words: [{ word: "Olá", start: 0.1, end: 0.6 }, { word: "mundo", start: 0.7, end: 1.8 }] };
it("alinha as legendas ao MP3 gerado e usa a voz correspondente", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1,2,3])))
    .mockResolvedValueOnce(new Response(JSON.stringify(alignment)));
  vi.stubGlobal("fetch", fetcher);
  const result = await openaiNarration("Olá mundo", "antonio", "test-key");
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ model: "tts-1", voice: "onyx" });
  expect(fetcher.mock.calls[1][1].body.get("timestamp_granularities[]")).toBe("word");
  expect(result.captions).toEqual([{texto:"Olá mundo",inicio:0.1,fim:1.8}]);
  expect(result).toMatchObject({ provider:"openai", paidCreditsRequired:true, seconds:2 });
});
it.each([401,429,500])("propaga HTTP %s sem expor corpo ou chave", async(status) => {
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response("secret-provider-details",{status})));
  await expect(openaiNarration("Olá", "francisca", "test-key")).rejects.toThrow(`HTTP ${status}`);
});
it("não anuncia legendas quando a transcrição não traz palavras",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(new Response(new Uint8Array([1])))
    .mockResolvedValueOnce(new Response(JSON.stringify({duration:2,words:[]}))));
  await expect(openaiNarration("Olá","francisca","test-key")).rejects.toThrow("marcações");
});
