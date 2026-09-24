import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import PainelDeContinuidade from "@/components/PainelDeContinuidade";
import { newEpisode, MAX_REFERENCIAS_POR_ELEMENTO, SERIES_BYTEPLUS_VIDEO_MODELS, SERIES_KIE_IMAGE_MODELS, SERIES_KIE_VIDEO_MODELS, type VideoSeries, type SeriesEpisode, type SeriesScene, type SeriesSummary, type SceneMedia, type SeriesGenerationProvider } from "../../cf-shared/videoSeries";
import { findSeriesVideoModel } from "../../cf-shared/videoModelCatalog";
import { requestRender, getRenderStatus, cancelRender, type RenderJob } from "@/services/hyperframesService";

async function seriesRequest<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const response = await apiFetch("/api/video-series", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, action }) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Não foi possível concluir a operação.");
  return data as T;
}

const blankScene = (index: number): SeriesScene => ({ id: crypto.randomUUID(), title: `Cena ${index + 1}`,
  direction: "", dialogue: "", elementIds: [], wardrobe: "", emotion: "", props: "",
  videoMode: "first_frame", continuePrevious: false });
const emptySeries = (): VideoSeries => ({ id: crypto.randomUUID(), title: "Nova série", revision: 0,
  note: "", language: "Português brasileiro", aspectRatio: "9:16", generationProvider: "byteplus",
  byteplusVideoModel: "seedance-1-5-pro-251215", speechMode: "native", characterVoices: {}, characterVoiceRefs: {},
  omniCharacterIds: [], omniAudioIds: [],
  kieImageModel: "gpt-image-2-text-to-image", kieVideoModel: "bytedance/seedance-2",
  elements: [], episodes: [], updatedAt: 0 });
type MediaResult = { job: SceneMedia | null; takes?: SceneMedia[] };
type MediaByScene = Record<string, Partial<Record<"image" | "video", SceneMedia>> & { imageTakes?: SceneMedia[]; videoTakes?: SceneMedia[] }>;
const EM_ANDAMENTO = ["queued", "processing"];
const CONFIRMAR_NOVA_VERSAO = "Isso gera uma NOVA versão e consome créditos do provedor. A versão atual fica guardada para você comparar. Continuar?";

export default function SeriesStudio() {
  const [list, setList] = useState<SeriesSummary[]>([]);
  const [series, setSeries] = useState<VideoSeries | null>(null);
  const [episodeId, setEpisodeId] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [media, setMedia] = useState<MediaByScene>({});
  const [render, setRender] = useState<RenderJob | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const episode = series?.episodes.find((e) => e.id === episodeId);
  const selectedVideoModel = series ? findSeriesVideoModel(
    series.generationProvider,
    series.generationProvider === "kieai" ? series.kieVideoModel : series.byteplusVideoModel,
  ) : null;

  async function reloadList() { setList((await seriesRequest<{ series: SeriesSummary[] }>("list")).series); }
  useEffect(() => { void reloadList().catch((e) => setError(e.message)); }, []);

  function change(next: VideoSeries) { setSeries(next); setDirty(true); setMedia({}); setRender(null); setProject(null); }
  function changeProvider(provider: SeriesGenerationProvider) {
    if (!series) return;
    change({ ...series, generationProvider: provider,
      aspectRatio: provider === "kieai" && !["9:16", "16:9"].includes(series.aspectRatio) ? "9:16" : series.aspectRatio,
      episodes: series.episodes.map((item) => ({ ...item, secondsPerScene: 10 })) });
  }
  function changeVideoModel(modelId: string) {
    if (!series) return;
    const model = findSeriesVideoModel(series.generationProvider, modelId);
    change({
      ...series,
      ...(series.generationProvider === "kieai" ? { kieVideoModel: model.id } : { byteplusVideoModel: model.id }),
      speechMode: model.nativeAudio ? series.speechMode : "silent",
      episodes: series.episodes.map((item) => {
        const seconds = model.durations.includes(item.secondsPerScene)
          ? item.secondsPerScene : model.durations.includes(10) ? 10 : model.durations[0];
        // Modelo sem modo referência: as cenas voltam a animar o quadro revisado.
        const scenes = model.referenceMode ? item.scenes : item.scenes.map((scene) => ({ ...scene, videoMode: "first_frame" as const }));
        return { ...item, secondsPerScene: seconds, scenes };
      }),
    });
  }
  function changeEpisode(next: SeriesEpisode) {
    if (series) change({ ...series, episodes: series.episodes.map((e) => e.id === next.id ? next : e) });
  }
  function changeScene(key: string, patch: Partial<SeriesScene>) {
    if (episode) changeEpisode({ ...episode, scenes: episode.scenes.map((s) => s.id === key ? { ...s, ...patch } : s) });
  }
  async function save() {
    if (!series) throw new Error("Crie uma série.");
    if (!dirty && series.revision) return series;
    const result = await seriesRequest<{ series: VideoSeries }>("save", { series });
    setSeries(result.series); setDirty(false);
    setList((old) => [result.series, ...old.filter((s) => s.id !== result.series.id)]);
    return result.series;
  }
  async function run(work: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "Operação não concluída."); }
    finally { busyRef.current = false; setBusy(false); }
  }

  // Status calls never create a new provider task. Reopening an episode recovers existing jobs.
  useEffect(() => {
    if (!series?.revision || !episode || dirty) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const next: MediaByScene = {};
      try {
        for (const scene of episode.scenes.filter((s) => s.direction.trim())) {
          for (const kind of ["image", "video"] as const) {
            const result = await seriesRequest<MediaResult>("status", {
              series_id: series.id, episode_id: episode.id, scene_id: scene.id, kind,
            });
            if (result.job) next[scene.id] = { ...next[scene.id], [kind]: result.job, [`${kind}Takes`]: result.takes ?? [] };
          }
        }
        if (alive) setMedia(next);
      } catch (e) { if (alive) setError(e instanceof Error ? e.message : "Não foi possível atualizar as cenas."); }
      if (alive) timer = setTimeout(refresh, 10000);
    };
    void refresh();
    return () => { alive = false; clearTimeout(timer); };
  }, [series, episode, dirty]);

  useEffect(() => {
    if (!render || !["queued", "preparing", "rendering", "uploading"].includes(render.status)) return;
    let alive = true;
    const timer = setTimeout(() => {
      void getRenderStatus(render.jobId).then((r) => { if (alive) setRender(r.job); }).catch((e) => {
        if (alive) { setError(e.message); setRender((current) => current ? { ...current } : null); }
      });
    }, 5000);
    return () => { alive = false; clearTimeout(timer); };
  }, [render]);

  async function generate(scene: SeriesScene, kind: "image" | "video", newTake = false) {
    if (newTake && !window.confirm(CONFIRMAR_NOVA_VERSAO)) return;
    await run(async () => {
      const saved = await save();
      const result = await seriesRequest<{ job: SceneMedia; takes?: SceneMedia[] }>(kind, {
        series_id: saved.id, episode_id: episodeId, scene_id: scene.id, ...(newTake ? { new_take: true } : {}),
      });
      setMedia((old) => ({ ...old, [scene.id]: { ...old[scene.id], [kind]: result.job, [`${kind}Takes`]: result.takes ?? [] } }));
      toast.success(kind === "image" && result.job.status === "completed"
        ? "Imagem de cena pronta para revisão."
        : `${kind === "image" ? "Imagem" : "Vídeo"} iniciado. O andamento fica salvo nesta cena.`);
    });
  }
  async function selectTake(scene: SeriesScene, kind: "image" | "video", takeId: string) {
    await run(async () => {
      if (!series) return;
      const result = await seriesRequest<{ job: SceneMedia; takes: SceneMedia[] }>("select_take", {
        series_id: series.id, episode_id: episodeId, scene_id: scene.id, kind, take_id: takeId,
      });
      setMedia((old) => ({ ...old, [scene.id]: { ...old[scene.id], [kind]: result.job, [`${kind}Takes`]: result.takes } }));
      toast.success("Versão escolhida. É ela que entra na montagem.");
    });
  }

  // O título e a descrição desta tela vêm da aba que a abre (VideoStudio),
  // para não haver duas versões do mesmo texto divergindo com o tempo.
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center gap-3">
      <select aria-label="Abrir série" className="rounded-md border bg-background p-2 max-w-full" value={series?.id || ""} disabled={busy || dirty}
        onChange={(e) => void run(async () => {
          const result = await seriesRequest<{ series: VideoSeries }>("get", { series_id: e.target.value });
          setSeries(result.series); setEpisodeId(result.series.episodes[0]?.id || ""); setMedia({}); setRender(null); setProject(null);
        })}>
        <option value="">Escolha uma série</option>{list.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
      </select>
      <Button variant="outline" disabled={busy || dirty} onClick={() => { change(emptySeries()); setEpisodeId(""); }}>Nova série</Button>
      {series && <Button disabled={busy || !dirty} onClick={() => void run(async () => { await save(); toast.success("Série salva."); })}>{busy ? "Processando…" : "Salvar alterações"}</Button>}
      {dirty && <span className="text-sm text-amber-600">Alterações não salvas</span>}
    </div>
    {error && <p role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive whitespace-pre-wrap">{error}</p>}
    {series && <fieldset disabled={busy} className="space-y-5 min-w-0">
      <div className="grid gap-3 sm:grid-cols-3">
        <Label>Nome da série<Input value={series.title} onChange={(e) => change({ ...series, title: e.target.value })} /></Label>
        <Label>Idioma das falas<Input value={series.language} onChange={(e) => change({ ...series, language: e.target.value })} /></Label>
        <Label>Formato<select className="block w-full rounded-md border bg-background p-2" value={series.aspectRatio}
          onChange={(e) => change({ ...series, aspectRatio: e.target.value as VideoSeries["aspectRatio"] })}>
          {(series.generationProvider === "kieai" ? ["9:16", "16:9"] : ["9:16", "16:9", "1:1", "4:5"]).map((r) => <option key={r}>{r}</option>)}</select></Label>
      </div>
      <section className="rounded-xl border p-4 space-y-3">
        <Label>Motor de geração das cenas<select aria-label="Motor de geração" className="mt-1 block w-full rounded-md border bg-background p-2"
          value={series.generationProvider} onChange={(e) => changeProvider(e.target.value as SeriesGenerationProvider)}>
          <option value="byteplus">HyperFrames + BytePlus — Seedream e Seedance</option>
          <option value="kieai">Kie.ai + HyperFrames — escolha o modelo</option>
        </select></Label>
        {series.generationProvider === "kieai" ? <div className="grid gap-3 sm:grid-cols-2">
          <Label>Modelo de imagem<select className="mt-1 block w-full rounded-md border bg-background p-2" value={series.kieImageModel}
            onChange={(e) => change({ ...series, kieImageModel: e.target.value as VideoSeries["kieImageModel"] })}>
            {SERIES_KIE_IMAGE_MODELS.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}</select></Label>
          <Label>Modelo de vídeo<select className="mt-1 block w-full rounded-md border bg-background p-2" value={series.kieVideoModel}
            onChange={(e) => changeVideoModel(e.target.value)}>
            {SERIES_KIE_VIDEO_MODELS.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}</select></Label>
          <p className="sm:col-span-2 text-xs text-muted-foreground">Usa créditos da sua chave Kie.ai salva em Configurações. As referências e resultados são copiados para a mídia do PostMulti IA; a montagem final continua no HyperFrames.</p>
        </div> : <div className="space-y-2">
          <Label>Modelo Seedance no BytePlus<select className="mt-1 block w-full rounded-md border bg-background p-2" value={series.byteplusVideoModel}
            onChange={(e) => changeVideoModel(e.target.value)}>
            {SERIES_BYTEPLUS_VIDEO_MODELS.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}</select></Label>
          <p className="text-xs text-muted-foreground">Usa primeiro a cota promocional disponível e depois a cobrança da sua própria conta BytePlus. O PostMulti IA nunca troca para a chave do dono.</p>
        </div>}
        {selectedVideoModel && <div className="rounded-md bg-muted p-3 space-y-2">
          <p className="text-sm">{selectedVideoModel.note}</p>
          <Label>Áudio da cena<select className="mt-1 block w-full rounded-md border bg-background p-2" value={series.speechMode}
            onChange={(e) => change({ ...series, speechMode: e.target.value as VideoSeries["speechMode"] })}>
            {selectedVideoModel.nativeAudio && <option value="native">Fala nativa com sincronia labial</option>}
            <option value="silent">Sem fala / vídeo mudo</option>
          </select></Label>
          {!selectedVideoModel.nativeAudio && <p className="text-xs text-amber-700">Este modelo não fala. Para série com diálogo, escolha Seedance 1.5/2.x, Veo ou Gemini Omni.</p>}
        </div>}
        {selectedVideoModel?.family === "gemini-omni" && <details className="rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-medium">IDs persistentes do Gemini Omni</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Label>Character IDs (até 3, separados por vírgula)<Input value={series.omniCharacterIds.join(", ")} onChange={(e) => change({ ...series, omniCharacterIds: e.target.value.split(",").map((v) => v.trim()).filter(Boolean).slice(0, 3) })} /></Label>
            <Label>Audio IDs do Omni (separados por vírgula)<Input value={series.omniAudioIds.join(", ")} onChange={(e) => change({ ...series, omniAudioIds: e.target.value.split(",").map((v) => v.trim()).filter(Boolean).slice(0, 7) })} /></Label>
          </div>
        </details>}
      </section>
      <Label className="block">Orientações visuais permanentes (em inglês)<Textarea value={series.note} onChange={(e) => change({ ...series, note: e.target.value })} /></Label>
      <details className="rounded-xl border p-4" open={!series.elements.length}>
        <summary className="cursor-pointer font-medium">Referências oficiais da série — personagens, locais e objetos</summary>
        <p className="my-2 text-xs text-muted-foreground">Descreva identidade e idade aparente. Envie até {MAX_REFERENCIAS_POR_ELEMENTO} fotos por personagem (frente, perfil, corpo inteiro e close do rosto), todas com o mesmo visual. Defina as roupas em cada cena. Alterações aqui serão usadas nos próximos episódios.</p>
        <PainelDeContinuidade showLocks={false} maxReferencias={MAX_REFERENCIAS_POR_ELEMENTO} elenco={{ elementos: series.elements, travas: { rosto: true } }}
          aoMudar={(next) => change({ ...series, elements: next.elementos })} />
      </details>
      {series.elements.some((element) => element.tipo === "personagem") && <section className="rounded-xl border p-4 space-y-3">
        <div><h3 className="font-medium">Voz fixa dos personagens</h3><p className="text-xs text-muted-foreground">Repita a mesma descrição vocal em todas as cenas para reduzir mudanças de voz. No Seedance 2.0/2.5 com o modo "fotos do elenco", um áudio curto da voz (URL https, até 15 s somando as vozes da cena) ajuda a manter a mesma voz.</p></div>
        <div className="grid gap-3 sm:grid-cols-2">{series.elements.filter((element) => element.tipo === "personagem").map((character) =>
          <div key={character.id} className="space-y-2">
            <Label>{character.nome || "Personagem"}<Input placeholder="Ex.: voz masculina grave, calma, 35 anos" value={series.characterVoices[character.id] || ""}
              onChange={(e) => change({ ...series, characterVoices: { ...series.characterVoices, [character.id]: e.target.value } })} /></Label>
            {selectedVideoModel?.referenceMode && <Label className="block text-xs">Áudio de referência da voz (opcional)<Input placeholder="https://…/voz.mp3" value={series.characterVoiceRefs?.[character.id] || ""}
              onChange={(e) => {
                const refs = { ...(series.characterVoiceRefs || {}) };
                const value = e.target.value.trim();
                if (value) refs[character.id] = value; else delete refs[character.id];
                change({ ...series, characterVoiceRefs: refs });
              }} /></Label>}
          </div>)}</div>
      </section>}
      <div className="flex flex-wrap gap-2">
        {series.episodes.map((ep) => <Button key={ep.id} variant={ep.id === episodeId ? "default" : "outline"} onClick={() => { setEpisodeId(ep.id); setMedia({}); setRender(null); setProject(null); }}>{ep.title}</Button>)}
        <Button variant="outline" onClick={() => { const next = newEpisode(series); next.scenes = [blankScene(0)]; change({ ...series, episodes: [...series.episodes, next] }); setEpisodeId(next.id); }}>Novo episódio</Button>
      </div>
      {episode && <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <Label>Título do episódio<Input value={episode.title} onChange={(e) => changeEpisode({ ...episode, title: e.target.value })} /></Label>
          <Label>Segundos por cena<select className="block w-full rounded-md border bg-background p-2" value={episode.secondsPerScene} onChange={(e) => changeEpisode({ ...episode, secondsPerScene: Number(e.target.value) })}>
            {(selectedVideoModel?.durations || [10]).map((n) => <option key={n}>{n}</option>)}</select></Label>
        </div>
        <Label className="block">Resumo e continuidade da história<Textarea value={episode.summary} onChange={(e) => changeEpisode({ ...episode, summary: e.target.value })} /></Label>
        <details className="rounded-xl border p-4"><summary className="cursor-pointer font-medium">Elenco e cenários deste episódio</summary>
          <p className="my-2 text-xs text-muted-foreground">Esta cópia preserva os episódios anteriores. Ajuste aqui as referências usadas neste episódio.</p>
          <PainelDeContinuidade showLocks={false} maxReferencias={MAX_REFERENCIAS_POR_ELEMENTO} elenco={{ elementos: episode.elements, travas: { rosto: true } }} aoMudar={(next) => {
            const keys = new Set(next.elementos.map((e) => e.id));
            changeEpisode({ ...episode, elements: next.elementos, scenes: episode.scenes.map((s) => ({ ...s, elementIds: s.elementIds.filter((id) => keys.has(id)) })) });
          }} />
        </details>
        {episode.scenes.map((scene, index) => <article key={scene.id} className="rounded-xl border p-4 space-y-3">
          <div className="flex gap-2 items-center"><span>{index + 1}.</span><Input aria-label="Título da cena" value={scene.title} onChange={(e) => changeScene(scene.id, { title: e.target.value })} />
            <Button variant="outline" disabled={index === 0} onClick={() => { const scenes = [...episode.scenes]; [scenes[index-1], scenes[index]] = [scenes[index], scenes[index-1]]; changeEpisode({ ...episode, scenes }); }}>Subir</Button>
            <Button variant="outline" onClick={() => changeEpisode({ ...episode, scenes: episode.scenes.filter((s) => s.id !== scene.id) })}>Remover</Button>
          </div>
          <div className="flex flex-wrap gap-3">{episode.elements.map((element) => <label key={element.id} className="text-sm flex items-center gap-1">
            <input type="checkbox" checked={scene.elementIds.includes(element.id)} onChange={(e) => changeScene(scene.id, { elementIds: e.target.checked ? [...scene.elementIds, element.id] : scene.elementIds.filter((id) => id !== element.id) })} />{element.nome || "Sem nome"}
          </label>)}</div>
          <Label className="block">Local, ações e câmera (em inglês)<Textarea value={scene.direction} onChange={(e) => changeScene(scene.id, { direction: e.target.value })} /></Label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Label>Roupas de cada personagem (em inglês)<Textarea value={scene.wardrobe} onChange={(e) => changeScene(scene.id, { wardrobe: e.target.value })} /></Label>
            <Label>Emoção e objetivo da cena (em inglês)<Textarea value={scene.emotion} onChange={(e) => changeScene(scene.id, { emotion: e.target.value })} /></Label>
          </div>
          <Label className="block">Acessórios importantes (em inglês)<Input value={scene.props} onChange={(e) => changeScene(scene.id, { props: e.target.value })} /></Label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Label>Como gerar o vídeo<select className="mt-1 block w-full rounded-md border bg-background p-2" value={scene.videoMode || "first_frame"}
              onChange={(e) => changeScene(scene.id, { videoMode: e.target.value as SeriesScene["videoMode"] })}>
              <option value="first_frame">Quadro inicial — gero e aprovo a imagem, depois animo</option>
              {selectedVideoModel?.referenceMode && <option value="reference">Fotos do elenco — o vídeo recebe as fotos direto (rosto mais fiel)</option>}
            </select></Label>
            {index > 0 && <label className="flex items-start gap-2 text-sm pt-6">
              <input type="checkbox" className="mt-1" checked={!!scene.continuePrevious} onChange={(e) => changeScene(scene.id, { continuePrevious: e.target.checked })} />
              <span>Continuar da cena anterior — usa a imagem aprovada da cena {index} como referência de local e luz</span>
            </label>}
          </div>
          {scene.videoMode === "reference" && <p className="text-xs text-muted-foreground">Neste modo a imagem da cena é opcional: o vídeo usa até {selectedVideoModel?.maxReferenceImages} fotos do elenco. O Seedance não combina fotos do elenco com quadro inicial na mesma geração.</p>}
          <Label className="block">Falas reais — uma por linha no formato Personagem: texto<Textarea placeholder={"Alison: Vamos transformar esta ideia em resultado.\nMaria: Eu preparo a próxima cena."} value={scene.dialogue} onChange={(e) => changeScene(scene.id, { dialogue: e.target.value })} /></Label>
          <div className="flex flex-wrap gap-2">
            {(() => {
              const image = media[scene.id]?.image, video = media[scene.id]?.video;
              const reference = scene.videoMode === "reference";
              const needsFrame = !reference && selectedVideoModel?.inputKind !== "text";
              return <>
                {image?.status === "completed"
                  ? <Button variant="outline" onClick={() => void generate(scene, "image", true)}>Gerar outra imagem</Button>
                  : <Button variant="outline" disabled={EM_ANDAMENTO.includes(image?.status || "")} onClick={() => void generate(scene, "image")}>1. Gerar imagem da cena{reference ? " (opcional)" : ""}</Button>}
                {video?.status === "completed"
                  ? <Button variant="outline" onClick={() => void generate(scene, "video", true)}>Gerar outra versão do vídeo</Button>
                  : <Button disabled={(needsFrame && !image?.url) || EM_ANDAMENTO.includes(video?.status || "")} onClick={() => void generate(scene, "video")}>
                    2. {reference ? "Gerar vídeo com as fotos do elenco" : selectedVideoModel?.inputKind === "text" ? "Gerar vídeo da cena" : "Animar imagem revisada"}</Button>}
              </>;
            })()}
            {["queued", "processing"].includes(media[scene.id]?.video?.status || "") && <Button variant="destructive" onClick={() => void run(async () => {
              const result = await seriesRequest<{ job: SceneMedia }>("cancel", { series_id: series.id, episode_id: episode.id, scene_id: scene.id });
              setMedia((old) => ({ ...old, [scene.id]: { ...old[scene.id], video: result.job } }));
            })}>Parar acompanhamento</Button>}
          </div>
          <p className="text-xs text-muted-foreground">{series.generationProvider === "kieai"
            ? "GPT Image 2 e o modelo de vídeo escolhido usam os créditos da sua chave Kie.ai. O resultado é conservado no PostMulti IA."
            : "Seedream e Seedance usam a cota ou cobrança da sua chave BytePlus."} {series.speechMode === "native" ? "O vídeo recebe fala nativa e lip-sync; não é narração nem legenda." : "O vídeo será gerado sem fala."}</p>
          <div className="grid sm:grid-cols-2 gap-3">
            {media[scene.id]?.image?.url && <a href={media[scene.id].image!.url} target="_blank" rel="noreferrer"><img className="max-h-72 rounded-lg object-contain" src={media[scene.id].image!.url} alt={`Imagem de ${scene.title}`} /></a>}
            {media[scene.id]?.video?.url && <div><video src={media[scene.id].video!.url} controls className="max-h-72 rounded-lg" /><a className="text-sm underline" href={media[scene.id].video!.url} target="_blank" rel="noreferrer">Abrir / baixar cena</a></div>}
          </div>
          {media[scene.id]?.video && <p role="status" className="text-sm">Vídeo: {media[scene.id].video!.status}{media[scene.id].video!.error ? ` — ${media[scene.id].video!.error}` : ""}</p>}
          {(["image", "video"] as const).map((kind) => {
            const takes = (media[scene.id]?.[`${kind}Takes`] || []).filter((take) => take.status === "completed" && take.url);
            if (!takes.length) return null;
            return <details key={kind} className="rounded-md border p-3">
              <summary className="cursor-pointer text-sm">Versões anteriores {kind === "image" ? "da imagem" : "do vídeo"} ({takes.length})</summary>
              <div className="mt-2 grid gap-3 sm:grid-cols-3">{takes.map((take) => <div key={take.id} className="space-y-1">
                {kind === "image"
                  ? <img className="max-h-40 rounded object-contain" src={take.url} alt="Versão anterior" />
                  : <video className="max-h-40 rounded" src={take.url} controls />}
                <Button size="sm" variant="outline" onClick={() => void selectTake(scene, kind, take.id)}>Usar esta versão</Button>
              </div>)}</div>
            </details>;
          })}
        </article>)}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" disabled={episode.scenes.length >= 10} onClick={() => changeEpisode({ ...episode, scenes: [...episode.scenes, blankScene(episode.scenes.length)] })}>Adicionar cena</Button>
          <span className="text-sm">{episode.scenes.length}/10 cenas · {episode.scenes.length * episode.secondsPerScene}s</span>
          <Button disabled={!episode.scenes.length || episode.scenes.some((s) => media[s.id]?.video?.status !== "completed")} onClick={() => void run(async () => {
            const saved = await save();
            const result = await seriesRequest<{ project: { id: string } }>("compose", { series_id: saved.id, episode_id: episode.id });
            setProject(result.project.id);
            const job = await requestRender(result.project.id, "standard");
            setRender({ ...job, progress: 0 });
          })}>Montar e renderizar episódio</Button>
        </div>
        {project && <p className="text-sm text-muted-foreground">Montagem salva no histórico do HyperFrames: {series.title} — {episode.title}.</p>}
        {render && <div className="space-y-2"><p role="status">Renderização: {render.status} {render.errorMessage || ""}</p>
          {["queued", "preparing", "rendering", "uploading"].includes(render.status) && <Button variant="outline" onClick={() => void run(async () => { setRender((await cancelRender(render.jobId)).job); })}>Cancelar renderização</Button>}
          {render.outputUrl && <><video src={render.outputUrl} controls className="max-h-96" /><a className="underline" href={render.downloadUrl || render.outputUrl} target="_blank" rel="noreferrer">Baixar episódio</a></>}
        </div>}
      </div>}
    </fieldset>}
  </div>;
}
