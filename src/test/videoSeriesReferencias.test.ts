import { afterEach, describe, it, expect, vi } from "vitest";
import {
  executeVideoSeries, prepareSeriesScene, referenciasDoElemento, seriesSchema,
  type VideoSeries, type SeriesDependencies,
} from "../../cf-shared/videoSeries";
import { findSeriesVideoModel } from "../../cf-shared/videoModelCatalog";
import { createKieVideoTask } from "../../cf-shared/kieai";
import { onRequest as byteplusRoute } from "../../functions/api/hyperframes-byteplus";
import { signSession } from "../../cf-shared/session";

// ============================================================================
// SÉRIE PROFISSIONAL: várias fotos por personagem, fotos direto no vídeo
// (Seedance 2.x), outra versão sob pedido, resumo no prompt e continuidade.
//
// O que mais importa aqui é dinheiro: nada pode gerar (e cobrar) sem pedido
// explícito, e uma série salva antes destas opções não pode ter as cenas
// "sumidas" e precisando ser refeitas.
// ============================================================================

const SOFIA = ["https://media.example/sofia-frente.jpg", "https://media.example/sofia-perfil.jpg", "https://media.example/sofia-corpo.jpg"];
const VICTOR = ["https://media.example/victor-frente.jpg", "https://media.example/victor-perfil.jpg"];

function fixture(): VideoSeries {
  const elements = [
    { id: "sofia", tipo: "personagem" as const, nome: "Sofia", descricao: "Black woman, age 30, short braids", referenciaUrl: SOFIA[0], referenciaUrls: SOFIA },
    { id: "victor", tipo: "personagem" as const, nome: "Victor", descricao: "Man, age 40, dark hair", referenciaUrl: VICTOR[0], referenciaUrls: VICTOR },
  ];
  return { id: "series", title: "Série", revision: 0, note: "", language: "Português brasileiro",
    aspectRatio: "9:16", generationProvider: "byteplus", byteplusVideoModel: "dreamina-seedance-2-0-260128",
    speechMode: "native", characterVoices: {}, characterVoiceRefs: {}, omniCharacterIds: [], omniAudioIds: [],
    kieImageModel: "gpt-image-2-text-to-image", kieVideoModel: "bytedance/seedance-2", elements, updatedAt: 0,
    episodes: [{ id: "ep1", title: "Um", summary: "", secondsPerScene: 10, elements: structuredClone(elements), scenes: [
      { id: "s1", title: "Cozinha", direction: "Sofia and Victor talk in the kitchen.", dialogue: "Sofia: Oi.\nVictor: Olá.",
        elementIds: ["sofia", "victor"], wardrobe: "", emotion: "", props: "", videoMode: "first_frame", continuePrevious: false },
      { id: "s2", title: "Rua", direction: "Sofia walks out to the street.", dialogue: "",
        elementIds: ["sofia"], wardrobe: "", emotion: "", props: "", videoMode: "first_frame", continuePrevious: false },
    ] }] };
}
function memoryKv() {
  const values = new Map<string, string>();
  return { values, get: async (key: string) => values.get(key) || null, put: async (key: string, value: string) => { values.set(key, value); } };
}
const s1 = { series_id: "series", episode_id: "ep1", scene_id: "s1" };
const s2 = { series_id: "series", episode_id: "ep1", scene_id: "s2" };

function fakeMedia() {
  let n = 0;
  return vi.fn(async (body: Record<string, unknown>) => {
    n += 1;
    if (body.action === "status") return { job: { id: String(body.jobId), status: "completed", url: `https://media.example/${String(body.jobId)}.mp4` } };
    return body.kind === "image"
      ? { job: { id: `img${n}`, status: "completed", url: `https://media.example/img${n}.jpg` } }
      : { job: { id: `vid${n}`, status: "queued" } };
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("várias fotos por personagem", () => {
  it("manda primeiro a foto principal de cada um e depois os ângulos extras", () => {
    const plan = prepareSeriesScene(fixture(), "ep1", "s1");
    expect(plan.imageUrls).toEqual([SOFIA[0], VICTOR[0], SOFIA[1], VICTOR[1], SOFIA[2]]);
    expect(plan.imagePrompt).toContain("Sofia [reference images 1, 3, 5 — same identity, different angles]");
    expect(plan.imagePrompt).toContain("Victor [reference images 2, 4 — same identity, different angles]");
  });

  it("com uma foto só, o prompt fica idêntico ao de antes (cenas antigas não são invalidadas)", () => {
    const series = fixture();
    for (const e of series.episodes[0].elements) delete e.referenciaUrls;
    const plan = prepareSeriesScene(series, "ep1", "s1");
    expect(plan.imagePrompt).toContain("Sofia [reference image 1]: Black woman");
    expect(plan.imageUrls).toEqual([SOFIA[0], VICTOR[0]]);
  });

  it("aceita até 4 fotos por elemento e junta a principal sem repetir", () => {
    expect(referenciasDoElemento({ referenciaUrl: SOFIA[0], referenciaUrls: SOFIA })).toEqual(SOFIA);
    const series = fixture();
    series.elements[0].referenciaUrls = [...SOFIA, "https://media.example/4.jpg", "https://media.example/5.jpg"];
    expect(seriesSchema.safeParse(series).success).toBe(false);
  });
});

describe("modo fotos do elenco (Seedance 2.x)", () => {
  it("manda as fotos direto ao vídeo, sem exigir a imagem da cena, com role reference_image", async () => {
    const kv = memoryKv(), series = fixture();
    series.episodes[0].scenes[0].videoMode = "reference";
    series.characterVoiceRefs = { sofia: "https://media.example/voz-sofia.mp3" };
    await executeVideoSeries(kv, "save", { series });
    const media = fakeMedia();
    await executeVideoSeries(kv, "video", s1, { media, compose: vi.fn() });
    expect(media).toHaveBeenCalledTimes(1);
    const body = media.mock.calls[0][0];
    expect(body).toMatchObject({ kind: "video", imageRole: "reference_image", audioUrls: ["https://media.example/voz-sofia.mp3"] });
    expect(body.imageUrls).toEqual([SOFIA[0], VICTOR[0], SOFIA[1], VICTOR[1], SOFIA[2]]);
    expect(String(body.prompt)).toContain("official identity of each character");
    expect(String(body.prompt)).toContain('Sofia (voice: reference audio 1): "Oi."');
  });

  it("recusa o modo em modelo que não aceita fotos no vídeo", () => {
    const series = fixture();
    series.byteplusVideoModel = "seedance-1-5-pro-251215";
    series.episodes[0].scenes[0].videoMode = "reference";
    expect(seriesSchema.safeParse(series).success).toBe(false);
    expect(() => prepareSeriesScene(series, "ep1", "s1")).toThrow("quadro inicial");
  });

  it("na Kie.ai vai como reference_image_urls e reference_audio_urls, sem first_frame", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 200, data: { taskId: "t1" } })));
    vi.stubGlobal("fetch", fetcher);
    await createKieVideoTask("key", { prompt: "p", model: "bytedance/seedance-2", imageUrls: [...SOFIA, ...VICTOR],
      imageMode: "reference", referenceAudioUrls: ["https://media.example/voz.mp3"], duration: 15 });
    const input = JSON.parse(fetcher.mock.calls[0][1].body).input;
    expect(input.reference_image_urls).toHaveLength(5);
    expect(input.reference_audio_urls).toEqual(["https://media.example/voz.mp3"]);
    expect(input.first_frame_url).toBeUndefined();
    expect(input.duration).toBe(15);
    await expect(createKieVideoTask("key", { prompt: "p", model: "bytedance/seedance-2", imageUrls: [SOFIA[0]],
      imageMode: "first_last", referenceAudioUrls: ["https://media.example/voz.mp3"] })).rejects.toThrow("modo referência");
  });

  it("no BytePlus vai com role reference_image e reference_audio, e aceita 15 s no 2.0", async () => {
    const store = memoryKv();
    const env = { PMIA_KV: { ...store, delete: async (key: string) => { store.values.delete(key); } }, APP_PASSWORD: "test-only-password", HYPERFRAMES_ENABLED: "true", BYTEPLUS_API_KEY: "k" };
    const token = await signSession(env.APP_PASSWORD, 3600);
    const fetcher = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ id: "task" })));
    vi.stubGlobal("fetch", fetcher);
    const req = (body: unknown) => new Request("https://app.example/api/hyperframes-byteplus", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const ok = await byteplusRoute({ request: req({ kind: "video", prompt: "p", model: "dreamina-seedance-2-0-260128",
      imageUrls: SOFIA, imageRole: "reference_image", audioUrls: ["https://media.example/voz.mp3"], duration: 15 }), env });
    expect(ok.status).toBe(202);
    const sent = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(sent.duration).toBe(15);
    expect(sent.content.slice(1)).toEqual([
      ...SOFIA.map((url) => ({ type: "image_url", image_url: { url }, role: "reference_image" })),
      { type: "audio_url", audio_url: { url: "https://media.example/voz.mp3" }, role: "reference_audio" },
    ]);
    const old = await byteplusRoute({ request: req({ kind: "video", prompt: "p", model: "seedance-1-5-pro-251215",
      imageUrls: SOFIA, imageRole: "reference_image" }), env });
    expect(old.status).toBe(502);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("catálogo: 2.0 vai até 15 s e 2.5 até 30 s, com 9 fotos e 3 vozes", () => {
    const v20 = findSeriesVideoModel("byteplus", "dreamina-seedance-2-0-260128");
    const v25 = findSeriesVideoModel("kieai", "bytedance/seedance-2.5");
    expect(Math.max(...v20.durations)).toBe(15);
    expect(Math.max(...v25.durations)).toBe(30);
    expect(v20).toMatchObject({ maxReferenceImages: 9, maxReferenceAudios: 3, referenceMode: true });
    expect(findSeriesVideoModel("byteplus", "seedance-1-5-pro-251215").referenceMode).toBe(false);
  });
});

describe("outra versão só quando pedida", () => {
  it("repetir o pedido reaproveita; new_take gera e guarda a anterior; select_take troca de volta", async () => {
    const kv = memoryKv();
    await executeVideoSeries(kv, "save", { series: fixture() });
    const media = fakeMedia();
    const deps: SeriesDependencies = { media, compose: vi.fn() };
    await executeVideoSeries(kv, "image", s1, deps);
    await executeVideoSeries(kv, "image", s1, deps);
    expect(media).toHaveBeenCalledTimes(1);
    const second = await executeVideoSeries(kv, "image", { ...s1, new_take: true }, deps) as { job: { id: string }; takes: { id: string }[] };
    expect(media).toHaveBeenCalledTimes(2);
    expect(second.job.id).toBe("img2");
    expect(second.takes.map((t) => t.id)).toEqual(["img1"]);
    const back = await executeVideoSeries(kv, "select_take", { ...s1, kind: "image", take_id: "img1" }) as { job: { id: string }; takes: { id: string }[] };
    expect(back.job.id).toBe("img1");
    expect(back.takes.map((t) => t.id)).toEqual(["img2"]);
    // O vídeo anima a versão escolhida da imagem.
    await executeVideoSeries(kv, "video", s1, deps);
    expect(media.mock.calls[2][0].imageUrls).toEqual(["https://media.example/img1.jpg"]);
  });

  it("não gera outra versão enquanto a atual ainda está em andamento", async () => {
    const kv = memoryKv(), series = fixture();
    series.episodes[0].scenes[0].videoMode = "reference";
    await executeVideoSeries(kv, "save", { series });
    const media = fakeMedia();
    const deps: SeriesDependencies = { media, compose: vi.fn() };
    await executeVideoSeries(kv, "video", s1, deps);
    await expect(executeVideoSeries(kv, "video", { ...s1, new_take: true }, deps)).rejects.toThrow("Aguarde");
    expect(media).toHaveBeenCalledTimes(1);
  });
});

describe("resumo do episódio e continuidade", () => {
  it("o resumo entra no prompt, mas editar o resumo não invalida a cena já gerada", async () => {
    const kv = memoryKv();
    await executeVideoSeries(kv, "save", { series: fixture() });
    const media = fakeMedia();
    const deps: SeriesDependencies = { media, compose: vi.fn() };
    await executeVideoSeries(kv, "image", s1, deps);
    const saved = await executeVideoSeries(kv, "get", s1) as { series: VideoSeries };
    saved.series.episodes[0].summary = "Sofia discovers Victor lied about the trip.";
    await executeVideoSeries(kv, "save", saved);
    const plan = await executeVideoSeries(kv, "prepare", s1) as { imagePrompt: string };
    expect(plan.imagePrompt).toContain("Episode context: Sofia discovers Victor lied about the trip.");
    const status = await executeVideoSeries(kv, "status", { ...s1, kind: "image" }) as { job: { id: string } | null };
    expect(status.job?.id).toBe("img1");
  });

  it("continuar da cena anterior usa a imagem aprovada dela e exige que exista", async () => {
    const kv = memoryKv(), series = fixture();
    series.episodes[0].scenes[1].continuePrevious = true;
    await executeVideoSeries(kv, "save", { series });
    const media = fakeMedia();
    const deps: SeriesDependencies = { media, compose: vi.fn() };
    await expect(executeVideoSeries(kv, "image", s2, deps)).rejects.toThrow("cena anterior");
    expect(await executeVideoSeries(kv, "status", { ...s2, kind: "image" })).toEqual({ job: null, takes: [] });
    await executeVideoSeries(kv, "image", s1, deps);
    await executeVideoSeries(kv, "image", s2, deps);
    const body = media.mock.calls[1][0];
    expect(body.imageUrls).toContain("https://media.example/img1.jpg");
    expect(String(body.prompt)).toContain("Previous shot [reference image 4]");
  });
});
