// Translates a plain-language edit request ("corta os 3 primeiros segundos
// e coloca legenda") into a structured operations[] list for edit_video —
// the "campo de texto livre" surface for the video editor, alongside the
// manual operations-list builder and the MCP tool itself.
// Route: /api/video-edit-plan

import { chaveOpenaiDoPedido } from "../../cf-shared/chavesDaConta";
import { type AcessoEnv } from "../../cf-shared/acesso";
import { requireSession } from "../../cf-shared/session";
import { chatCompletionBody } from "../../cf-shared/openaiChat";
import { DEFAULT_SERVER_MODEL } from "../../cf-shared/aiModels";
import { VIDEO_OPERATION_TYPES } from "../../cf-shared/videoEditor";

interface Env extends AcessoEnv {
  APP_PASSWORD?: string;
}

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

const SYSTEM_PROMPT = `Você traduz um pedido de edição de vídeo em português (ou qualquer idioma) para uma lista JSON de operações ffmpeg estruturadas.

Responda APENAS com um objeto JSON no formato {"operations": [...]}, sem texto fora do JSON.

Cada operação tem um campo "type" e campos específicos:
- {"type":"trim","start":number,"end":number} — corta o vídeo, em segundos.
- {"type":"burn_captions","style":{"fontSize":number,"color":"#hex","highlightColor":"#hex","maxWords":number}} — queima legenda com karaokê; "style" é opcional, omita campos que o usuário não pediu.
- {"type":"watermark","imageUrl":string,"position":"north"|"south"|"east"|"west"|"center"|"northeast"|"northwest"|"southeast"|"southwest","opacity":number} — marca d'água; se o usuário não deu uma URL de imagem, deixe imageUrl como "" e avise no campo "notes" da resposta.
- {"type":"concat_transition","nextClipUrl":string,"transition":"cut"|"fade"|"wipeleft"|"wiperight","durationSec":number,"currentDurationSec":number,"nextClipIsImage":boolean,"nextClipImageDurationSec":number} — junta outro clipe (ou uma imagem, se nextClipIsImage for true — vira um clipe parado de nextClipImageDurationSec segundos, padrão 3); currentDurationSec é obrigatório quando transition não é "cut" (duração em segundos do resultado acumulado até aqui).
- {"type":"audio_track","audioUrl":string,"mode":"mix"|"replace","volume":number} — adiciona/troca áudio.
- {"type":"delogo","x":number,"y":number,"width":number,"height":number} — remove um logotipo/marca d'água fixa borrando a região (interpolação de pixels vizinhos, não é reconstrução por IA); se o usuário não especificou a região exata, deixe os campos como 0 e avise em "notes".
- {"type":"chromakey","keyColor":"0x00FF00","similarity":number,"blend":number,"backgroundColor":"#hex ou nome de cor"} — remove fundo verde/azul (chroma key) e troca por uma cor sólida; todos os campos são opcionais (tem padrão sensato).
- {"type":"silence_trim","thresholdDb":number,"minSilenceDurationSec":number,"paddingSec":number} — detecta e corta trechos silenciosos automaticamente; todos os campos são opcionais (tem padrão sensato).
- {"type":"raw_filter","ffmpegArgs":string[]} — só para pedidos muito específicos que não se encaixam nas opções acima.

Só inclua os campos que fazem sentido pro pedido; não invente valores para coisas que o usuário não mencionou. Se o pedido for ambíguo ou faltar uma URL necessária (imagem, próximo clipe, áudio), ainda monte a operação com o campo vazio e explique o que falta em um campo "notes" (string) no nível raiz do JSON, junto de "operations".`;

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await requireSession(request, env))) return json({ error: "Não autorizado — faça login" }, 401);

  try {
    const body = await request.json();
    const description: string = typeof body.description === "string" ? body.description.trim() : "";
    if (!description) return json({ error: "Campo obrigatório: description (descreva a edição que você quer)." }, 400);
    const openaiKey = await chaveOpenaiDoPedido(request, env, body.openaiApiKey);
    if (!openaiKey) return json({ error: "Chave OpenAI não configurada. Adicione em Configurações." }, 400);

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        ...chatCompletionBody("openai", {
          model: DEFAULT_SERVER_MODEL,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: description },
          ],
          maxTokens: 2000,
        }),
        response_format: { type: "json_object" },
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return json({ error: `OpenAI [${response.status}]: ${detail}` }, 502);
    }

    const data = await response.json();
    const raw = data.choices?.[0]?.message?.content ?? "{}";
    let parsed: { operations?: unknown; notes?: string };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return json({ error: "A IA não devolveu um JSON válido — tente descrever a edição de outro jeito." }, 502);
    }

    const operations = Array.isArray(parsed.operations) ? parsed.operations : [];
    const valid = operations.filter(
      (op) => op && typeof op === "object" && VIDEO_OPERATION_TYPES.includes((op as { type?: unknown }).type as string),
    );

    return json({ operations: valid, notes: typeof parsed.notes === "string" ? parsed.notes : undefined });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro desconhecido" }, 500);
  }
};
