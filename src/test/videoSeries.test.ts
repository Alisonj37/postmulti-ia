import { describe, it, expect, vi } from "vitest";
import { executeVideoSeries, prepareSeriesScene, newEpisode, SERIES_BYTEPLUS_VIDEO_MODELS, type VideoSeries, type SeriesDependencies } from "../../cf-shared/videoSeries";
import { byteplusReferences } from "../../cf-shared/byteplusReferences";
import { kvDaConta } from "../../cf-shared/kvDaConta";
import { newProject } from "../../cf-shared/hyperframes";

function fixture(): VideoSeries {
  const elements = [
    { id: "sofia", tipo: "personagem" as const, nome: "Sofia", descricao: "Black woman, age 30, short braids", referenciaUrl: "https://media.example/sofia.jpg" },
    { id: "victor", tipo: "personagem" as const, nome: "Victor", descricao: "Man, age 40, dark hair", referenciaUrl: "https://media.example/victor.jpg" },
  ];
  return { id: "series", title: "PostMulti IA", revision: 0, note: "Warm cinematic lighting", language: "Português brasileiro",
    aspectRatio: "9:16", generationProvider: "byteplus", byteplusVideoModel: "seedance-1-5-pro-251215",
    speechMode: "native", characterVoices: { sofia: "warm, calm female voice" }, omniCharacterIds: [], omniAudioIds: [],
    kieImageModel: "gpt-image-2-text-to-image",
    kieVideoModel: "bytedance/seedance-2", elements, updatedAt: 0, episodes: [{ id: "ep1", title: "Apresentação", summary: "",
      secondsPerScene: 8, elements: structuredClone(elements), scenes: [{ id: "scene1", title: "Sofia",
        direction: "Sofia enters her kitchen. Medium shot.", dialogue: "Sofia: Olá!", elementIds: ["sofia"], wardrobe: "Sofia wears a blue dress", emotion: "Happy", props: "Coffee mug" }] }] };
}
function memoryKv() {
  const values = new Map<string,string>();
  return { get: async (key: string) => values.get(key) || null,
    put: async (key: string, value: string) => { values.set(key,value); } };
}
const args = { series_id: "series", episode_id: "ep1", scene_id: "scene1" };

describe("episodic continuity", () => {
  it("offers every current BytePlus Seedance generation", () => {
    expect(SERIES_BYTEPLUS_VIDEO_MODELS.map((model) => model.id)).toEqual(expect.arrayContaining([
      "dreamina-seedance-2-5-260628", "dreamina-seedance-2-0-260128",
      "dreamina-seedance-2-0-fast-260128", "dreamina-seedance-2-0-mini-260615",
      "seedance-1-5-pro-251215", "seedance-1-0-pro-250528", "seedance-1-0-pro-fast-251015",
    ]));
  });
  it("uses only selected identity references and allows scene-specific wardrobe", () => {
    const plan = prepareSeriesScene(fixture(), "ep1", "scene1");
    expect(plan.imageUrls).toEqual(["https://media.example/sofia.jpg"]);
    expect(plan.imagePrompt).toContain("reference image 1");
    expect(plan.imagePrompt).toContain("blue dress");
    expect(plan.imagePrompt).not.toContain("Victor");
    expect(plan.imagePrompt).not.toContain("Olá");
    expect(plan.videoPrompt).toContain('Sofia (stable voice: warm, calm female voice): "Olá!"');
    expect(plan.videoPrompt).toContain("only the named speaker moves their lips");
    expect(plan.videoPrompt).toContain("No narrator");
  });
  it("copies identities without changing earlier episodes", () => {
    const series = fixture();
    const next = newEpisode(series);
    series.elements[0].descricao = "New description";
    expect(next.elements[0].descricao).not.toBe("New description");
    expect(series.episodes[0].elements[0].descricao).not.toBe("New description");
    expect(next.scenes).toEqual([]);
  });
  it("refuses incomplete cast and overlong prompts instead of dropping references or text", () => {
    const series = fixture(); delete series.episodes[0].elements[0].referenciaUrl;
    expect(() => prepareSeriesScene(series,"ep1","scene1")).toThrow("referência");
    series.episodes[0].scenes[0].elementIds = ["unknown"];
    expect(() => prepareSeriesScene(series,"ep1","scene1")).toThrow("selecionados");
  });
  it("validates first-frame semantics and rejects extra video references", () => {
    expect(() => byteplusReferences(["https://media.example/a.jpg","https://media.example/b.jpg"], "video")).toThrow("quadro inicial");
    expect(() => byteplusReferences(["javascript:alert(1)"], "image")).toThrow();
    expect(byteplusReferences(undefined,"video")).toEqual([]);
  });
  it("isolates account data and rejects stale revisions", async () => {
    const base = memoryKv(), a = kvDaConta(base,"a"), b = kvDaConta(base,"b");
    await executeVideoSeries(a,"save",{ series: fixture() });
    expect(await executeVideoSeries(b,"list",{})).toEqual({ series: [] });
    await expect(executeVideoSeries(b,"get",args)).rejects.toThrow("não encontrada");
    await expect(executeVideoSeries(a,"save",{ series: fixture() })).rejects.toThrow("mudou");
  });
  it("rejects duplicates and invalid element IDs before persisting", async () => {
    const series = fixture(); series.episodes[0].scenes[0].elementIds = ["missing"];
    await expect(executeVideoSeries(memoryKv(),"save",{series})).rejects.toThrow("não existe");
  });
  it("generates an image, animates that exact frame, resumes and composes with native audio", async () => {
    const kv = memoryKv();
    await executeVideoSeries(kv,"save",{series:fixture()});
    const media = vi.fn(async (body: Record<string,unknown>) => body.kind === "image"
      ? {job:{id:"img",status:"completed",url:"https://media.example/frame.jpg"}}
      : body.action === "status" ? {job:{id:"vid",status:"completed",url:"https://media.example/video.mp4"}}
        : {job:{id:"vid",status:"queued"}});
    const compose = vi.fn(async (body) => ({project:body}));
    const deps: SeriesDependencies = {media,compose};
    await expect(executeVideoSeries(kv,"video",args,deps)).rejects.toThrow("revise");
    await executeVideoSeries(kv,"image",args,deps);
    await executeVideoSeries(kv,"image",args,deps);
    expect(media).toHaveBeenCalledTimes(1);
    await executeVideoSeries(kv,"video",args,deps);
    expect(media.mock.calls[1][0].imageUrls).toEqual(["https://media.example/frame.jpg"]);
    expect(media.mock.calls[1][0]).toMatchObject({ model: "seedance-1-5-pro-251215", generateAudio: true });
    await executeVideoSeries(kv,"video",args,deps);
    expect(media).toHaveBeenCalledTimes(2);
    await executeVideoSeries(kv,"status",args,deps);
    await executeVideoSeries(kv,"compose",args,deps);
    expect(compose.mock.calls[0][0].html).toContain("https://media.example/video.mp4");
    expect(compose.mock.calls[0][0].html).toContain('"kind":"media"');
    await executeVideoSeries(kv,"status",args,deps);
    expect(media).toHaveBeenCalledTimes(3); // terminal status survives provider job TTL
    const saved = await executeVideoSeries(kv,"get",args) as {series:VideoSeries};
    saved.series.episodes[0].scenes[0].wardrobe = "Green jacket";
    await executeVideoSeries(kv,"save",saved);
    await expect(executeVideoSeries(kv,"compose",args,deps)).rejects.toThrow("Conclua");
  });
  it("keeps episode metadata in the newly created render project", () => {
    expect(newProject("project",{files:{"series-episode.json":"snapshot"}}).files).toEqual({"series-episode.json":"snapshot"});
  });
  it("routes a Kie.ai series through the selected models and reviewed first frame", async () => {
    const kv = memoryKv(), series = fixture();
    series.generationProvider = "kieai"; series.kieVideoModel = "bytedance/seedance-2-fast";
    series.episodes[0].secondsPerScene = 5;
    await executeVideoSeries(kv,"save",{series});
    const media = vi.fn(async (body: Record<string,unknown>) => body.kind === "image"
      ? {job:{id:"kie-image",status:"completed",url:"https://media.example/kie-frame.jpg"}}
      : {job:{id:"kie-video",status:"queued"}});
    const deps: SeriesDependencies = { media, compose: vi.fn() };
    await executeVideoSeries(kv,"image",args,deps);
    await executeVideoSeries(kv,"video",args,deps);
    expect(media.mock.calls[0][0]).toMatchObject({ provider:"kieai", model:"gpt-image-2-text-to-image" });
    expect(media.mock.calls[1][0]).toMatchObject({ provider:"kieai", model:"bytedance/seedance-2-fast",
      imageMode:"first_last", imageUrls:["https://media.example/kie-frame.jpg"], duration:5, generateAudio:true });
  });
  it("rejects ambiguous multi-character dialogue and silent models", () => {
    const series = fixture();
    series.episodes[0].scenes[0].elementIds = ["sofia", "victor"];
    series.episodes[0].scenes[0].dialogue = "Olá sem identificar quem fala";
    expect(() => prepareSeriesScene(series, "ep1", "scene1")).toThrow("Personagem: texto");
    series.episodes[0].scenes[0].dialogue = "Sofia: Olá";
    series.byteplusVideoModel = "seedance-1-0-pro-250528";
    expect(() => prepareSeriesScene(series, "ep1", "scene1")).toThrow("vídeo mudo");
  });
});
