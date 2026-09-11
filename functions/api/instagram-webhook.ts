// Meta (Instagram) webhook receiver for the "Comentário vira DM" automation.
// This endpoint is called directly by Meta's servers — it has no session
// (Meta never sends our login cookie), so it's protected instead by the
// verify token (handshake) and, optionally, the app secret signature.
//
// One-time setup required in the Meta App dashboard (Products → Webhooks →
// Instagram, subscribe to the "comments" field), done manually by the app
// owner — this file only implements the receiving side:
//   1. Callback URL: https://<seu-dominio>/api/instagram-webhook
//   2. Verify Token: the same value you set as META_WEBHOOK_VERIFY_TOKEN
//      in Cloudflare Pages → Settings → Environment variables.
//   3. (Optional but recommended) App Secret: if you also set
//      META_APP_SECRET, incoming payloads are verified against
//      X-Hub-Signature-256 and rejected on mismatch.
//
// Route: /api/instagram-webhook   GET (verification handshake) | POST (event)

import { handleIncomingComment, processDueDms } from "../../cf-shared/commentAutomations";
import { type AcessoEnv } from "../../cf-shared/acesso";
import { emCadaConta } from "../../cf-shared/varredura";
import { timingSafeEqual } from "../../cf-shared/session";

interface Env extends AcessoEnv {
  META_WEBHOOK_VERIFY_TOKEN?: string;
  META_APP_SECRET?: string;
}

interface MetaWebhookChangeValue {
  id?: string;
  text?: string;
  from?: { id?: string; username?: string };
}

interface MetaWebhookEntry {
  id?: string; // Instagram Business Account id
  changes?: { field?: string; value?: MetaWebhookChangeValue }[];
}

interface MetaWebhookPayload {
  object?: string;
  entry?: MetaWebhookEntry[];
}

async function verifySignature(rawBody: string, signatureHeader: string | null, appSecret: string): Promise<boolean> {
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const expected = Array.from(sig).map((b) => b.toString(16).padStart(2, "0")).join("");
  const provided = signatureHeader.slice("sha256=".length);
  if (expected.length !== provided.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  return diff === 0;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;

  if (request.method === "GET") {
    const url = new URL(request.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && env.META_WEBHOOK_VERIFY_TOKEN && timingSafeEqual(token || "", env.META_WEBHOOK_VERIFY_TOKEN) && challenge) {
      return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const rawBody = await request.text();

  if (env.META_APP_SECRET) {
    const ok = await verifySignature(rawBody, request.headers.get("X-Hub-Signature-256"), env.META_APP_SECRET);
    if (!ok) return new Response("Invalid signature", { status: 403 });
  }

  let payload: MetaWebhookPayload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  try {
    // O evento chega da Meta, sem sessão: não há de quem herdar o escopo. A
    // varredura passa por cada conta liberada, e quem tiver regra para aquele
    // Instagram é que age — ver cf-shared/varredura.ts.
    await emCadaConta(env, async (kv) => {
      for (const entry of payload.entry || []) {
        const igUserId = entry.id;
        if (!igUserId) continue;
        for (const change of entry.changes || []) {
          if (change.field !== "comments") continue;
          const value = change.value;
          if (!value?.text || !value.from?.id) continue;
          await handleIncomingComment(kv, {
            igUserId,
            commentId: value.id || "",
            commentText: value.text,
            commenterId: value.from.id,
          });
        }
      }
      // Piggyback the delayed-DM queue flush on real webhook traffic, in
      // addition to the scheduled GitHub Actions tick — see
      // functions/api/process-comment-queue.ts.
      await processDueDms(kv);
    });
  } catch (err) {
    console.warn("[instagram-webhook] Erro ao processar evento:", err);
  }

  // Meta only cares that we ack with 2xx quickly; the body is ignored.
  return new Response("EVENT_RECEIVED", { status: 200 });
};
