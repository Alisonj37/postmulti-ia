import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRequest as hashtags } from "../../functions/api/generate-hashtags";
import { onRequest as planoDeEdicao } from "../../functions/api/video-edit-plan";
import { onRequest as rodarEdicao } from "../../functions/api/video-edit-run";
import { chaveOpenaiDoPedido } from "../../cf-shared/chavesDaConta";
import { signSession } from "../../cf-shared/session";

// A tela deixou de mandar as chaves no corpo — elas ficam só no servidor. As
// rotas que liam a chave da OpenAI APENAS do corpo diziam "OpenAI não
// configurado" para quem tinha a chave cadastrada e crédito sobrando.

const SENHA = "segredo-do-servidor";
const CHAVE_SALVA = "sk-chave-salva-na-central";

function kvCom(chaves: Record<string, string>) {
  const dados = new Map<string, string>([["api_keys", JSON.stringify(chaves)]]);
  return {
    get: async (k: string) => dados.get(k) ?? null,
    put: async (k: string, v: string) => void dados.set(k, v),
    list: async () => ({ keys: [] }),
  };
}

const ambiente = (kv = kvCom({ openai: CHAVE_SALVA })) =>
  ({ APP_PASSWORD: SENHA, PMIA_KV: kv, VIDEO_EDITOR_URL: "https://editor.test", VIDEO_EDITOR_SECRET: "segredo-editor" }) as never;

async function post(url: string, corpo: unknown) {
  const token = await signSession(SENHA, 3600);
  return new Request(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
}

let chamadas: { url: string; auth: string | null }[] = [];

beforeEach(() => {
  chamadas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      chamadas.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
      if (String(url).startsWith("https://editor.test")) return new Response(JSON.stringify({ jobId: "job-editor-1" }), { status: 200 });
      return new Response(JSON.stringify({ choices: [{ message: { content: "#a #b #c #d #e" } }] }), { status: 200 });
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("a chave da OpenAI vem da Central de APIs, não do corpo", () => {
  it("hashtags: usa a chave salva quando o corpo não traz nenhuma", async () => {
    const r = await hashtags({ request: await post("https://app/api/generate-hashtags", { content: "Um post longo o bastante sobre marketing" }), env: ambiente() });
    expect(r.status).toBe(200);
    expect(chamadas[0]?.auth).toBe(`Bearer ${CHAVE_SALVA}`);
  });

  it("montar operações com IA: usa a chave salva", async () => {
    const r = await planoDeEdicao({ request: await post("https://app/api/video-edit-plan", { description: "corta os 3 primeiros segundos" }), env: ambiente() });
    expect(r.status).not.toBe(400);
    expect(chamadas[0]?.auth).toBe(`Bearer ${CHAVE_SALVA}`);
  });

  it("legenda com karaokê: não diz mais 'OpenAI não configurado' com a chave salva", async () => {
    const r = await rodarEdicao({
      request: await post("https://app/api/video-edit-run", { videoUrl: "https://x.test/v.mp4", operations: [{ type: "burn_captions" }] }),
      env: ambiente(),
    });
    const corpo = (await r.json()) as { error?: string; jobId?: string };
    expect(corpo.error).toBeUndefined();
    expect(corpo.jobId).toBe("job-editor-1");
  });

  it("sem chave salva e sem corpo, continua avisando que falta", async () => {
    const r = await rodarEdicao({
      request: await post("https://app/api/video-edit-run", { videoUrl: "https://x.test/v.mp4", operations: [{ type: "burn_captions" }] }),
      env: ambiente(kvCom({})),
    });
    expect(((await r.json()) as { error: string }).error).toContain("OpenAI não configurado");
  });

  it("a chave enviada no corpo ainda vale (compatibilidade)", async () => {
    const req = await post("https://app/x", {});
    expect(await chaveOpenaiDoPedido(req, ambiente(kvCom({})), " sk-do-corpo ")).toBe("sk-do-corpo");
  });
});
