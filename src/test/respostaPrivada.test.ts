import { describe, it, expect, vi, afterEach } from "vitest";
import {
  inscreverNoWebhook,
  sendInstagramPrivateReply,
  subscribePageToWebhooks,
} from "../../cf-shared/metaGraph";
import { META_OAUTH_SCOPES } from "../../cf-shared/metaOAuth";

// O "COMENTÁRIO VIRA DM" TINHA TRÊS FUROS, e cada um sozinho já o calava:
//
//   1. A DM ia endereçada à PESSOA, o que a Meta só aceita até 24h depois de
//      ela ter escrito para a conta. A Resposta Privada vai pelo COMENTÁRIO.
//   2. O login da Meta não pedia as permissões de comentário e de mensagem.
//   3. A Página nunca era inscrita no webhook — os comentários não chegavam.

type Chamada = { url: string; corpo: URLSearchParams };
let chamadas: Chamada[] = [];

function metaResponde(resposta: unknown, status = 200) {
  chamadas = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    chamadas.push({ url: String(url), corpo: new URLSearchParams(String(init?.body ?? "")) });
    return new Response(JSON.stringify(resposta), { status });
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe("Resposta Privada", () => {
  it("endereça pelo id do comentário, e não pelo da pessoa", async () => {
    metaResponde({ recipient_id: "x", message_id: "m" });

    await sendInstagramPrivateReply("ig-1", "comentario-9", "Olá!", "tok");

    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toMatch(/\/ig-1\/messages$/);
    expect(JSON.parse(chamadas[0].corpo.get("recipient")!)).toEqual({ comment_id: "comentario-9" });
    expect(JSON.parse(chamadas[0].corpo.get("message")!)).toEqual({ text: "Olá!" });
  });

  it("repassa o motivo da Meta quando ela recusa", async () => {
    metaResponde({ error: { message: "(#10) fora da janela" } }, 400);
    await expect(sendInstagramPrivateReply("ig-1", "c", "x", "tok")).rejects.toThrow("fora da janela");
  });
});

describe("inscrição da Página no webhook", () => {
  it("chama subscribed_apps da Página", async () => {
    metaResponde({ success: true });
    await subscribePageToWebhooks("pagina-5", "tok");
    expect(chamadas[0].url).toMatch(/\/pagina-5\/subscribed_apps$/);
    expect(chamadas[0].corpo.get("subscribed_fields")).toBeTruthy();
  });

  it("inscreverNoWebhook nunca lança — salvar a conta não pode depender disso", async () => {
    metaResponde({ error: { message: "sem pages_manage_metadata" } }, 403);
    const r = await inscreverNoWebhook("pagina-5", "tok");
    expect(r).toEqual({ ok: false, erro: "sem pages_manage_metadata" });
  });

  it("sem Página ou sem token, nem tenta", async () => {
    metaResponde({ success: true });
    expect((await inscreverNoWebhook(undefined, "tok")).ok).toBe(false);
    expect(chamadas).toHaveLength(0);
  });
});

describe("o login da Meta não pede permissões que a Meta não reconhece", () => {
  // instagram_manage_comments, instagram_manage_messages e pages_manage_metadata
  // não existem na Meta: pedir qualquer uma delas faz o login inteiro ser
  // bloqueado com "Invalid Scopes" — o botão "Conectar com Facebook" parou
  // de funcionar em 27/11/2026 por causa delas.
  it.each(["instagram_manage_comments", "instagram_manage_messages", "pages_manage_metadata"])(
    "%s",
    (escopo) => {
      expect(META_OAUTH_SCOPES as readonly string[]).not.toContain(escopo);
    },
  );
});

describe("conectar a conta inscreve a Página", () => {
  it("salvar conta com Instagram chama subscribed_apps e devolve o resultado", async () => {
    const { onRequest } = await import("../../functions/api/meta-accounts");
    const { signSession } = await import("../../cf-shared/session");
    const dados = new Map<string, string>();
    const kv = {
      get: async (k: string) => dados.get(k) ?? null,
      put: async (k: string, v: string) => void dados.set(k, v),
      delete: async (k: string) => void dados.delete(k),
      list: async () => ({ keys: [] }),
    };
    metaResponde({ success: true });

    const r = await onRequest({
      request: new Request("https://app.x/api/meta-accounts", {
        method: "POST",
        headers: { authorization: `Bearer ${await signSession("senha", 3600)}`, "content-type": "application/json" },
        body: JSON.stringify({ label: "Loja", pageId: "pagina-5", pageAccessToken: "tok", igUserId: "ig-1" }),
      }),
      env: { APP_PASSWORD: "senha", PMIA_KV: kv },
    } as never);

    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, webhook: { ok: true } });
    expect(chamadas.some((c) => c.url.endsWith("/pagina-5/subscribed_apps"))).toBe(true);
  });
});
