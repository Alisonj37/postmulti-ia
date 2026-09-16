import type { AcessoEnv } from "../../cf-shared/acesso";
import { PUBLIC_WEB_STORY_PREFIX } from "../../cf-shared/webStory";

type Env = AcessoEnv;

export const onRequestGet = async ({ params, env }: { params: Record<string, string | string[]>; env: Env }): Promise<Response> => {
  const id = String(params.id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) || !env.PMIA_KV) {
    return new Response("Web Story não encontrada.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const html = await env.PMIA_KV.get(PUBLIC_WEB_STORY_PREFIX + id);
  if (!html) return new Response("Web Story não encontrada.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
};
