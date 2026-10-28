import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStudioNarration } from "../hooks/useStudioNarration";
import { generateNarration, type Narration } from "../services/hyperframesService";
vi.mock("../services/hyperframesService", () => ({ generateNarration: vi.fn() }));
const voice = (): Narration => ({url:"https://cdn.example.com/voice.mp3",seconds:2,bytes:500,captions:[{texto:"Olá mundo",inicio:0,fim:2}],textUsed:"Olá mundo"});
const api = vi.mocked(generateNarration);
beforeEach(() => { api.mockReset(); });
afterEach(cleanup);
function setup() {
  const epoch = {current:0};
  return {...renderHook(({text, speaker, duration}) => useStudioNarration(text,speaker,duration,epoch), {
    initialProps:{text:"Olá mundo",speaker:"francisca",duration:10},
  }), epoch};
}
describe("narração do Studio", () => {
  it("não fica pronta quando a geração falha, e expõe o motivo", async () => {
    api.mockRejectedValue(new Error("Edge indisponível"));
    const {result} = setup();
    let failure: unknown;
    await act(async () => { try { await result.current.generate("Olá mundo","francisca",10); } catch (error) { failure=error; } });
    expect(failure).toBeInstanceOf(Error);
    expect(result.current.ready).toBe(false);
    expect(result.current.error).toBe("Edge indisponível");
    expect(result.current.busy).toBe(false);
  });
  it.each(["text","speaker","duration"])("invalida voz e legendas quando %s muda", async (field) => {
    api.mockResolvedValue(voice());
    const {result,rerender} = setup();
    await act(async () => { await result.current.generate("Olá mundo","francisca",10); });
    expect(result.current.ready).toBe(true);
    rerender({text:"Olá mundo",speaker:"francisca",duration:10,...{[field]:field === "duration" ? 20 : "Outro"}});
    expect(result.current.ready).toBe(false);
    expect(result.current.result).toBeNull();
    expect(result.current.needsUpdate).toBe(true);
  });
  it("descarta resposta atrasada após trocar de projeto", async () => {
    let resolve!: (value:Narration)=>void;
    api.mockReturnValue(new Promise(r => { resolve=r; }));
    const {result,epoch} = setup();
    let pending!: Promise<Narration>;
    act(() => { pending=result.current.generate("Olá mundo","francisca",10); });
    const rejected=expect(pending).rejects.toMatchObject({name:"AbortError"});
    act(() => { epoch.current++; result.current.restore(); });
    await act(async () => { resolve(voice()); await rejected; });
    expect(result.current.result).toBeNull();
    expect(result.current.error).toBeNull();
  });
  it("uma geração antiga não substitui a mais recente", async () => {
    let resolve!: (value:Narration)=>void;
    api.mockReturnValueOnce(new Promise(r=>{resolve=r;})).mockResolvedValueOnce({...voice(),url:"https://cdn.example.com/new.mp3"});
    const {result}=setup();
    let pending!:Promise<Narration>;
    act(()=>{pending=result.current.generate("Olá mundo","francisca",10);});
    const rejected=expect(pending).rejects.toMatchObject({name:"AbortError"});
    await act(async()=>{await result.current.generate("Olá mundo","francisca",10);});
    await act(async()=>{resolve(voice());await rejected;});
    expect(result.current.result?.url).toContain("new.mp3");
  });
  it("desativar a voz cancela a tarefa e remove áudio e legendas da composição", async()=>{
    api.mockResolvedValue(voice());
    const {result}=setup();
    await act(async()=>{await result.current.generate("Olá mundo","francisca",10);});
    act(()=>result.current.setEnabled(false));
    expect(result.current.enabled).toBe(false);
    expect(result.current.result).toBeNull();
  });
  it("substituir por áudio externo remove as legendas da voz anterior",async()=>{
    api.mockResolvedValue(voice());
    const {result}=setup();
    await act(async()=>{await result.current.generate("Olá mundo","francisca",10);});
    act(()=>result.current.setExternalUrl("https://cdn.example.com/external.mp3"));
    expect(result.current.result?.captions).toEqual([]);
    expect(result.current.source).toBe("external");
  });
});
