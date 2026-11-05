import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureWavBytes } from "../../cf-shared/geminiNarration";
import { onRequest } from "../../functions/api/hyperframes-tts";
import { envAutenticado, pedidoAutenticado } from "./helpers/sessao";
type Env = Parameters<typeof onRequest>[0]["env"];
afterEach(()=>vi.unstubAllGlobals());
const valid = () => ({audioBase64:btoa("audio"),seconds:2,captions:[{texto:"Olá mundo",inicio:0,fim:1.8}],words:[{palavra:"Olá",inicio:0,fim:1},{palavra:"mundo",inicio:1,fim:1.8}]});
async function request(payload: Record<string,unknown>, renderer: unknown, status=200) {
  const put=vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("fetch",vi.fn().mockImplementation(async()=>new Response(JSON.stringify(renderer),{status,headers:{"Content-Type":"application/json"}})));
  const response=await onRequest({request:await pedidoAutenticado("https://app.example/api/hyperframes-tts",{method:"POST",body:JSON.stringify(payload)}),
    env:envAutenticado({HYPERFRAMES_ENABLED:"true",HYPERFRAMES_WORKER_URL:"https://renderer.example",HYPERFRAMES_SECRET:"test",PMIA_MEDIA:{put}}) as Env});
  return {response,put,body:await response.json()};
}
describe("TTS valida o contrato antes de gravar no R2",()=>{
  it("prioriza o Gemini 3.8 TTS como provedor principal quando ambas as chaves existem",async()=>{
    const put=vi.fn().mockResolvedValue(undefined);
    // 1.5s of 24kHz 16-bit mono PCM (72000 bytes)
    const pcm=new Uint8Array(72000);
    const wavBytes=ensureWavBytes(pcm,24000,1,16);
    let binary="";
    for(let i=0;i<wavBytes.length;i++) binary+=String.fromCharCode(wavBytes[i]);
    const wavBase64=btoa(binary);
    const fetcher=vi.fn(async(url:unknown)=>{
      if(String(url).includes("generativelanguage.googleapis.com")) {
        return new Response(JSON.stringify({
          candidates:[{content:{parts:[{inlineData:{mimeType:"audio/wav",data:wavBase64}}]}}]
        }),{status:200,headers:{"Content-Type":"application/json"}});
      }
      return new Response(JSON.stringify({error:"Should not call OpenAI or Edge"}),{status:500});
    });
    vi.stubGlobal("fetch",fetcher);
    const kv={get:vi.fn(async()=>JSON.stringify({gemini:"AIzaSyTestKey1234567890",openai:"sk-test-openai-key"})),put:vi.fn(),delete:vi.fn()};
    const response=await onRequest({request:await pedidoAutenticado("https://app.example/api/hyperframes-tts",{method:"POST",body:JSON.stringify({text:"Olá mundo com Gemini TTS",targetSeconds:3})}),
      env:envAutenticado({HYPERFRAMES_ENABLED:"true",HYPERFRAMES_WORKER_URL:"https://renderer.example",HYPERFRAMES_SECRET:"test",PMIA_MEDIA:{put},PMIA_KV:kv}) as Env});
    const data=await response.json();
    expect(response.status).toBe(200);
    expect(data).toMatchObject({provider:"gemini",model:"gemini-3.8-flash-lite-tts",voice:"kore"});
    expect(data.url).toMatch(/\.wav$/);
    expect(data.captions.length).toBeGreaterThan(0);
    expect(put).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls.filter(([url])=>String(url).includes("api.openai.com"))).toHaveLength(0);
  });
  it("bloqueia fallback silencioso quando Gemini é escolhido explicitamente sem chave",async()=>{
    const put=vi.fn().mockResolvedValue(undefined);
    const kv={get:vi.fn(async()=>JSON.stringify({openai:"sk-test-openai-key"})),put:vi.fn(),delete:vi.fn()};
    const response=await onRequest({request:await pedidoAutenticado("https://app.example/api/hyperframes-tts",{method:"POST",body:JSON.stringify({text:"Olá",provider:"gemini",targetSeconds:3})}),
      env:envAutenticado({HYPERFRAMES_ENABLED:"true",HYPERFRAMES_WORKER_URL:"https://renderer.example",HYPERFRAMES_SECRET:"test",GEMINI_API_KEY:"",PMIA_MEDIA:{put},PMIA_KV:kv}) as Env});
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({code:"PROVIDER_KEY_MISSING",provider:"gemini"});
    expect(put).not.toHaveBeenCalled();
  });
  it("prioriza a OpenAI configurada sem ocupar o container do Edge",async()=>{
    const put=vi.fn().mockResolvedValue(undefined);
    const fetcher=vi.fn(async(url:unknown)=>{
      if(String(url).endsWith('/audio/speech')) return new Response(new Uint8Array([1,2,3]));
      if(String(url).endsWith('/audio/transcriptions')) return new Response(JSON.stringify({duration:2,words:[{word:"Olá",start:0.1,end:0.8}]}));
      return new Response(JSON.stringify({error:"Edge 403"}),{status:502});
    });
    vi.stubGlobal("fetch",fetcher);
    const kv={get:vi.fn(async()=>JSON.stringify({openai:"configured-test-key"})),put:vi.fn(),delete:vi.fn()};
    const response=await onRequest({request:await pedidoAutenticado("https://app.example/api/hyperframes-tts",{method:"POST",body:JSON.stringify({text:"Olá",targetSeconds:3})}),
      env:envAutenticado({HYPERFRAMES_ENABLED:"true",HYPERFRAMES_WORKER_URL:"https://renderer.example",HYPERFRAMES_SECRET:"test",PMIA_MEDIA:{put},PMIA_KV:kv}) as Env});
    const data=await response.json();
    expect(response.status).toBe(200);
    expect(data).toMatchObject({provider:"openai",paidCreditsRequired:true,voice:"nova"});
    expect(data.captions).toHaveLength(1);expect(put).toHaveBeenCalledOnce();
    expect(JSON.stringify(data)).not.toContain("configured-test-key");
    expect(fetcher.mock.calls.filter(([url])=>String(url)==="https://renderer.example/tts")).toHaveLength(0);
  });
  it("retorna áudio e legendas válidos",async()=>{
    const {response,body,put}=await request({text:"Olá mundo",voice:"francisca",targetSeconds:2},valid());
    expect(response.status).toBe(200);expect(put).toHaveBeenCalledOnce();
    expect(body.captions).toHaveLength(1);expect(body.url).toMatch(/^https:\/\/app.example\/media\//);
  });
  it.each([
    {...valid(),captions:[]},
    {...valid(),seconds:0},
    {...valid(),captions:[{texto:"Olá",inicio:3,fim:1}]},
    {...valid(),audioBase64:"%%%"},
    {...valid(),audioBase64:""},
  ])("rejeita resultados incompletos: %j",async(data)=>{
    const {response,put}=await request({text:"Olá mundo"},data);
    expect(response.status).toBe(502);expect(put).not.toHaveBeenCalled();
  });
  it("não retorna sucesso quando a fala continua acima da duração após encaixe",async()=>{
    const data={...valid(),seconds:12,captions:[{texto:"Olá",inicio:0,fim:12}]};
    const {response,put}=await request({text:"Olá",targetSeconds:2},data);
    expect(response.status).toBe(502);expect(put).not.toHaveBeenCalled();
  });
  it("preserva falha do serviço, sem gravar áudio",async()=>{
    const {response,body,put}=await request({text:"Olá"},{error:"Edge recusou conexão"},502);
    expect(response.status).toBe(502);expect(body.error).toContain("Edge recusou");expect(put).not.toHaveBeenCalled();
  });
});
