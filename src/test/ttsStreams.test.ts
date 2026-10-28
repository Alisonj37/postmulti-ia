import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { readTtsStreams, withTtsDeadline } from "../../workers/hyperframes/container/ttsStreams.mjs";
describe("streams da voz",()=>{
  it("aceita o fechamento normal dos metadados usado por msedge-tts 2.0.7",async()=>{
    const audio=new PassThrough(), metadata=new PassThrough();
    audio.once("close",()=>metadata.destroy());
    const pending=readTtsStreams(audio,metadata);
    metadata.write("marcação");audio.end("mp3");
    expect(await pending).toEqual({mp3:Buffer.from("mp3"),metadata:"marcação"});
  });
  it("aguarda metadados mesmo se o áudio já terminou",async()=>{
    const audio=new PassThrough(), metadata=new PassThrough();
    let done=false;
    const pending=readTtsStreams(audio,metadata).then(r=>{done=true;return r;});
    audio.end(Buffer.from("mp3"));
    await new Promise(r=>setImmediate(r));
    expect(done).toBe(false);
    metadata.end("marcação");
    expect(await pending).toEqual({mp3:Buffer.from("mp3"),metadata:"marcação"});
  });
  it("rejeita stream interrompido mesmo com bytes parciais",async()=>{
    const audio=new PassThrough(), metadata=new PassThrough();
    const pending=readTtsStreams(audio,metadata);
    const rejected=expect(pending).rejects.toThrow();
    audio.write("partial");audio.destroy();metadata.end();
    await rejected;
  });
  it("propaga erro dos metadados",async()=>{
    const audio=new PassThrough(), metadata=new PassThrough();
    const pending=readTtsStreams(audio,metadata);
    const rejected=expect(pending).rejects.toThrow("socket");
    audio.end("mp3");metadata.destroy(new Error("socket"));
    await rejected;
  });
  it("o prazo inclui a conexão e limpa o timer ao terminar",async()=>{
    vi.useFakeTimers();
    try {
      const close=vi.fn();
      const pending=withTtsDeadline(()=>new Promise(()=>{}),1000,close);
      const rejected=expect(pending).rejects.toThrow("não respondeu");
      await vi.advanceTimersByTimeAsync(1000);await rejected;
      expect(close).toHaveBeenCalledOnce();
      await expect(withTtsDeadline(async()=>"ok",1000,close)).resolves.toBe("ok");
      expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });
});
