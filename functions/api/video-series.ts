import { identificar, kvDoPedido, type AcessoEnv } from "../../cf-shared/acesso";
import { executeVideoSeries, type SceneMedia } from "../../cf-shared/videoSeries";
import { onRequest as byteplus } from "./hyperframes-byteplus";
import { onRequest as kie } from "./kie-generate";
import { onRequest as hyperframes } from "./hyperframes/[[path]]";
import { avaliarLimiteDeIa, lerUso, somarIa } from "../../cf-shared/limitesDoPlano";
import { podeUsar } from "../../cf-shared/recursosDoPlano";

type Env = AcessoEnv & Parameters<typeof byteplus>[0]["env"] & Parameters<typeof kie>[0]["env"] & Parameters<typeof hyperframes>[0]["env"];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
export async function onRequest({ request, env }: { request: Request; env: Env }) {
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);
  const identity = await identificar(request, env);
  if (!identity) return json({ error: "Faça login." }, 401);
  if (!identity.veredito.liberado) return json({ error: identity.veredito.texto }, 403);
  if (!identity.dono && identity.conta && !podeUsar(identity.conta.plano, "video")) return json({ error: "Seu plano não inclui vídeo." }, 403);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "Pedido inválido." }, 400);
  const origin = new URL(request.url).origin;
  const child = (path: string, data: unknown) => new Request(`${origin}${path}`, {
    method: "POST", headers: { authorization: request.headers.get("authorization") || "",
      cookie: request.headers.get("cookie") || "", "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const unwrap = async (response: Response) => {
    const data = await response.json() as { error?: string; job: SceneMedia };
    if (!response.ok) throw new Error(data.error || "Não foi possível concluir a operação.");
    return data;
  };
  const providerPayload = (data: Record<string, unknown>) => {
    if (data.provider !== "kieai") return data;
    if (data.action === "status" || data.action === "cancel") {
      return { action: data.action, jobId: data.jobId };
    }
    return data.kind === "image"
      ? { kind: "image", prompt: data.prompt, model: data.model, aspectRatio: data.ratio, inputImages: data.imageUrls }
      : { kind: "video", prompt: data.prompt, model: data.model, aspectRatio: data.ratio,
          duration: data.duration, imageUrls: data.imageUrls, imageMode: data.imageMode,
          generateAudio: data.generateAudio, characterIds: data.characterIds, audioIds: data.audioIds,
          referenceAudioUrls: data.audioUrls };
  };
  try {
    const kv = kvDoPedido(env, identity);
    const result = await executeVideoSeries(kv, String(body.action), body, {
      media: async (data) => {
        const count = !!data.kind && !identity.dono && !!identity.conta;
        if (count) {
          const limit = avaliarLimiteDeIa(identity.conta!.plano, await lerUso(kv));
          if (!limit.permitido) throw new Error(limit.texto || "Limite do plano atingido.");
        }
        const useKie = data.provider === "kieai";
        const result = await unwrap(useKie
          ? await kie({ request: child("/api/kie-generate", providerPayload(data)), env })
          : await byteplus({ request: child("/api/hyperframes-byteplus", data), env }));
        if (count) await somarIa(kv);
        return result;
      },
      compose: async (data) => unwrap(await hyperframes({ request: child("/api/hyperframes/projects", data), env, params: { path: ["projects"] } })),
    });
    return json(result);
  } catch (error) { return json({ error: error instanceof Error ? error.message : "Falha na série." }, 400); }
}
