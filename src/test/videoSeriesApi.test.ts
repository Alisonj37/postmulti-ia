import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequest as seriesRoute } from "../../functions/api/video-series";
import { onRequest as byteplusRoute } from "../../functions/api/hyperframes-byteplus";
import { signSession } from "../../cf-shared/session";

function kv() {
  const map = new Map<string,string>();
  return { get: async (k:string) => map.get(k) || null, put: async(k:string,v:string) => {map.set(k,v);}, delete: async(k:string) => {map.delete(k);} };
}
const env = () => ({ PMIA_KV:kv(), APP_PASSWORD:"test-only-password", HYPERFRAMES_ENABLED:"true", BYTEPLUS_API_KEY:"test-provider-key" });
const request = (path:string, body:unknown, token?:string) => new Request(`https://app.example/api/${path}`, {
  method:"POST", headers:{"Content-Type":"application/json", ...(token?{Authorization:`Bearer ${token}`}:{})}, body:JSON.stringify(body),
});
afterEach(() => vi.unstubAllGlobals());
describe("series routes and provider references", () => {
  it("denies unauthenticated access before reading or generating", async () => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch",fetcher);
    expect((await seriesRoute({request:request("video-series",{action:"list"}),env:env()})).status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("saves and reopens the full series document using the existing session", async () => {
    const e=env(), token=await signSession(e.APP_PASSWORD,3600);
    const series={id:"demo",title:"PostMulti IA",revision:0,elements:[],episodes:[]};
    const saved=await seriesRoute({request:request("video-series",{action:"save",series},token),env:e});
    expect(saved.status).toBe(200);
    const read=await seriesRoute({request:request("video-series",{action:"get",series_id:"demo"},token),env:e});
    expect((await read.json()).series.revision).toBe(1);
  });
  it("sends the complete prompt and reference array to Seedream", async () => {
    const e=env(), token=await signSession(e.APP_PASSWORD,3600);
    const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({data:[{url:"https://media.example/frame.jpg"}]})));
    vi.stubGlobal("fetch",fetcher);
    const prompt="A".repeat(2200);
    const response=await byteplusRoute({request:request("hyperframes-byteplus",{
      kind:"image",prompt,imageUrls:["https://media.example/a.jpg","https://media.example/b.jpg"],
    },token),env:e});
    expect(response.status).toBe(201);
    const body=JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.prompt).toBe(prompt);
    expect(body.image).toEqual(["https://media.example/a.jpg","https://media.example/b.jpg"]);
  });
  it("uses the reviewed frame as first_frame in Seedance and rejects too many frames", async () => {
    const e=env(), token=await signSession(e.APP_PASSWORD,3600);
    const fetcher=vi.fn().mockImplementation(async () => new Response(JSON.stringify({id:"provider-task"})));
    vi.stubGlobal("fetch",fetcher);
    const body={kind:"video",prompt:"Camera moves slowly",imageUrls:["https://media.example/frame.jpg"],duration:8};
    const response=await byteplusRoute({request:request("hyperframes-byteplus",body,token),env:e});
    expect(response.status).toBe(202);
    expect(JSON.parse(fetcher.mock.calls[0][1].body).content[1]).toEqual({type:"image_url",image_url:{url:body.imageUrls[0]},role:"first_frame"});
    const bad=await byteplusRoute({request:request("hyperframes-byteplus",{...body,imageUrls:[...body.imageUrls,"https://media.example/extra.jpg"]},token),env:e});
    expect(bad.status).toBe(400);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("requests native audio only from Seedance 1.5 and rejects mute Seedance 1.0", async () => {
    const e=env(), token=await signSession(e.APP_PASSWORD,3600);
    const fetcher=vi.fn().mockImplementation(async () => new Response(JSON.stringify({id:"provider-task"})));
    vi.stubGlobal("fetch",fetcher);
    const speaking=await byteplusRoute({request:request("hyperframes-byteplus",{
      kind:"video",prompt:"Sofia says exactly: Olá",imageUrls:["https://media.example/frame.jpg"],
      duration:10,model:"seedance-1-5-pro-251215",generateAudio:true,
    },token),env:e});
    expect(speaking.status).toBe(202);
    expect(JSON.parse(fetcher.mock.calls[0][1].body).generate_audio).toBe(true);
    const latest=await byteplusRoute({request:request("hyperframes-byteplus",{
      kind:"video",prompt:"Victor: Agora eu falo",imageUrls:["https://media.example/frame.jpg"],
      duration:10,model:"dreamina-seedance-2-5-260628",generateAudio:true,
    },token),env:e});
    expect(latest.status).toBe(202);
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({model:"dreamina-seedance-2-5-260628",generate_audio:true});
    const mute=await byteplusRoute({request:request("hyperframes-byteplus",{
      kind:"video",prompt:"Sofia says exactly: Olá",imageUrls:["https://media.example/frame.jpg"],
      duration:10,model:"seedance-1-0-pro-250528",generateAudio:true,
    },token),env:e});
    expect(mute.status).toBe(502);
    expect((await mute.json()).error).toMatch(/vídeo mudo/);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("never falls back to the owner's provider key for an internal client scope", async () => {
    const e={...env(),PMIA_CONTAS:"true",MCP_ACCESS_TOKEN:"test-mcp-token",HYPERFRAMES_SECRET:"test-internal-secret"};
    const req=request("hyperframes-byteplus",{kind:"image",prompt:"Test"},e.MCP_ACCESS_TOKEN);
    req.headers.set("x-pmia-account-scope","client-a");req.headers.set("x-pmia-internal-secret",e.HYPERFRAMES_SECRET);
    const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
    const response=await byteplusRoute({request:req,env:e});
    expect(response.status).toBe(503);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("routes a Kie.ai series to the account key without exposing it to the browser", async () => {
    const e=env(), token=await signSession(e.APP_PASSWORD,3600);
    await e.PMIA_KV.put("api_keys",JSON.stringify({kieai:"kie-account-secret"}));
    const series={id:"kie-series",title:"Kie",revision:0,note:"",language:"Português brasileiro",aspectRatio:"9:16",
      generationProvider:"kieai",kieImageModel:"gpt-image-2-text-to-image",kieVideoModel:"bytedance/seedance-2",
      elements:[{id:"sofia",tipo:"personagem",nome:"Sofia",descricao:"Original fictional character",referenciaUrl:"https://media.example/sofia.jpg"}],
      episodes:[{id:"ep",title:"Um",summary:"",secondsPerScene:5,
        elements:[{id:"sofia",tipo:"personagem",nome:"Sofia",descricao:"Original fictional character",referenciaUrl:"https://media.example/sofia.jpg"}],
        scenes:[{id:"scene",title:"Cena",direction:"Medium shot in a kitchen",dialogue:"",elementIds:["sofia"],wardrobe:"Blue dress",emotion:"Calm",props:"Cup"}]}]};
    expect((await seriesRoute({request:request("video-series",{action:"save",series},token),env:e})).status).toBe(200);
    const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({code:200,msg:"success",data:{taskId:"kie-provider-task"}})));
    vi.stubGlobal("fetch",fetcher);
    const response=await seriesRoute({request:request("video-series",{action:"image",series_id:"kie-series",episode_id:"ep",scene_id:"scene"},token),env:e});
    expect(response.status).toBe(200);
    expect(fetcher.mock.calls[0][0]).toBe("https://api.kie.ai/api/v1/jobs/createTask");
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBe("Bearer kie-account-secret");
    const providerBody=JSON.parse(fetcher.mock.calls[0][1].body);
    expect(providerBody.input.input_urls).toEqual(["https://media.example/sofia.jpg"]);
  });
});
