// Diagnostic endpoint: reports which environment variables the Cloudflare
// Functions can actually see (booleans only — never the values). Helps confirm
// whether ZERNIO_API_KEY / APP_PASSWORD are reaching the server.
// Route: /api/health

interface Env {
  ZERNIO_API_KEY?: string;
  APP_PASSWORD?: string;
  MCP_ACCESS_TOKEN?: string;
}

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { env } = context;
  const body = {
    ok: true,
    runtime: "cloudflare-pages-functions",
    env: {
      ZERNIO_API_KEY: !!env.ZERNIO_API_KEY,
      APP_PASSWORD: !!env.APP_PASSWORD,
      MCP_ACCESS_TOKEN: !!env.MCP_ACCESS_TOKEN,
    },
    time: new Date().toISOString(),
  };
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    },
  });
};
